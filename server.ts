import express from "express";
import path from "path";
import { createServer as createViteServer } from "vite";
import { GoogleGenAI } from "@google/genai";

const GEMINI_MODEL = "gemini-helium";

function createAiClient() {
  return new GoogleGenAI({
    apiKey: process.env.GEMINI_API_KEY,
    httpOptions: { headers: { "User-Agent": "aistudio-build" } },
  });
}

async function callWithRetry<T>(fn: () => Promise<T>, attempts = 2): Promise<T> {
  let lastErr: unknown;
  for (let i = 0; i < attempts; i++) {
    try {
      return await fn();
    } catch (err: any) {
      lastErr = err;
      const status = err?.status ?? err?.code;
      const msg = String(err?.message || "");
      const isTransient = status === 503 || status === 429 || /\b503\b|UNAVAILABLE|overloaded/i.test(msg);
      if (!isTransient || i === attempts - 1) throw err;
      await new Promise((r) => setTimeout(r, 700 * (i + 1)));
    }
  }
  throw lastErr;
}

function sanitizeRegisters(regs: unknown, fallback?: number[]): number[] {
  const out = new Array(29).fill(0);
  const src = Array.isArray(regs) ? regs : [];
  for (let i = 0; i < 25; i++) {
    const raw = typeof src[i] === "number" && Number.isFinite(src[i])
      ? Math.round(src[i])
      : (fallback?.[i] ?? 0);
    let val = Math.max(0, Math.min(255, raw));
    if (i === 0x03 || i === 0x0a || i === 0x11) val &= 0x0f;
    if (i === 0x15) val &= 0x07;
    out[i] = val;
  }
  out[0x19] = fallback?.[0x19] ?? 128;
  out[0x1a] = fallback?.[0x1a] ?? 128;
  out[0x1b] = 0;
  out[0x1c] = 0;
  return out;
}

function sanitizeSequence(seq: unknown): (string | null)[] {
  const out: (string | null)[] = [];
  const arr = Array.isArray(seq) ? seq : [];
  for (let i = 0; i < 16; i++) {
    const item = arr[i];
    if (typeof item === "string") {
      const trimmed = item.trim();
      if (trimmed && trimmed !== "---" && trimmed.toLowerCase() !== "null" && trimmed !== ".") {
        out.push(trimmed);
        continue;
      }
    }
    out.push(null);
  }
  return out;
}

const SID_SYSTEM_INSTRUCTION = `You are a master Commodore 64 / Dual SID (MOS 6581 & MOS 8580) sound designer and chiptune hardware engineer.
You directly program all 25 writable registers ($00..$18) of two independent SID chips:
- SID 1 ($D400-$D418): 3 voices + multimode filter + master volume
- SID 2 ($D420-$D438): 3 voices + multimode filter + master volume

Exact SID register map per chip (indices 0..24, decimal 0..255):
- Voice 1: [0]=V1_FREQ_LO, [1]=V1_FREQ_HI, [2]=V1_PW_LO, [3]=V1_PW_HI (0..15), [4]=V1_CTRL, [5]=V1_AD, [6]=V1_SR
- Voice 2: [7]=V2_FREQ_LO, [8]=V2_FREQ_HI, [9]=V2_PW_LO, [10]=V2_PW_HI (0..15), [11]=V2_CTRL, [12]=V2_AD, [13]=V2_SR
- Voice 3: [14]=V3_FREQ_LO, [15]=V3_FREQ_HI, [16]=V3_PW_LO, [17]=V3_PW_HI (0..15), [18]=V3_CTRL, [19]=V3_AD, [20]=V3_SR
- Filter & Master:
  [21]=FC_LO (0..7, bits 0-2 of 11-bit cutoff)
  [22]=FC_HI (0..255, bits 3-10 of 11-bit cutoff)
  [23]=RES_FILT: high nibble (bits 4-7) = Resonance 0..15; low nibble bit0=FILT1, bit1=FILT2, bit2=FILT3, bit3=FILTEX
  [24]=MODE_VOL: low nibble (bits 0-3) = Master Volume 0..15 (usually 14 or 15); bit4(16)=LP, bit5(32)=BP, bit6(64)=HP, bit7(128)=3OFF

Voice CTRL bitmask ([4], [11], [18]):
- bit0 (1)=GATE, bit1 (2)=SYNC, bit2 (4)=RING, bit3 (8)=TEST, bit4 (16)=TRI, bit5 (32)=SAW, bit6 (64)=PULSE, bit7 (128)=NOISE.
- Example: Pulse = 64, Saw = 32, Tri+Ring = 20, Saw+Pulse = 96, Noise = 128. (Leave GATE bit 0 off unless user specifically requests a drone/held gate.)
- AD byte = (attack << 4) | decay (each 0..15). SR byte = (sustain << 4) | release (each 0..15).
- Always keep Master Volume (low nibble of reg 24) audible (12..15) and enable at least one filter mode (LP=16, BP=32, HP=64) if any voice is routed to the filter.
- PAL clock = 985248 Hz (freq_reg = round(Hz * 16777216 / 985248)).`;

const CHIP_SCHEMA = {
  type: "object",
  properties: {
    model: { type: "string", enum: ["6581", "8580"] },
    pan: { type: "number", description: "Stereo pan from -1.0 (left) to 1.0 (right)" },
    registers: {
      type: "array",
      items: { type: "integer" },
      description: "Exactly 25 integer register values (0..255) for offsets $00 through $18.",
    },
  },
  required: ["model", "pan", "registers"],
};

const PAD_SCHEMA = {
  type: "object",
  properties: {
    id: { type: "integer" },
    name: { type: "string", description: "Exactly 2 short words, max 7 chars each" },
    type: { type: "string", enum: ["drum", "bass", "lead", "chord", "arp", "fx"] },
    chip: { type: "integer", enum: [0, 1] },
    voice: { type: "integer", enum: [0, 1, 2] },
    patch: {
      type: "object",
      properties: {
        ctrl: { type: "integer", description: "Voice control register byte (0..255, gate bit 0 off)" },
        pw: { type: "integer", description: "12-bit pulse width 0..4095" },
        ad: { type: "integer", description: "Attack/Decay register byte 0..255" },
        sr: { type: "integer", description: "Sustain/Release register byte 0..255" },
        filterEnable: { type: "boolean" },
        detuneCents: { type: "number" },
        drumStyle: { type: "string", enum: ["none", "kick", "snare", "hihat", "tom"] },
      },
      required: ["ctrl", "pw", "ad", "sr", "filterEnable", "drumStyle"],
    },
    sequence: {
      type: "array",
      items: { type: "string" },
      description: "Exactly 16 steps: note names like 'C3', 'Eb4', 'G2' or '---' for a rest.",
    },
  },
  required: ["id", "name", "type", "chip", "voice", "patch", "sequence"],
};

async function startServer() {
  const app = express();
  app.set("trust proxy", 2);
  const PORT = 3000;

  app.use(express.json({ limit: "1mb" }));

  // Primary Endpoint: Gemini Dual-SID Register & Kit Prompt
  app.post("/api/sid-prompt", async (req, res) => {
    try {
      if (!process.env.GEMINI_API_KEY) {
        return res.status(500).json({
          error: "GEMINI_API_KEY is not configured. Add your API key in Settings > Secrets.",
        });
      }

      const { prompt, mode = "patch", currentState, musicKey, tempo } = req.body || {};
      const cleanPrompt = typeof prompt === "string" ? prompt.trim() : "";
      if (!cleanPrompt) {
        return res.status(400).json({ error: "Please enter a prompt describing the SID sound or registers you want." });
      }

      const isKitMode = mode === "kit";
      const ai = createAiClient();

      const stateContext = currentState
        ? `\nCurrent Dual-SID hardware state:\n${JSON.stringify({
            clock: currentState.clock,
            sid1: {
              model: currentState.chips?.[0]?.model,
              pan: currentState.chips?.[0]?.pan,
              registers: currentState.chips?.[0]?.registers?.slice(0, 25),
            },
            sid2: {
              model: currentState.chips?.[1]?.model,
              pan: currentState.chips?.[1]?.pan,
              registers: currentState.chips?.[1]?.registers?.slice(0, 25),
            },
          })}`
        : "";

      const userInput = isKitMode
        ? `Design a complete Dual-SID 8-pad musical kit AND program all 25 registers ($00-$18) of both SID 1 and SID 2.
User request: ${cleanPrompt}
${musicKey && musicKey !== "Random" ? `Musical Key: ${musicKey}` : "Choose an expressive musical key."}
${tempo ? `Target Tempo: ${tempo} BPM` : "Choose a fitting tempo (95-150 BPM)."}
${stateContext}
Ensure all 8 pads (id 1..8) are tightly in key, distribute voices across SID 1 (chip 0) and SID 2 (chip 1), include 2-3 SID drums (kick/snare/hihat) using drumStyle, bass, lead, arp/chord, and fx.`
        : `Modify or design all 25 writable registers ($00-$18) of SID 1 ($D400) and SID 2 ($D420) to match this sound design request.
User request: ${cleanPrompt}
${stateContext}
Keep registers musically playable and preserve any untouched registers when the user asks for an incremental tweak. Return a concise 1-sentence summary of the register changes.`;

      const schema = isKitMode
        ? {
            type: "object",
            properties: {
              summary: { type: "string" },
              clock: { type: "string", enum: ["PAL", "NTSC"] },
              sid1: CHIP_SCHEMA,
              sid2: CHIP_SCHEMA,
              kit: {
                type: "object",
                properties: {
                  name: { type: "string" },
                  key: { type: "string" },
                  tempo: { type: "integer" },
                  pads: { type: "array", items: PAD_SCHEMA },
                },
                required: ["name", "key", "tempo", "pads"],
              },
            },
            required: ["summary", "clock", "sid1", "sid2", "kit"],
          }
        : {
            type: "object",
            properties: {
              summary: { type: "string" },
              clock: { type: "string", enum: ["PAL", "NTSC"] },
              sid1: CHIP_SCHEMA,
              sid2: CHIP_SCHEMA,
            },
            required: ["summary", "clock", "sid1", "sid2"],
          };

      const interaction = await callWithRetry(() =>
        ai.interactions.create({
          model: GEMINI_MODEL,
          input: userInput,
          system_instruction: SID_SYSTEM_INSTRUCTION,
          generation_config: { thinking_level: "low" },
          store: false,
          response_format: {
            type: "text",
            mime_type: "application/json",
            schema,
          },
        })
      );

      const rawText = interaction.output_text?.trim();
      if (!rawText) {
        throw new Error("Gemini returned an empty response.");
      }

      const parsed = JSON.parse(rawText);
      const clock = parsed.clock === "NTSC" ? "NTSC" : "PAL";

      const sid1 = {
        model: parsed.sid1?.model === "8580" ? "8580" : "6581",
        pan: typeof parsed.sid1?.pan === "number" ? Math.max(-1, Math.min(1, parsed.sid1.pan)) : -0.45,
        registers: sanitizeRegisters(parsed.sid1?.registers, currentState?.chips?.[0]?.registers),
      };

      const sid2 = {
        model: parsed.sid2?.model === "6581" ? "6581" : "8580",
        pan: typeof parsed.sid2?.pan === "number" ? Math.max(-1, Math.min(1, parsed.sid2.pan)) : 0.45,
        registers: sanitizeRegisters(parsed.sid2?.registers, currentState?.chips?.[1]?.registers),
      };

      let kitPayload: any = undefined;
      if (isKitMode && parsed.kit && Array.isArray(parsed.kit.pads)) {
        const pads = parsed.kit.pads.slice(0, 8).map((p: any, idx: number) => ({
          id: idx + 1,
          name: typeof p.name === "string" && p.name.trim() ? p.name.trim().slice(0, 18) : `SID PAD ${idx + 1}`,
          type: ["drum", "bass", "lead", "chord", "arp", "fx"].includes(p.type) ? p.type : "lead",
          chip: p.chip === 1 ? 1 : 0,
          voice: p.voice === 1 ? 1 : p.voice === 2 ? 2 : 0,
          patch: {
            ctrl: Math.max(0, Math.min(254, Math.round(p.patch?.ctrl ?? 64))) & ~1,
            pw: Math.max(0, Math.min(4095, Math.round(p.patch?.pw ?? 2048))),
            ad: Math.max(0, Math.min(255, Math.round(p.patch?.ad ?? 0x05))),
            sr: Math.max(0, Math.min(255, Math.round(p.patch?.sr ?? 0x84))),
            filterEnable: Boolean(p.patch?.filterEnable ?? true),
            detuneCents: typeof p.patch?.detuneCents === "number" ? Math.max(-50, Math.min(50, p.patch.detuneCents)) : 0,
            drumStyle: ["kick", "snare", "hihat", "tom", "none"].includes(p.patch?.drumStyle)
              ? p.patch.drumStyle
              : "none",
          },
          sequence: sanitizeSequence(p.sequence),
        }));

        kitPayload = {
          name: typeof parsed.kit.name === "string" && parsed.kit.name.trim() ? parsed.kit.name.trim() : "Gemini Dual SID",
          key: typeof parsed.kit.key === "string" && parsed.kit.key.trim() ? parsed.kit.key.trim() : (musicKey || "C Minor"),
          tempo: Math.max(70, Math.min(180, Math.round(parsed.kit.tempo || tempo || 124))),
          pads,
        };
      }

      res.json({
        summary: typeof parsed.summary === "string" ? parsed.summary : "Updated Dual-SID registers.",
        mode: isKitMode ? "kit" : "patch",
        clock,
        sid1,
        sid2,
        kit: kitPayload,
      });
    } catch (error: any) {
      console.error("Failed /api/sid-prompt:", error);
      const status = error?.status === 429 ? 429 : error?.status === 403 ? 403 : 500;
      res.status(status).json({
        error: error?.message || "Failed to generate Dual-SID patch with Gemini.",
      });
    }
  });

  // Legacy route alias upgraded to Dual-SID format
  app.post("/api/generate-kit", async (req, res) => {
    const { vibe, musicKey, prompt } = req.body || {};
    const combinedPrompt = [
      typeof prompt === "string" ? prompt.trim() : "",
      vibe && vibe !== "Random" && vibe !== "Vibe" ? `Style: ${vibe}` : "",
    ]
      .filter(Boolean)
      .join(". ") || "Retro Commodore 64 Dual-SID arcade soundtrack";

    req.body = { prompt: combinedPrompt, mode: "kit", musicKey };
    // Forward internally to /api/sid-prompt handler logic
    res.redirect(307, "/api/sid-prompt");
  });

  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), "dist");
    app.use(["/server.cjs", "/server.cjs.map"], (_req: any, res: any) => res.status(404).end());
    app.use(express.static(distPath));
    app.get("*", (_req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
