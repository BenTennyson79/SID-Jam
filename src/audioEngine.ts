import {
  CTRL_BITS,
  DualSidState,
  KitConfig,
  PadConfig,
  SID_WRITABLE_REG_COUNT,
  SidChipIndex,
  SidChipModel,
  SidClockMode,
} from './sid/types';
import {
  DualSidEngine,
  cloneDualSidState,
  createDefaultDualSidState,
  noteToSidFreq,
} from './sid/resid';
import { DUAL_SID_WORKLET_CODE } from './sid/workletCode';

export type { KitConfig, PadConfig, DualSidState };

type StateListener = (state: DualSidState, step: number) => void;

/**
 * Pure Web Audio Dual reSID Audio Engine (MOS 6581 / MOS 8580 x2).
 * Completely replaces Tone.js wave generators with live reSID register-driven synthesis.
 */
class DualSidAudioEngine {
  private ctx: AudioContext | null = null;
  private workletNode: AudioWorkletNode | null = null;
  private fallbackNode: ScriptProcessorNode | null = null;
  private fallbackEngine: DualSidEngine | null = null;

  private masterGain: GainNode | null = null;
  private delayNode: DelayNode | null = null;
  private delayFeedback: GainNode | null = null;
  private delayWet: GainNode | null = null;
  private analyserL: AnalyserNode | null = null;
  private analyserR: AnalyserNode | null = null;

  private recorder: MediaRecorder | null = null;
  private audioChunks: Blob[] = [];
  private mediaDest: MediaStreamAudioDestinationNode | null = null;

  private isInitialized = false;
  private sidState: DualSidState = createDefaultDualSidState();
  private currentKit: KitConfig | null = null;
  private activePadIds: Set<number> = new Set();

  // 16-step sequencer state
  private seqTimer: ReturnType<typeof setInterval> | null = null;
  private currentStep = 0;
  private tempo = 128;
  private pendingGateOffTimers: ReturnType<typeof setTimeout>[] = [];
  private drumMacroTimers: ReturnType<typeof setTimeout>[] = [];

  private listeners: Set<StateListener> = new Set();
  private lastNotifyAt = 0;

  subscribe(listener: StateListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private notifyListeners(force = false) {
    const now = performance.now();
    if (!force && now - this.lastNotifyAt < 150) return;
    this.lastNotifyAt = now;
    const snapshot = cloneDualSidState(this.sidState);
    this.listeners.forEach((fn) => fn(snapshot, this.currentStep));
  }

  getState(): DualSidState {
    return cloneDualSidState(this.sidState);
  }

  getCurrentStep(): number {
    return this.currentStep;
  }

  getAnalysers(): { left: AnalyserNode | null; right: AnalyserNode | null } {
    return { left: this.analyserL, right: this.analyserR };
  }

  async init() {
    if (this.isInitialized) return;
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    this.ctx = new AudioCtx();

    this.masterGain = this.ctx.createGain();
    this.masterGain.gain.value = 0.85;

    // Stereo Delay Send (kept dry at 0 by default)
    this.delayNode = this.ctx.createDelay(1.0);
    this.delayNode.delayTime.value = 0.25;
    this.delayFeedback = this.ctx.createGain();
    this.delayFeedback.gain.value = 0.35;
    this.delayWet = this.ctx.createGain();
    this.delayWet.gain.value = 0;

    this.delayNode.connect(this.delayFeedback);
    this.delayFeedback.connect(this.delayNode);
    this.delayNode.connect(this.delayWet);
    this.delayWet.connect(this.masterGain);

    // Dual-channel oscilloscope analysers
    const splitter = this.ctx.createChannelSplitter(2);
    this.analyserL = this.ctx.createAnalyser();
    this.analyserR = this.ctx.createAnalyser();
    this.analyserL.fftSize = 512;
    this.analyserR.fftSize = 512;
    this.masterGain.connect(splitter);
    splitter.connect(this.analyserL, 0);
    splitter.connect(this.analyserR, 1);

    this.masterGain.connect(this.ctx.destination);

    // MediaRecorder bus
    if (typeof this.ctx.createMediaStreamDestination === 'function') {
      this.mediaDest = this.ctx.createMediaStreamDestination();
      this.masterGain.connect(this.mediaDest);
      if (typeof MediaRecorder !== 'undefined') {
        try {
          this.recorder = new MediaRecorder(this.mediaDest.stream);
          this.recorder.ondataavailable = (e) => {
            if (e.data.size > 0) this.audioChunks.push(e.data);
          };
        } catch {
          this.recorder = null;
        }
      }
    }

    // Mount Dual reSID AudioWorklet (with ScriptProcessor fallback)
    let workletMounted = false;
    if (this.ctx.audioWorklet && typeof URL.createObjectURL === 'function') {
      try {
        const blob = new Blob([DUAL_SID_WORKLET_CODE], { type: 'application/javascript' });
        const url = URL.createObjectURL(blob);
        await this.ctx.audioWorklet.addModule(url);
        URL.revokeObjectURL(url);

        this.workletNode = new AudioWorkletNode(this.ctx, 'dual-sid-processor', {
          numberOfInputs: 0,
          numberOfOutputs: 1,
          outputChannelCount: [2],
        });
        this.workletNode.port.onmessage = (e) => {
          const msg = e.data;
          if (msg?.type === 'readonly') {
            const potsChanged =
              this.sidState.chips[0].registers[0x19] !== msg.sid0[0] ||
              this.sidState.chips[0].registers[0x1a] !== msg.sid0[1];
            const envActive = msg.sid0[3] > 0 || msg.sid1[3] > 0;
            for (let i = 0; i < 4; i++) {
              this.sidState.chips[0].registers[0x19 + i] = msg.sid0[i];
              this.sidState.chips[1].registers[0x19 + i] = msg.sid1[i];
            }
            if (this.activePadIds.size > 0 || envActive || potsChanged) {
              this.notifyListeners(false);
            }
          }
        };
        this.workletNode.connect(this.masterGain);
        this.workletNode.connect(this.delayNode);
        this.pushFullStateToDsp();
        workletMounted = true;
      } catch (err) {
        console.warn('AudioWorklet unavailable, falling back to ScriptProcessor Dual SID:', err);
      }
    }

    if (!workletMounted) {
      this.fallbackEngine = new DualSidEngine(this.sidState);
      const proc = this.ctx.createScriptProcessor(1024, 0, 2);
      proc.onaudioprocess = (ev) => {
        if (!this.fallbackEngine || !this.ctx) return;
        const outL = ev.outputBuffer.getChannelData(0);
        const outR = ev.outputBuffer.getChannelData(1);
        this.fallbackEngine.renderStereoBlock(outL, outR, this.ctx.sampleRate);
        const r0 = this.fallbackEngine.chips[0];
        const r1 = this.fallbackEngine.chips[1];
        for (let i = 0; i < 4; i++) {
          this.sidState.chips[0].registers[0x19 + i] = r0.readRegister(0x19 + i);
          this.sidState.chips[1].registers[0x19 + i] = r1.readRegister(0x19 + i);
        }
        if (this.activePadIds.size > 0 || r0.readRegister(0x1c) > 0 || r1.readRegister(0x1c) > 0) {
          this.notifyListeners(false);
        }
      };
      proc.connect(this.masterGain);
      proc.connect(this.delayNode);
      this.fallbackNode = proc;
    }

    this.isInitialized = true;
  }

  async resume() {
    if (!this.isInitialized) {
      await this.init();
    }
    if (this.ctx && this.ctx.state !== 'running') {
      await this.ctx.resume();
    }
  }

  private pushFullStateToDsp() {
    if (this.workletNode) {
      this.workletNode.port.postMessage({
        type: 'loadState',
        clock: this.sidState.clock,
        chips: this.sidState.chips,
      });
    }
    if (this.fallbackEngine) {
      this.fallbackEngine.setClockMode(this.sidState.clock);
      for (let c = 0; c < 2; c++) {
        const chipIdx = c as SidChipIndex;
        this.fallbackEngine.setChipModel(chipIdx, this.sidState.chips[chipIdx].model);
        this.fallbackEngine.setChipPan(chipIdx, this.sidState.chips[chipIdx].pan);
        this.fallbackEngine.chips[chipIdx].loadRegisters(this.sidState.chips[chipIdx].registers);
      }
    }
  }

  writeRegister(chip: SidChipIndex, offset: number, value: number, notify = true) {
    const reg = offset & 0x1f;
    if (reg >= SID_WRITABLE_REG_COUNT) return;
    let masked = value & 0xff;
    if (reg === 0x03 || reg === 0x0a || reg === 0x11) masked &= 0x0f;
    if (reg === 0x15) masked &= 0x07;

    this.sidState.chips[chip].registers[reg] = masked;
    if (this.workletNode) {
      this.workletNode.port.postMessage({ type: 'write', chip, reg, value: masked });
    }
    if (this.fallbackEngine) {
      this.fallbackEngine.writeRegister(chip, reg, masked);
    }
    if (notify) this.notifyListeners(true);
  }

  applyBatchWrites(writes: Array<{ chip: SidChipIndex; reg: number; value: number }>, notify = true) {
    const cleanWrites: Array<{ chip: SidChipIndex; reg: number; value: number }> = [];
    for (const w of writes) {
      const reg = w.reg & 0x1f;
      if (reg >= SID_WRITABLE_REG_COUNT) continue;
      let masked = w.value & 0xff;
      if (reg === 0x03 || reg === 0x0a || reg === 0x11) masked &= 0x0f;
      if (reg === 0x15) masked &= 0x07;
      this.sidState.chips[w.chip].registers[reg] = masked;
      cleanWrites.push({ chip: w.chip, reg, value: masked });
      if (this.fallbackEngine) {
        this.fallbackEngine.writeRegister(w.chip, reg, masked);
      }
    }
    if (this.workletNode && cleanWrites.length > 0) {
      this.workletNode.port.postMessage({ type: 'batchWrite', writes: cleanWrites });
    }
    if (notify) this.notifyListeners(true);
  }

  loadDualSidState(nextState: DualSidState) {
    this.sidState = cloneDualSidState(nextState);
    this.pushFullStateToDsp();
    this.notifyListeners(true);
  }

  setChipModel(chip: SidChipIndex, model: SidChipModel) {
    this.sidState.chips[chip].model = model;
    if (this.workletNode) {
      this.workletNode.port.postMessage({ type: 'model', chip, model });
    }
    if (this.fallbackEngine) {
      this.fallbackEngine.setChipModel(chip, model);
    }
    this.notifyListeners(true);
  }

  setChipPan(chip: SidChipIndex, pan: number) {
    const clamped = Math.max(-1, Math.min(1, pan));
    this.sidState.chips[chip].pan = clamped;
    if (this.workletNode) {
      this.workletNode.port.postMessage({ type: 'pan', chip, pan: clamped });
    }
    if (this.fallbackEngine) {
      this.fallbackEngine.setChipPan(chip, clamped);
    }
    this.notifyListeners(true);
  }

  setClockMode(clock: SidClockMode) {
    this.sidState.clock = clock;
    if (this.workletNode) {
      this.workletNode.port.postMessage({ type: 'clock', clock });
    }
    if (this.fallbackEngine) {
      this.fallbackEngine.setClockMode(clock);
    }
    this.notifyListeners(true);
  }

  resetChip(chip: SidChipIndex) {
    this.sidState.chips[chip].registers.fill(0);
    this.sidState.chips[chip].registers[0x18] = 0x1f; // LP + max vol so chip is immediately audible when gated
    if (this.workletNode) {
      this.workletNode.port.postMessage({ type: 'reset', chip });
      this.workletNode.port.postMessage({ type: 'write', chip, reg: 0x18, value: 0x1f });
    }
    if (this.fallbackEngine) {
      this.fallbackEngine.chips[chip].reset();
      this.fallbackEngine.writeRegister(chip, 0x18, 0x1f);
    }
    this.notifyListeners(true);
  }

  setMasterVolume(vol01: number) {
    if (this.masterGain) {
      this.masterGain.gain.value = Math.max(0, Math.min(1, vol01));
    }
  }

  setTempo(bpm: number) {
    this.tempo = Math.max(60, Math.min(200, Math.round(bpm)));
    if (this.seqTimer) {
      this.stopSequencerLoop();
      this.startSequencerLoop();
    }
  }

  setDelay(x01: number, y01: number) {
    if (!this.delayNode || !this.delayFeedback || !this.delayWet) return;
    const active = x01 > 0.04 || y01 > 0.04;
    this.delayWet.gain.value = active ? Math.min(0.65, 0.2 + y01 * 0.45) : 0;
    this.delayNode.delayTime.value = Math.max(0.05, Math.min(0.85, x01 * 0.75));
    this.delayFeedback.gain.value = Math.max(0, Math.min(0.75, y01 * 0.72));
  }

  /**
   * Maps the Performance XY Pad directly to SID Filter Cutoff ($15/$16),
   * Resonance ($17), and Read-Only POTX/POTY ($19/$1A) on both chips.
   */
  setDualFilterAndPots(x01: number, y01: number) {
    const x = Math.max(0, Math.min(1, x01));
    const y = Math.max(0, Math.min(1, y01));
    const potX = Math.round(x * 255);
    const potY = Math.round(y * 255);
    this.sidState.chips[0].registers[0x19] = potX;
    this.sidState.chips[0].registers[0x1a] = potY;
    this.sidState.chips[1].registers[0x19] = potX;
    this.sidState.chips[1].registers[0x1a] = potY;

    if (this.workletNode) {
      this.workletNode.port.postMessage({ type: 'pots', potX, potY });
    }
    if (this.fallbackEngine) {
      this.fallbackEngine.setPots(x, y);
    }

    const fc11 = Math.round(x * 2047);
    const res4 = Math.round(y * 15);
    const fcLo = fc11 & 0x07;
    const fcHi = (fc11 >> 3) & 0xff;

    const writes: Array<{ chip: SidChipIndex; reg: number; value: number }> = [];
    for (let c = 0; c < 2; c++) {
      const chip = c as SidChipIndex;
      const filtRouting = this.sidState.chips[chip].registers[0x17] & 0x0f;
      writes.push({ chip, reg: 0x15, value: fcLo });
      writes.push({ chip, reg: 0x16, value: fcHi });
      writes.push({ chip, reg: 0x17, value: (res4 << 4) | filtRouting });
    }
    this.applyBatchWrites(writes, true);
  }

  /**
   * Auditions a single SID voice directly using its current live registers.
   */
  async auditionVoice(chip: SidChipIndex, voice: 0 | 1 | 2, durationMs = 260) {
    await this.resume();
    const base = voice * 7;
    const ctrl = this.sidState.chips[chip].registers[base + 4];
    const waveBits = ctrl & 0xf0;
    const effectiveCtrl = (waveBits === 0 ? (ctrl | CTRL_BITS.SAW) : ctrl) | CTRL_BITS.GATE;
    // Ensure volume > 0 when auditioning
    if ((this.sidState.chips[chip].registers[0x18] & 0x0f) === 0) {
      this.writeRegister(chip, 0x18, (this.sidState.chips[chip].registers[0x18] & 0xf0) | 0x0f, false);
    }
    this.writeRegister(chip, base + 4, effectiveCtrl, true);
    const t = setTimeout(() => {
      const curCtrl = this.sidState.chips[chip].registers[base + 4];
      this.writeRegister(chip, base + 4, curCtrl & ~CTRL_BITS.GATE, true);
    }, durationMs);
    this.pendingGateOffTimers.push(t);
  }

  loadKit(kit: KitConfig) {
    this.stopAllPads();
    this.currentKit = kit;
    this.tempo = kit.tempo;
    this.loadDualSidState(kit.sidState);
  }

  private clearScheduledTimers() {
    this.pendingGateOffTimers.forEach(clearTimeout);
    this.pendingGateOffTimers = [];
    this.drumMacroTimers.forEach(clearTimeout);
    this.drumMacroTimers = [];
  }

  private triggerPadNote(pad: PadConfig, note: string, stepMs: number) {
    const chip = pad.chip;
    const voice = pad.voice;
    const base = voice * 7;
    const freq = noteToSidFreq(note, this.sidState.clock, pad.patch.detuneCents || 0);
    if (freq <= 0) return;

    const writes: Array<{ chip: SidChipIndex; reg: number; value: number }> = [];

    // Update filter routing bit for this voice
    const curResFilt = this.sidState.chips[chip].registers[0x17];
    const filtMask = 1 << voice;
    const nextResFilt = pad.patch.filterEnable
      ? (curResFilt | filtMask)
      : (curResFilt & ~filtMask);
    if (nextResFilt !== curResFilt) {
      writes.push({ chip, reg: 0x17, value: nextResFilt });
    }

    // Release previous gate momentarily for crisp SID envelope retrigger
    const cleanCtrl = pad.patch.ctrl & ~CTRL_BITS.GATE;
    writes.push({ chip, reg: base + 4, value: cleanCtrl });

    // Authentic SID percussion macros (fast noise burst -> pitch-swept triangle)
    if (pad.patch.drumStyle === 'kick') {
      const highKick = Math.min(0xffff, Math.round(freq * 3.8));
      writes.push({ chip, reg: base + 0, value: highKick & 0xff });
      writes.push({ chip, reg: base + 1, value: (highKick >> 8) & 0xff });
      writes.push({ chip, reg: base + 5, value: pad.patch.ad });
      writes.push({ chip, reg: base + 6, value: pad.patch.sr });
      writes.push({ chip, reg: base + 4, value: CTRL_BITS.NOISE | CTRL_BITS.GATE });
      this.applyBatchWrites(writes, false);

      const t1 = setTimeout(() => {
        const midKick = Math.min(0xffff, Math.round(freq * 1.9));
        this.applyBatchWrites([
          { chip, reg: base + 0, value: midKick & 0xff },
          { chip, reg: base + 1, value: (midKick >> 8) & 0xff },
          { chip, reg: base + 4, value: CTRL_BITS.TRI | CTRL_BITS.GATE },
        ], false);
      }, 14);

      const t2 = setTimeout(() => {
        this.applyBatchWrites([
          { chip, reg: base + 0, value: freq & 0xff },
          { chip, reg: base + 1, value: (freq >> 8) & 0xff },
        ], false);
      }, 36);

      const tOff = setTimeout(() => {
        this.writeRegister(chip, base + 4, CTRL_BITS.TRI, false);
      }, Math.min(95, stepMs * 0.72));
      this.drumMacroTimers.push(t1, t2);
      this.pendingGateOffTimers.push(tOff);
      return;
    }

    if (pad.patch.drumStyle === 'snare') {
      const snapFreq = Math.min(0xffff, Math.round(freq * 2.2));
      writes.push({ chip, reg: base + 0, value: snapFreq & 0xff });
      writes.push({ chip, reg: base + 1, value: (snapFreq >> 8) & 0xff });
      writes.push({ chip, reg: base + 5, value: pad.patch.ad });
      writes.push({ chip, reg: base + 6, value: pad.patch.sr });
      writes.push({ chip, reg: base + 4, value: CTRL_BITS.TRI | CTRL_BITS.NOISE | CTRL_BITS.GATE });
      this.applyBatchWrites(writes, false);

      const t1 = setTimeout(() => {
        const noiseFreq = Math.min(0xffff, Math.round(freq * 3.5));
        this.applyBatchWrites([
          { chip, reg: base + 0, value: noiseFreq & 0xff },
          { chip, reg: base + 1, value: (noiseFreq >> 8) & 0xff },
          { chip, reg: base + 4, value: CTRL_BITS.NOISE | CTRL_BITS.GATE },
        ], false);
      }, 22);

      const tOff = setTimeout(() => {
        this.writeRegister(chip, base + 4, CTRL_BITS.NOISE, false);
      }, Math.min(110, stepMs * 0.78));
      this.drumMacroTimers.push(t1);
      this.pendingGateOffTimers.push(tOff);
      return;
    }

    if (pad.patch.drumStyle === 'tom') {
      const startFreq = Math.min(0xffff, Math.round(freq * 2.1));
      writes.push({ chip, reg: base + 0, value: startFreq & 0xff });
      writes.push({ chip, reg: base + 1, value: (startFreq >> 8) & 0xff });
      writes.push({ chip, reg: base + 5, value: pad.patch.ad });
      writes.push({ chip, reg: base + 6, value: pad.patch.sr });
      writes.push({ chip, reg: base + 4, value: cleanCtrl | CTRL_BITS.GATE });
      this.applyBatchWrites(writes, false);

      const t1 = setTimeout(() => {
        this.applyBatchWrites([
          { chip, reg: base + 0, value: freq & 0xff },
          { chip, reg: base + 1, value: (freq >> 8) & 0xff },
        ], false);
      }, 28);
      const tOff = setTimeout(() => {
        this.writeRegister(chip, base + 4, cleanCtrl, false);
      }, Math.min(100, stepMs * 0.72));
      this.drumMacroTimers.push(t1);
      this.pendingGateOffTimers.push(tOff);
      return;
    }

    // Standard pitched SID voice trigger (respecting user's live waveform/PW/ADSR edits when pad is non-drum)
    const liveCtrl = this.sidState.chips[chip].registers[base + 4];
    const useCtrl = ((liveCtrl & 0xf0) !== 0 ? (liveCtrl & ~CTRL_BITS.GATE) : cleanCtrl);

    writes.push({ chip, reg: base + 0, value: freq & 0xff });
    writes.push({ chip, reg: base + 1, value: (freq >> 8) & 0xff });
    if (pad.patch.drumStyle === 'hihat') {
      writes.push({ chip, reg: base + 5, value: pad.patch.ad });
      writes.push({ chip, reg: base + 6, value: pad.patch.sr });
      writes.push({ chip, reg: base + 4, value: CTRL_BITS.NOISE | CTRL_BITS.GATE });
    } else {
      writes.push({ chip, reg: base + 4, value: useCtrl | CTRL_BITS.GATE });
    }

    this.applyBatchWrites(writes, false);

    const gateMs = pad.type === 'chord' ? stepMs * 2.6 : pad.patch.drumStyle === 'hihat' ? 35 : stepMs * 0.72;
    const tOff = setTimeout(() => {
      const cur = this.sidState.chips[chip].registers[base + 4];
      this.writeRegister(chip, base + 4, cur & ~CTRL_BITS.GATE, false);
    }, gateMs);
    this.pendingGateOffTimers.push(tOff);
  }

  private tickSequencer() {
    if (!this.currentKit || this.activePadIds.size === 0) return;
    const stepMs = (60 / this.tempo / 4) * 1000;
    const stepIdx = this.currentStep;

    for (const pad of this.currentKit.pads) {
      if (!this.activePadIds.has(pad.id)) continue;
      const note = pad.sequence[stepIdx];
      if (note && note !== 'null' && note !== '---') {
        this.triggerPadNote(pad, note, stepMs);
      }
    }

    this.notifyListeners(true);
    this.currentStep = (this.currentStep + 1) % 16;
  }

  private startSequencerLoop() {
    if (this.seqTimer) return;
    const stepMs = (60 / this.tempo / 4) * 1000;
    this.tickSequencer();
    this.seqTimer = setInterval(() => this.tickSequencer(), stepMs);
  }

  private stopSequencerLoop() {
    if (this.seqTimer) {
      clearInterval(this.seqTimer);
      this.seqTimer = null;
    }
    this.clearScheduledTimers();
    // Gate off all 6 voices across both SID chips cleanly
    const gateOffs: Array<{ chip: SidChipIndex; reg: number; value: number }> = [];
    for (let c = 0; c < 2; c++) {
      const chip = c as SidChipIndex;
      for (let v = 0; v < 3; v++) {
        const reg = v * 7 + 4;
        gateOffs.push({
          chip,
          reg,
          value: this.sidState.chips[chip].registers[reg] & ~CTRL_BITS.GATE,
        });
      }
    }
    this.applyBatchWrites(gateOffs, true);
  }

  playPad(id: number) {
    if (this.activePadIds.has(id)) return;
    const wasEmpty = this.activePadIds.size === 0;
    this.activePadIds.add(id);

    // Load the pad's voice patch into its SID voice registers if not drum
    const pad = this.currentKit?.pads.find((p) => p.id === id);
    if (pad && pad.type !== 'drum') {
      const base = pad.voice * 7;
      this.applyBatchWrites([
        { chip: pad.chip, reg: base + 2, value: pad.patch.pw & 0xff },
        { chip: pad.chip, reg: base + 3, value: (pad.patch.pw >> 8) & 0x0f },
        { chip: pad.chip, reg: base + 4, value: pad.patch.ctrl & ~CTRL_BITS.GATE },
        { chip: pad.chip, reg: base + 5, value: pad.patch.ad },
        { chip: pad.chip, reg: base + 6, value: pad.patch.sr },
      ], false);
    }

    if (wasEmpty) {
      this.currentStep = 0;
      this.startSequencerLoop();
    } else if (pad) {
      const firstNote = pad.sequence.find((n) => n && n !== 'null' && n !== '---');
      if (firstNote) {
        const stepMs = (60 / this.tempo / 4) * 1000;
        this.triggerPadNote(pad, firstNote, stepMs);
      }
    }
  }

  stopPad(id: number) {
    this.activePadIds.delete(id);
    const pad = this.currentKit?.pads.find((p) => p.id === id);
    if (pad) {
      const reg = pad.voice * 7 + 4;
      const cur = this.sidState.chips[pad.chip].registers[reg];
      this.writeRegister(pad.chip, reg, cur & ~CTRL_BITS.GATE, true);
    }
    if (this.activePadIds.size === 0) {
      this.stopSequencerLoop();
      this.currentStep = 0;
    }
  }

  stopAllPads() {
    this.activePadIds.clear();
    this.stopSequencerLoop();
    this.currentStep = 0;
  }

  startRecording() {
    if (this.recorder && this.recorder.state === 'inactive') {
      this.audioChunks = [];
      this.recorder.start();
    }
  }

  stopRecording(): Promise<Blob> {
    return new Promise((resolve) => {
      if (!this.recorder || this.recorder.state === 'inactive') {
        resolve(new Blob());
        return;
      }
      this.recorder.onstop = () => {
        const blob = new Blob(this.audioChunks, { type: 'audio/webm' });
        resolve(blob);
      };
      this.recorder.stop();
    });
  }
}

export const audioEngine = new DualSidAudioEngine();
