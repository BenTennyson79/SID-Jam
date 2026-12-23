import {
  CTRL_BITS,
  DualSidState,
  FILT_BITS,
  MODE_BITS,
  RegisterChange,
  SID_CLOCK_HZ,
  SID_REGISTER_MAP,
  SID_REG_COUNT,
  SID_WRITABLE_REG_COUNT,
  SidChipIndex,
  SidChipModel,
  SidChipState,
  SidClockMode,
} from './types';

// Authentic reSID rate counter periods (in SID clock cycles) for Attack/Decay/Release 0..15
export const RATE_COUNTER_PERIOD = [
  9,     // 2ms / 6ms
  32,    // 8ms / 24ms
  63,    // 16ms / 48ms
  95,    // 24ms / 72ms
  149,   // 38ms / 114ms
  220,   // 56ms / 168ms
  267,   // 68ms / 204ms
  313,   // 80ms / 240ms
  392,   // 100ms / 300ms
  977,   // 250ms / 750ms
  1954,  // 500ms / 1500ms
  3126,  // 800ms / 2400ms
  3907,  // 1000ms / 3000ms
  11720, // 3000ms / 9000ms
  19532, // 5000ms / 15000ms
  31251, // 8000ms / 24000ms
];

export const SUSTAIN_LEVELS = [
  0x00, 0x11, 0x22, 0x33, 0x44, 0x55, 0x66, 0x77,
  0x88, 0x99, 0xaa, 0xbb, 0xcc, 0xdd, 0xee, 0xff,
];

function getExponentialPeriod(envCounter: number): number {
  if (envCounter >= 0x5e) return 1;
  if (envCounter >= 0x37) return 2;
  if (envCounter >= 0x1b) return 4;
  if (envCounter >= 0x0f) return 8;
  if (envCounter >= 0x07) return 16;
  if (envCounter >= 0x01) return 30;
  return 1;
}

const NOTE_SEMITONES: Record<string, number> = {
  C: 0,
  'C#': 1,
  DB: 1,
  D: 2,
  'D#': 3,
  EB: 3,
  E: 4,
  F: 5,
  'F#': 6,
  GB: 6,
  G: 7,
  'G#': 8,
  AB: 8,
  A: 9,
  'A#': 10,
  BB: 10,
  B: 11,
};

export function noteToMidi(note: string): number | null {
  const m = note.trim().toUpperCase().match(/^([A-G][#B]?)(-?\d)$/);
  if (!m) return null;
  const semi = NOTE_SEMITONES[m[1]];
  if (semi === undefined) return null;
  const octave = parseInt(m[2], 10);
  return (octave + 1) * 12 + semi;
}

export function midiToHz(midi: number, detuneCents = 0): number {
  return 440 * Math.pow(2, (midi - 69 + detuneCents / 100) / 12);
}

export function hzToSidFreq(hz: number, clock: SidClockMode = 'PAL'): number {
  const clk = SID_CLOCK_HZ[clock];
  const reg = Math.round((hz * 16777216) / clk);
  return Math.max(0, Math.min(0xffff, reg));
}

export function sidFreqToHz(reg16: number, clock: SidClockMode = 'PAL'): number {
  const clk = SID_CLOCK_HZ[clock];
  return (Math.max(0, Math.min(0xffff, reg16)) * clk) / 16777216;
}

export function noteToSidFreq(note: string, clock: SidClockMode = 'PAL', detuneCents = 0): number {
  const midi = noteToMidi(note);
  if (midi === null) return 0;
  return hzToSidFreq(midiToHz(midi, detuneCents), clock);
}

export function sidCutoffToHz(fc11: number, model: SidChipModel): number {
  const clamped = Math.max(0, Math.min(2047, fc11));
  if (model === '8580') {
    // MOS 8580 has an almost linear cutoff response (~30 Hz to ~12.5 kHz)
    return 30 + (clamped / 2047) * 12470;
  }
  // MOS 6581 has a characteristic nonlinear sigmoid-like FET cutoff curve
  const norm = clamped / 2047;
  const curved = 0.08 * norm + 0.92 * Math.pow(norm, 2.25);
  return 220 + curved * 11800;
}

export function formatHexByte(val: number): string {
  return (val & 0xff).toString(16).toUpperCase().padStart(2, '0');
}

export function formatHex16(val: number): string {
  return (val & 0xffff).toString(16).toUpperCase().padStart(4, '0');
}

export function formatBinaryByte(val: number): string {
  return (val & 0xff).toString(2).padStart(8, '0');
}

export function createDefaultChipRegisters(variant: 'sid1' | 'sid2' = 'sid1'): number[] {
  const regs = new Array(SID_REG_COUNT).fill(0);
  if (variant === 'sid1') {
    // Voice 1: Saw + Pulse bass lead @ C3
    const f1 = noteToSidFreq('C3', 'PAL');
    regs[0x00] = f1 & 0xff;
    regs[0x01] = (f1 >> 8) & 0xff;
    regs[0x02] = 0x00;
    regs[0x03] = 0x08; // 50% PW
    regs[0x04] = CTRL_BITS.PULSE;
    regs[0x05] = 0x07; // A=0, D=7
    regs[0x06] = 0xa5; // S=10, R=5

    // Voice 2: Saw lead @ G3
    const f2 = noteToSidFreq('G3', 'PAL');
    regs[0x07] = f2 & 0xff;
    regs[0x08] = (f2 >> 8) & 0xff;
    regs[0x09] = 0x00;
    regs[0x0a] = 0x06;
    regs[0x0b] = CTRL_BITS.SAW;
    regs[0x0c] = 0x06;
    regs[0x0d] = 0x84;

    // Voice 3: Triangle/Noise percussion @ C2
    const f3 = noteToSidFreq('C2', 'PAL');
    regs[0x0e] = f3 & 0xff;
    regs[0x0f] = (f3 >> 8) & 0xff;
    regs[0x10] = 0x00;
    regs[0x11] = 0x08;
    regs[0x12] = CTRL_BITS.TRI;
    regs[0x13] = 0x04;
    regs[0x14] = 0x03;

    // Filter: Warm LP on V1 + V2, cutoff ~1024, resonance 5, Vol 15
    regs[0x15] = 0x00;
    regs[0x16] = 0x80; // FC = 1024
    regs[0x17] = (5 << 4) | FILT_BITS.FILT1 | FILT_BITS.FILT2;
    regs[0x18] = MODE_BITS.LP | 0x0f;
  } else {
    // SID 2: Stereo complement with Pulse Arp, Ring-Mod Lead, Noise/HiHat
    const f1 = noteToSidFreq('E4', 'PAL', 6);
    regs[0x00] = f1 & 0xff;
    regs[0x01] = (f1 >> 8) & 0xff;
    regs[0x02] = 0x80;
    regs[0x03] = 0x04; // narrow crisp pulse
    regs[0x04] = CTRL_BITS.PULSE;
    regs[0x05] = 0x05;
    regs[0x06] = 0x74;

    const f2 = noteToSidFreq('C4', 'PAL', -5);
    regs[0x07] = f2 & 0xff;
    regs[0x08] = (f2 >> 8) & 0xff;
    regs[0x09] = 0x00;
    regs[0x0a] = 0x09;
    regs[0x0b] = CTRL_BITS.SAW | CTRL_BITS.PULSE;
    regs[0x0c] = 0x16;
    regs[0x0d] = 0x95;

    const f3 = noteToSidFreq('C5', 'PAL');
    regs[0x0e] = f3 & 0xff;
    regs[0x0f] = (f3 >> 8) & 0xff;
    regs[0x10] = 0x00;
    regs[0x11] = 0x08;
    regs[0x12] = CTRL_BITS.NOISE;
    regs[0x13] = 0x03;
    regs[0x14] = 0x02;

    // Filter: Clean 8580 LP+BP on V1 + V2, Vol 15
    regs[0x15] = 0x04;
    regs[0x16] = 0xa8;
    regs[0x17] = (4 << 4) | FILT_BITS.FILT1 | FILT_BITS.FILT2;
    regs[0x18] = MODE_BITS.LP | 0x0f;
  }
  return regs;
}

export function createDefaultDualSidState(): DualSidState {
  return {
    clock: 'PAL',
    chips: [
      {
        id: 0,
        baseAddress: 0xd400,
        model: '6581',
        pan: -0.45,
        registers: createDefaultChipRegisters('sid1'),
      },
      {
        id: 1,
        baseAddress: 0xd420,
        model: '8580',
        pan: 0.45,
        registers: createDefaultChipRegisters('sid2'),
      },
    ],
  };
}

export function cloneDualSidState(state: DualSidState): DualSidState {
  return {
    clock: state.clock,
    chips: [
      { ...state.chips[0], registers: [...state.chips[0].registers] },
      { ...state.chips[1], registers: [...state.chips[1].registers] },
    ],
  };
}

export function diffDualSidRegisters(before: DualSidState, after: DualSidState): RegisterChange[] {
  const changes: RegisterChange[] = [];
  for (let c = 0; c < 2; c++) {
    const chipIdx = c as SidChipIndex;
    const base = chipIdx === 0 ? 0xd400 : 0xd420;
    for (let r = 0; r < SID_WRITABLE_REG_COUNT; r++) {
      const prev = before.chips[chipIdx].registers[r] & 0xff;
      const next = after.chips[chipIdx].registers[r] & 0xff;
      if (prev !== next) {
        changes.push({
          chip: chipIdx,
          address: `$${formatHex16(base + r)}`,
          name: SID_REGISTER_MAP[r].name,
          from: prev,
          to: next,
        });
      }
    }
  }
  return changes;
}

export enum EnvState {
  ATTACK = 0,
  DECAY_SUSTAIN = 1,
  RELEASE = 2,
}

/**
 * Pure TypeScript reSID-faithful SID Voice (Waveform Generator + Envelope Generator).
 */
export class SidVoice {
  freq = 0; // 16-bit
  pw = 0; // 12-bit
  ctrl = 0; // 8-bit
  ad = 0; // 8-bit
  sr = 0; // 8-bit

  // Waveform state
  accumulator = 0; // 24-bit
  shiftRegister = 0x7ffff8; // 23-bit LFSR
  msbRising = false;
  lastWaveOut = 0; // 12-bit 0..4095

  // Envelope state
  envState: EnvState = EnvState.RELEASE;
  envCounter = 0; // 8-bit 0..255
  rateCounter = 0;
  expCounter = 0;
  holdZero = true;

  reset() {
    this.freq = 0;
    this.pw = 0;
    this.ctrl = 0;
    this.ad = 0;
    this.sr = 0;
    this.accumulator = 0;
    this.shiftRegister = 0x7ffff8;
    this.msbRising = false;
    this.lastWaveOut = 0;
    this.envState = EnvState.RELEASE;
    this.envCounter = 0;
    this.rateCounter = 0;
    this.expCounter = 0;
    this.holdZero = true;
  }

  writeCtrl(val: number) {
    const v = val & 0xff;
    const prevGate = (this.ctrl & CTRL_BITS.GATE) !== 0;
    const nextGate = (v & CTRL_BITS.GATE) !== 0;

    if (!prevGate && nextGate) {
      this.envState = EnvState.ATTACK;
      this.holdZero = false;
    } else if (prevGate && !nextGate) {
      this.envState = EnvState.RELEASE;
    }

    // TEST bit resets accumulator and clocks noise shift register
    if ((v & CTRL_BITS.TEST) !== 0) {
      this.accumulator = 0;
    }

    this.ctrl = v;
  }

  clockWaveform(deltaCycles: number, syncSource: SidVoice) {
    const testBit = (this.ctrl & CTRL_BITS.TEST) !== 0;
    if (testBit) {
      this.msbRising = false;
      return;
    }

    const prevAcc = this.accumulator;
    const nextAcc = (prevAcc + Math.round(this.freq * deltaCycles)) & 0xffffff;
    this.accumulator = nextAcc;

    // Hard sync MSB rising edge detection
    this.msbRising = ((prevAcc & 0x800000) === 0) && ((nextAcc & 0x800000) !== 0);

    // Clock 23-bit LFSR noise whenever bit 19 rises (approximate multiple clocks for deltaCycles)
    const bit19Prev = prevAcc >> 19;
    const bit19Next = (prevAcc + Math.round(this.freq * deltaCycles)) >> 19;
    const clocks = Math.min(8, Math.max(0, bit19Next - bit19Prev));
    for (let i = 0; i < clocks; i++) {
      const bit0 = ((this.shiftRegister >> 22) ^ (this.shiftRegister >> 17)) & 1;
      this.shiftRegister = ((this.shiftRegister << 1) | bit0) & 0x7fffff;
    }

    // Apply hard sync from sync source voice
    if ((this.ctrl & CTRL_BITS.SYNC) !== 0 && syncSource.msbRising) {
      this.accumulator = 0;
    }
  }

  clockEnvelope(deltaCycles: number) {
    let remaining = deltaCycles;
    while (remaining > 0) {
      let rateIdx: number;
      if (this.envState === EnvState.ATTACK) {
        rateIdx = (this.ad >> 4) & 0x0f;
      } else if (this.envState === EnvState.DECAY_SUSTAIN) {
        rateIdx = this.ad & 0x0f;
      } else {
        rateIdx = this.sr & 0x0f;
      }
      const period = RATE_COUNTER_PERIOD[rateIdx];
      const step = Math.min(remaining, Math.max(1, period - this.rateCounter));
      this.rateCounter += step;
      remaining -= step;

      if (this.rateCounter >= period) {
        this.rateCounter = 0;
        if (this.envState === EnvState.ATTACK) {
          this.envCounter = (this.envCounter + 1) & 0xff;
          if (this.envCounter === 0xff) {
            this.envState = EnvState.DECAY_SUSTAIN;
          }
          this.expCounter = 0;
        } else {
          const expPeriod = getExponentialPeriod(this.envCounter);
          this.expCounter++;
          if (this.expCounter >= expPeriod) {
            this.expCounter = 0;
            if (!this.holdZero) {
              if (this.envState === EnvState.DECAY_SUSTAIN) {
                const sustain = SUSTAIN_LEVELS[(this.sr >> 4) & 0x0f];
                if (this.envCounter > sustain) {
                  this.envCounter--;
                }
              } else if (this.envState === EnvState.RELEASE) {
                if (this.envCounter > 0) {
                  this.envCounter--;
                }
                if (this.envCounter === 0) {
                  this.holdZero = true;
                }
              }
            }
          }
        }
      }
    }
  }

  outputWaveform(ringSource: SidVoice, model: SidChipModel): number {
    const waveBits = (this.ctrl >> 4) & 0x0f;
    if (waveBits === 0) {
      // Hold decaying value / silence
      this.lastWaveOut = Math.floor(this.lastWaveOut * 0.96);
      return this.lastWaveOut;
    }

    const acc = this.accumulator;
    const ringMod = (this.ctrl & CTRL_BITS.RING) !== 0;

    // Triangle (12-bit)
    let tri = 0xfff;
    if ((waveBits & 0x01) !== 0) {
      const msb = ringMod
        ? ((acc ^ ringSource.accumulator) & 0x800000) !== 0
        : (acc & 0x800000) !== 0;
      tri = ((msb ? ~acc : acc) >> 11) & 0xfff;
    }

    // Sawtooth (12-bit)
    const saw = (acc >> 12) & 0xfff;

    // Pulse (12-bit)
    const testBit = (this.ctrl & CTRL_BITS.TEST) !== 0;
    const pulse = testBit || ((acc >> 12) & 0xfff) >= this.pw ? 0xfff : 0x000;

    // Noise (12-bit tapped from reSID LFSR bits 22,20,16,13,11,7,4,2)
    const s = this.shiftRegister;
    const noise =
      (((s & (1 << 22)) >> 11) |
        ((s & (1 << 20)) >> 10) |
        ((s & (1 << 16)) >> 7) |
        ((s & (1 << 13)) >> 5) |
        ((s & (1 << 11)) >> 4) |
        ((s & (1 << 7)) >> 1) |
        ((s & (1 << 4)) << 1) |
        ((s & (1 << 2)) << 2)) &
      0xfff;

    // Authentic SID combined waveform ANDing (with 6581 vs 8580 pull-down attenuation)
    let out = 0xfff;
    let activeCount = 0;
    if ((waveBits & 0x01) !== 0) {
      out &= tri;
      activeCount++;
    }
    if ((waveBits & 0x02) !== 0) {
      out &= saw;
      activeCount++;
    }
    if ((waveBits & 0x04) !== 0) {
      out &= pulse;
      activeCount++;
    }
    if ((waveBits & 0x08) !== 0) {
      out &= noise;
      activeCount++;
    }

    if (activeCount > 1) {
      // 6581 combined waveforms have stronger bit-fade attenuation than 8580
      out = model === '6581' ? Math.floor(out * 0.72) : Math.floor(out * 0.88);
    }

    this.lastWaveOut = out;
    return out;
  }

  outputSample(ringSource: SidVoice, model: SidChipModel): number {
    const wave12 = this.outputWaveform(ringSource, model);
    // Center 12-bit waveform around 0 (-2048..+2047) and multiply by 8-bit envelope (0..255)
    const centered = (wave12 - 2048) / 2048;
    return centered * (this.envCounter / 255);
  }
}

/**
 * reSID-inspired Multimode State-Variable Filter (MOS 6581 nonlinear / MOS 8580 clean).
 */
export class SidFilter {
  fc = 0; // 11-bit 0..2047
  res = 0; // 4-bit 0..15
  filt = 0; // 4-bit routing mask (FILT1..FILTEX)
  mode = 0; // 4-bit high nibble of $18 (LP, BP, HP, 3OFF)
  vol = 15; // 4-bit 0..15

  private vlp = 0;
  private vbp = 0;
  private vhp = 0;

  reset() {
    this.fc = 0;
    this.res = 0;
    this.filt = 0;
    this.mode = 0;
    this.vol = 15;
    this.vlp = 0;
    this.vbp = 0;
    this.vhp = 0;
  }

  process(v1: number, v2: number, v3: number, sampleRate: number, model: SidChipModel): number {
    let vi = 0; // routed into filter
    let vn = 0; // bypassed around filter

    if ((this.filt & FILT_BITS.FILT1) !== 0) vi += v1;
    else vn += v1;

    if ((this.filt & FILT_BITS.FILT2) !== 0) vi += v2;
    else vn += v2;

    if ((this.filt & FILT_BITS.FILT3) !== 0) {
      vi += v3;
    } else if ((this.mode & MODE_BITS.VOICE3_OFF) === 0) {
      vn += v3;
    }

    // 2x oversampled Chamberlin state-variable filter for stability at high cutoff & resonance
    const cutoffHz = Math.min(sampleRate * 0.42, sidCutoffToHz(this.fc, model));
    const f = Math.min(0.82, 2 * Math.sin((Math.PI * cutoffHz) / (sampleRate * 2)));
    // Resonance q: 6581 has softer maximum resonance, 8580 reaches tighter peak
    const resNorm = this.res / 15;
    const q = model === '8580'
      ? Math.max(0.18, 1.35 - resNorm * 1.15)
      : Math.max(0.28, 1.45 - resNorm * 1.12);

    for (let step = 0; step < 2; step++) {
      const inputDrive = model === '6581' ? Math.tanh(vi * 0.85) : vi * 0.85;
      this.vhp = inputDrive - this.vlp - q * this.vbp;
      this.vbp += f * this.vhp;
      if (model === '6581') {
        // Subtle 6581 FET distortion in the bandpass integrator
        this.vbp = Math.tanh(this.vbp * 1.15) / 1.15;
      }
      this.vlp += f * this.vbp;
    }

    let vf = 0;
    if ((this.mode & MODE_BITS.LP) !== 0) vf += this.vlp;
    if ((this.mode & MODE_BITS.BP) !== 0) vf += this.vbp;
    if ((this.mode & MODE_BITS.HP) !== 0) vf += this.vhp;

    const mixed = (vf + vn * 0.85) * (this.vol / 15) * 0.42;
    return Math.max(-1, Math.min(1, mixed));
  }
}

/**
 * Full Single MOS 6581 / 8580 SID Chip Emulator with all 29 registers ($00..$1C).
 */
export class SidChip {
  model: SidChipModel;
  clockMode: SidClockMode;
  voices: [SidVoice, SidVoice, SidVoice];
  filter: SidFilter;
  registers: Uint8Array;
  potX = 128;
  potY = 128;

  constructor(model: SidChipModel = '6581', clockMode: SidClockMode = 'PAL') {
    this.model = model;
    this.clockMode = clockMode;
    this.voices = [new SidVoice(), new SidVoice(), new SidVoice()];
    this.filter = new SidFilter();
    this.registers = new Uint8Array(SID_REG_COUNT);
  }

  reset() {
    this.voices.forEach((v) => v.reset());
    this.filter.reset();
    this.registers.fill(0);
    this.potX = 128;
    this.potY = 128;
  }

  writeRegister(offset: number, value: number) {
    const reg = offset & 0x1f;
    const val = value & 0xff;
    if (reg >= SID_WRITABLE_REG_COUNT) return; // $19..$1C are read-only
    this.registers[reg] = val;

    if (reg <= 0x14) {
      const voiceIdx = Math.floor(reg / 7);
      const localReg = reg % 7;
      const v = this.voices[voiceIdx];
      switch (localReg) {
        case 0:
          v.freq = (v.freq & 0xff00) | val;
          break;
        case 1:
          v.freq = (v.freq & 0x00ff) | (val << 8);
          break;
        case 2:
          v.pw = (v.pw & 0x0f00) | val;
          break;
        case 3:
          v.pw = (v.pw & 0x00ff) | ((val & 0x0f) << 8);
          this.registers[reg] = val & 0x0f;
          break;
        case 4:
          v.writeCtrl(val);
          break;
        case 5:
          v.ad = val;
          break;
        case 6:
          v.sr = val;
          break;
      }
      return;
    }

    switch (reg) {
      case 0x15:
        this.registers[0x15] = val & 0x07;
        this.filter.fc = (this.filter.fc & 0x7f8) | (val & 0x07);
        break;
      case 0x16:
        this.filter.fc = (this.filter.fc & 0x007) | (val << 3);
        break;
      case 0x17:
        this.filter.res = (val >> 4) & 0x0f;
        this.filter.filt = val & 0x0f;
        break;
      case 0x18:
        this.filter.mode = val & 0xf0;
        this.filter.vol = val & 0x0f;
        break;
    }
  }

  loadRegisters(regs: number[]) {
    for (let i = 0; i < Math.min(regs.length, SID_WRITABLE_REG_COUNT); i++) {
      this.writeRegister(i, regs[i]);
    }
  }

  readRegister(offset: number): number {
    const reg = offset & 0x1f;
    if (reg === 0x19) return this.potX & 0xff;
    if (reg === 0x1a) return this.potY & 0xff;
    if (reg === 0x1b) return (this.voices[2].lastWaveOut >> 4) & 0xff;
    if (reg === 0x1c) return this.voices[2].envCounter & 0xff;
    if (reg < SID_WRITABLE_REG_COUNT) return this.registers[reg];
    return 0;
  }

  getAllRegisters(): number[] {
    const out = new Array(SID_REG_COUNT);
    for (let i = 0; i < SID_WRITABLE_REG_COUNT; i++) {
      out[i] = this.registers[i];
    }
    out[0x19] = this.readRegister(0x19);
    out[0x1a] = this.readRegister(0x1a);
    out[0x1b] = this.readRegister(0x1b);
    out[0x1c] = this.readRegister(0x1c);
    return out;
  }

  clockSample(sampleRate: number): number {
    const cyclesPerSample = SID_CLOCK_HZ[this.clockMode] / sampleRate;
    const [v1, v2, v3] = this.voices;

    // Clock waveforms with authentic cross-voice sync chaining (V1<-V3, V2<-V1, V3<-V2)
    v1.clockWaveform(cyclesPerSample, v3);
    v2.clockWaveform(cyclesPerSample, v1);
    v3.clockWaveform(cyclesPerSample, v2);

    // Clock envelopes
    v1.clockEnvelope(cyclesPerSample);
    v2.clockEnvelope(cyclesPerSample);
    v3.clockEnvelope(cyclesPerSample);

    // Compute voice outputs with cross-voice ring modulation chaining
    const s1 = v1.outputSample(v3, this.model);
    const s2 = v2.outputSample(v1, this.model);
    const s3 = v3.outputSample(v2, this.model);

    // Update read-only shadow registers
    this.registers[0x19] = this.potX & 0xff;
    this.registers[0x1a] = this.potY & 0xff;
    this.registers[0x1b] = (v3.lastWaveOut >> 4) & 0xff;
    this.registers[0x1c] = v3.envCounter & 0xff;

    return this.filter.process(s1, s2, s3, sampleRate, this.model);
  }
}

/**
 * Dual SID Stereo Emulation Engine (SID 1 @ $D400 + SID 2 @ $D420).
 */
export class DualSidEngine {
  chips: [SidChip, SidChip];
  pans: [number, number];
  clockMode: SidClockMode;

  constructor(initialState?: DualSidState) {
    const state = initialState ?? createDefaultDualSidState();
    this.clockMode = state.clock;
    this.chips = [
      new SidChip(state.chips[0].model, state.clock),
      new SidChip(state.chips[1].model, state.clock),
    ];
    this.pans = [state.chips[0].pan, state.chips[1].pan];
    this.chips[0].loadRegisters(state.chips[0].registers);
    this.chips[1].loadRegisters(state.chips[1].registers);
  }

  writeRegister(chip: SidChipIndex, offset: number, value: number) {
    this.chips[chip].writeRegister(offset, value);
  }

  setChipModel(chip: SidChipIndex, model: SidChipModel) {
    this.chips[chip].model = model;
  }

  setChipPan(chip: SidChipIndex, pan: number) {
    this.pans[chip] = Math.max(-1, Math.min(1, pan));
  }

  setClockMode(clock: SidClockMode) {
    this.clockMode = clock;
    this.chips[0].clockMode = clock;
    this.chips[1].clockMode = clock;
  }

  setPots(x01: number, y01: number) {
    const px = Math.max(0, Math.min(255, Math.round(x01 * 255)));
    const py = Math.max(0, Math.min(255, Math.round(y01 * 255)));
    this.chips[0].potX = px;
    this.chips[0].potY = py;
    this.chips[1].potX = px;
    this.chips[1].potY = py;
  }

  renderStereoBlock(left: Float32Array, right: Float32Array, sampleRate: number) {
    // Equal-power pan gains for SID 1 and SID 2
    const angle0 = ((this.pans[0] + 1) * Math.PI) / 4;
    const gain0L = Math.cos(angle0);
    const gain0R = Math.sin(angle0);

    const angle1 = ((this.pans[1] + 1) * Math.PI) / 4;
    const gain1L = Math.cos(angle1);
    const gain1R = Math.sin(angle1);

    const c0 = this.chips[0];
    const c1 = this.chips[1];

    for (let i = 0; i < left.length; i++) {
      const s0 = c0.clockSample(sampleRate);
      const s1 = c1.clockSample(sampleRate);
      left[i] = Math.max(-1, Math.min(1, s0 * gain0L + s1 * gain1L));
      right[i] = Math.max(-1, Math.min(1, s0 * gain0R + s1 * gain1R));
    }
  }

  exportState(): DualSidState {
    const buildChip = (idx: SidChipIndex): SidChipState => ({
      id: idx,
      baseAddress: idx === 0 ? 0xd400 : 0xd420,
      model: this.chips[idx].model,
      pan: this.pans[idx],
      registers: this.chips[idx].getAllRegisters(),
    });
    return {
      clock: this.clockMode,
      chips: [buildChip(0), buildChip(1)],
    };
  }
}
