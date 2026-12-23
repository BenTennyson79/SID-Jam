/**
 * Self-contained AudioWorkletProcessor code implementing the Dual SID
 * (MOS 6581 / MOS 8580) reSID-faithful DSP engine at native Web Audio sampleRate.
 */
export const DUAL_SID_WORKLET_CODE = `
const RATE_COUNTER_PERIOD = [
  9, 32, 63, 95, 149, 220, 267, 313,
  392, 977, 1954, 3126, 3907, 11720, 19532, 31251
];
const SUSTAIN_LEVELS = [
  0x00, 0x11, 0x22, 0x33, 0x44, 0x55, 0x66, 0x77,
  0x88, 0x99, 0xaa, 0xbb, 0xcc, 0xdd, 0xee, 0xff
];

function getExpPeriod(env) {
  if (env >= 0x5e) return 1;
  if (env >= 0x37) return 2;
  if (env >= 0x1b) return 4;
  if (env >= 0x0f) return 8;
  if (env >= 0x07) return 16;
  if (env >= 0x01) return 30;
  return 1;
}

function sidCutoffToHz(fc11, model) {
  const c = Math.max(0, Math.min(2047, fc11));
  if (model === '8580') return 30 + (c / 2047) * 12470;
  const n = c / 2047;
  return 220 + (0.08 * n + 0.92 * Math.pow(n, 2.25)) * 11800;
}

class WorkletVoice {
  constructor() { this.reset(); }
  reset() {
    this.freq = 0; this.pw = 0; this.ctrl = 0; this.ad = 0; this.sr = 0;
    this.accumulator = 0; this.shiftRegister = 0x7ffff8;
    this.msbRising = false; this.lastWaveOut = 0;
    this.envState = 2; this.envCounter = 0;
    this.rateCounter = 0; this.expCounter = 0; this.holdZero = true;
  }
  writeCtrl(val) {
    const v = val & 0xff;
    const prevGate = (this.ctrl & 1) !== 0;
    const nextGate = (v & 1) !== 0;
    if (!prevGate && nextGate) {
      this.envState = 0;
      this.holdZero = false;
    } else if (prevGate && !nextGate) {
      this.envState = 2;
    }
    if ((v & 8) !== 0) this.accumulator = 0;
    this.ctrl = v;
  }
  clockWaveform(deltaCycles, syncSource) {
    if ((this.ctrl & 8) !== 0) {
      this.msbRising = false;
      return;
    }
    const prevAcc = this.accumulator;
    const step = Math.round(this.freq * deltaCycles);
    const nextAcc = (prevAcc + step) & 0xffffff;
    this.accumulator = nextAcc;
    this.msbRising = ((prevAcc & 0x800000) === 0) && ((nextAcc & 0x800000) !== 0);

    const bPrev = prevAcc >> 19;
    const bNext = (prevAcc + step) >> 19;
    const clocks = Math.min(8, Math.max(0, bNext - bPrev));
    for (let i = 0; i < clocks; i++) {
      const bit0 = ((this.shiftRegister >> 22) ^ (this.shiftRegister >> 17)) & 1;
      this.shiftRegister = ((this.shiftRegister << 1) | bit0) & 0x7fffff;
    }
    if ((this.ctrl & 2) !== 0 && syncSource.msbRising) {
      this.accumulator = 0;
    }
  }
  clockEnvelope(deltaCycles) {
    let rem = deltaCycles;
    while (rem > 0) {
      const rateIdx = this.envState === 0 ? ((this.ad >> 4) & 15)
        : this.envState === 1 ? (this.ad & 15) : (this.sr & 15);
      const period = RATE_COUNTER_PERIOD[rateIdx];
      const step = Math.min(rem, Math.max(1, period - this.rateCounter));
      this.rateCounter += step;
      rem -= step;
      if (this.rateCounter >= period) {
        this.rateCounter = 0;
        if (this.envState === 0) {
          this.envCounter = (this.envCounter + 1) & 0xff;
          if (this.envCounter === 0xff) this.envState = 1;
          this.expCounter = 0;
        } else {
          const ep = getExpPeriod(this.envCounter);
          this.expCounter++;
          if (this.expCounter >= ep) {
            this.expCounter = 0;
            if (!this.holdZero) {
              if (this.envState === 1) {
                const sus = SUSTAIN_LEVELS[(this.sr >> 4) & 15];
                if (this.envCounter > sus) this.envCounter--;
              } else {
                if (this.envCounter > 0) this.envCounter--;
                if (this.envCounter === 0) this.holdZero = true;
              }
            }
          }
        }
      }
    }
  }
  outputSample(ringSource, model) {
    const wf = (this.ctrl >> 4) & 15;
    if (wf === 0) {
      this.lastWaveOut = (this.lastWaveOut * 0.96) | 0;
      return ((this.lastWaveOut - 2048) / 2048) * (this.envCounter / 255);
    }
    const acc = this.accumulator;
    const ring = (this.ctrl & 4) !== 0;
    let out = 0xfff;
    let count = 0;
    if (wf & 1) {
      const msb = ring ? ((acc ^ ringSource.accumulator) & 0x800000) !== 0 : (acc & 0x800000) !== 0;
      out &= ((msb ? ~acc : acc) >> 11) & 0xfff;
      count++;
    }
    if (wf & 2) {
      out &= (acc >> 12) & 0xfff;
      count++;
    }
    if (wf & 4) {
      const p = ((this.ctrl & 8) !== 0 || ((acc >> 12) & 0xfff) >= this.pw) ? 0xfff : 0;
      out &= p;
      count++;
    }
    if (wf & 8) {
      const s = this.shiftRegister;
      const n = (((s & (1 << 22)) >> 11) | ((s & (1 << 20)) >> 10) | ((s & (1 << 16)) >> 7) |
        ((s & (1 << 13)) >> 5) | ((s & (1 << 11)) >> 4) | ((s & (1 << 7)) >> 1) |
        ((s & (1 << 4)) << 1) | ((s & (1 << 2)) << 2)) & 0xfff;
      out &= n;
      count++;
    }
    if (count > 1) {
      out = (out * (model === '6581' ? 0.72 : 0.88)) | 0;
    }
    this.lastWaveOut = out;
    return ((out - 2048) / 2048) * (this.envCounter / 255);
  }
}

class WorkletChip {
  constructor(model) {
    this.model = model;
    this.voices = [new WorkletVoice(), new WorkletVoice(), new WorkletVoice()];
    this.fc = 1024; this.res = 0; this.filt = 0; this.mode = 0x10; this.vol = 15;
    this.vlp = 0; this.vbp = 0; this.vhp = 0;
    this.potX = 128; this.potY = 128;
  }
  reset() {
    this.voices.forEach(v => v.reset());
    this.fc = 0; this.res = 0; this.filt = 0; this.mode = 0; this.vol = 15;
    this.vlp = 0; this.vbp = 0; this.vhp = 0;
  }
  writeRegister(reg, val) {
    const r = reg & 0x1f;
    const v = val & 0xff;
    if (r <= 0x14) {
      const voice = this.voices[(r / 7) | 0];
      const lr = r % 7;
      if (lr === 0) voice.freq = (voice.freq & 0xff00) | v;
      else if (lr === 1) voice.freq = (voice.freq & 0x00ff) | (v << 8);
      else if (lr === 2) voice.pw = (voice.pw & 0x0f00) | v;
      else if (lr === 3) voice.pw = (voice.pw & 0x00ff) | ((v & 0x0f) << 8);
      else if (lr === 4) voice.writeCtrl(v);
      else if (lr === 5) voice.ad = v;
      else if (lr === 6) voice.sr = v;
      return;
    }
    if (r === 0x15) this.fc = (this.fc & 0x7f8) | (v & 7);
    else if (r === 0x16) this.fc = (this.fc & 7) | (v << 3);
    else if (r === 0x17) { this.res = (v >> 4) & 15; this.filt = v & 15; }
    else if (r === 0x18) { this.mode = v & 0xf0; this.vol = v & 15; }
  }
  clockSample(cyclesPerSample, sr) {
    const v1 = this.voices[0], v2 = this.voices[1], v3 = this.voices[2];
    v1.clockWaveform(cyclesPerSample, v3);
    v2.clockWaveform(cyclesPerSample, v1);
    v3.clockWaveform(cyclesPerSample, v2);
    v1.clockEnvelope(cyclesPerSample);
    v2.clockEnvelope(cyclesPerSample);
    v3.clockEnvelope(cyclesPerSample);
    const s1 = v1.outputSample(v3, this.model);
    const s2 = v2.outputSample(v1, this.model);
    const s3 = v3.outputSample(v2, this.model);

    let vi = 0, vn = 0;
    if (this.filt & 1) vi += s1; else vn += s1;
    if (this.filt & 2) vi += s2; else vn += s2;
    if (this.filt & 4) vi += s3; else if ((this.mode & 0x80) === 0) vn += s3;

    const cutoffHz = Math.min(sr * 0.42, sidCutoffToHz(this.fc, this.model));
    const f = Math.min(0.82, 2 * Math.sin((Math.PI * cutoffHz) / (sr * 2)));
    const rn = this.res / 15;
    const q = this.model === '8580' ? Math.max(0.18, 1.35 - rn * 1.15) : Math.max(0.28, 1.45 - rn * 1.12);

    for (let step = 0; step < 2; step++) {
      const drive = this.model === '6581' ? Math.tanh(vi * 0.85) : vi * 0.85;
      this.vhp = drive - this.vlp - q * this.vbp;
      this.vbp += f * this.vhp;
      if (this.model === '6581') this.vbp = Math.tanh(this.vbp * 1.15) / 1.15;
      this.vlp += f * this.vbp;
    }

    let vf = 0;
    if (this.mode & 0x10) vf += this.vlp;
    if (this.mode & 0x20) vf += this.vbp;
    if (this.mode & 0x40) vf += this.vhp;

    const mixed = (vf + vn * 0.85) * (this.vol / 15) * 0.44;
    return mixed < -1 ? -1 : mixed > 1 ? 1 : mixed;
  }
}

class DualSidWorkletProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.chips = [new WorkletChip('6581'), new WorkletChip('8580')];
    this.pans = [-0.45, 0.45];
    this.clockHz = 985248;
    this.telemetryTick = 0;
    this.port.onmessage = (e) => {
      const msg = e.data;
      if (!msg) return;
      if (msg.type === 'write') {
        this.chips[msg.chip].writeRegister(msg.reg, msg.value);
      } else if (msg.type === 'batchWrite') {
        for (const w of msg.writes) {
          this.chips[w.chip].writeRegister(w.reg, w.value);
        }
      } else if (msg.type === 'loadState') {
        this.clockHz = msg.clock === 'NTSC' ? 1022727 : 985248;
        for (let c = 0; c < 2; c++) {
          const ch = msg.chips[c];
          this.chips[c].model = ch.model;
          this.pans[c] = ch.pan;
          for (let r = 0; r < 25; r++) {
            this.chips[c].writeRegister(r, ch.registers[r]);
          }
        }
      } else if (msg.type === 'model') {
        this.chips[msg.chip].model = msg.model;
      } else if (msg.type === 'pan') {
        this.pans[msg.chip] = msg.pan;
      } else if (msg.type === 'clock') {
        this.clockHz = msg.clock === 'NTSC' ? 1022727 : 985248;
      } else if (msg.type === 'pots') {
        this.chips[0].potX = msg.potX; this.chips[0].potY = msg.potY;
        this.chips[1].potX = msg.potX; this.chips[1].potY = msg.potY;
      } else if (msg.type === 'reset') {
        this.chips[msg.chip].reset();
      }
    };
  }

  process(_inputs, outputs) {
    const output = outputs[0];
    if (!output || output.length === 0) return true;
    const left = output[0];
    const right = output[1] || output[0];

    const sr = sampleRate;
    const cyclesPerSample = this.clockHz / sr;

    const a0 = ((this.pans[0] + 1) * Math.PI) / 4;
    const g0L = Math.cos(a0), g0R = Math.sin(a0);
    const a1 = ((this.pans[1] + 1) * Math.PI) / 4;
    const g1L = Math.cos(a1), g1R = Math.sin(a1);

    const c0 = this.chips[0];
    const c1 = this.chips[1];

    for (let i = 0; i < left.length; i++) {
      const s0 = c0.clockSample(cyclesPerSample, sr);
      const s1 = c1.clockSample(cyclesPerSample, sr);
      let l = s0 * g0L + s1 * g1L;
      let r = s0 * g0R + s1 * g1R;
      left[i] = l < -1 ? -1 : l > 1 ? 1 : l;
      right[i] = r < -1 ? -1 : r > 1 ? 1 : r;
    }

    this.telemetryTick++;
    if (this.telemetryTick >= 48) {
      this.telemetryTick = 0;
      this.port.postMessage({
        type: 'readonly',
        sid0: [c0.potX & 255, c0.potY & 255, (c0.voices[2].lastWaveOut >> 4) & 255, c0.voices[2].envCounter & 255],
        sid1: [c1.potX & 255, c1.potY & 255, (c1.voices[2].lastWaveOut >> 4) & 255, c1.voices[2].envCounter & 255],
      });
    }
    return true;
  }
}

registerProcessor('dual-sid-processor', DualSidWorkletProcessor);
`;
