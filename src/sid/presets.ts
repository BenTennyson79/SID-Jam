import { CTRL_BITS, DualSidState, FILT_BITS, KitConfig, MODE_BITS, PadConfig } from './types';
import { noteToSidFreq } from './resid';

function buildRegisters(config: {
  v1Freq: string;
  v1Pw: number;
  v1Ctrl: number;
  v1Ad: number;
  v1Sr: number;
  v2Freq: string;
  v2Pw: number;
  v2Ctrl: number;
  v2Ad: number;
  v2Sr: number;
  v3Freq: string;
  v3Pw: number;
  v3Ctrl: number;
  v3Ad: number;
  v3Sr: number;
  fc: number;
  res: number;
  filt: number;
  mode: number;
  vol: number;
  detuneCents?: number;
}): number[] {
  const regs = new Array(29).fill(0);
  const f1 = noteToSidFreq(config.v1Freq, 'PAL', config.detuneCents || 0);
  const f2 = noteToSidFreq(config.v2Freq, 'PAL', config.detuneCents || 0);
  const f3 = noteToSidFreq(config.v3Freq, 'PAL', 0);

  regs[0x00] = f1 & 0xff;
  regs[0x01] = (f1 >> 8) & 0xff;
  regs[0x02] = config.v1Pw & 0xff;
  regs[0x03] = (config.v1Pw >> 8) & 0x0f;
  regs[0x04] = config.v1Ctrl & 0xff;
  regs[0x05] = config.v1Ad & 0xff;
  regs[0x06] = config.v1Sr & 0xff;

  regs[0x07] = f2 & 0xff;
  regs[0x08] = (f2 >> 8) & 0xff;
  regs[0x09] = config.v2Pw & 0xff;
  regs[0x0a] = (config.v2Pw >> 8) & 0x0f;
  regs[0x0b] = config.v2Ctrl & 0xff;
  regs[0x0c] = config.v2Ad & 0xff;
  regs[0x0d] = config.v2Sr & 0xff;

  regs[0x0e] = f3 & 0xff;
  regs[0x0f] = (f3 >> 8) & 0xff;
  regs[0x10] = config.v3Pw & 0xff;
  regs[0x11] = (config.v3Pw >> 8) & 0x0f;
  regs[0x12] = config.v3Ctrl & 0xff;
  regs[0x13] = config.v3Ad & 0xff;
  regs[0x14] = config.v3Sr & 0xff;

  regs[0x15] = config.fc & 0x07;
  regs[0x16] = (config.fc >> 3) & 0xff;
  regs[0x17] = ((config.res & 0x0f) << 4) | (config.filt & 0x0f);
  regs[0x18] = (config.mode & 0xf0) | (config.vol & 0x0f);
  regs[0x19] = 0x80;
  regs[0x1a] = 0x80;
  return regs;
}

export const FACTORY_KITS: KitConfig[] = [
  {
    name: 'Commodore Boss 6581/8580',
    key: 'C Minor',
    tempo: 132,
    vibe: 'Boss Battle',
    sidState: {
      clock: 'PAL',
      chips: [
        {
          id: 0,
          baseAddress: 0xd400,
          model: '6581',
          pan: -0.45,
          registers: buildRegisters({
            v1Freq: 'C2', v1Pw: 0x0680, v1Ctrl: CTRL_BITS.PULSE, v1Ad: 0x06, v1Sr: 0x84,
            v2Freq: 'G3', v2Pw: 0x0400, v2Ctrl: CTRL_BITS.SAW, v2Ad: 0x05, v2Sr: 0x95,
            v3Freq: 'C2', v3Pw: 0x0800, v3Ctrl: CTRL_BITS.TRI, v3Ad: 0x03, v3Sr: 0x02,
            fc: 920, res: 8, filt: FILT_BITS.FILT1 | FILT_BITS.FILT2, mode: MODE_BITS.LP, vol: 15,
          }),
        },
        {
          id: 1,
          baseAddress: 0xd420,
          model: '8580',
          pan: 0.45,
          registers: buildRegisters({
            v1Freq: 'Eb4', v1Pw: 0x0320, v1Ctrl: CTRL_BITS.PULSE, v1Ad: 0x04, v1Sr: 0x74,
            v2Freq: 'C4', v2Pw: 0x0700, v2Ctrl: CTRL_BITS.SAW | CTRL_BITS.PULSE, v2Ad: 0x16, v2Sr: 0xa6,
            v3Freq: 'C5', v3Pw: 0x0800, v3Ctrl: CTRL_BITS.NOISE, v3Ad: 0x02, v3Sr: 0x02,
            fc: 1280, res: 6, filt: FILT_BITS.FILT1 | FILT_BITS.FILT2, mode: MODE_BITS.LP, vol: 15,
            detuneCents: 6,
          }),
        },
      ],
    },
    pads: [
      {
        id: 1, name: 'SID KICK', type: 'drum', chip: 0, voice: 2,
        patch: { ctrl: CTRL_BITS.TRI, pw: 0x0800, ad: 0x03, sr: 0x02, filterEnable: false, drumStyle: 'kick' },
        sequence: ['C2', null, null, null, 'C2', null, 'C2', null, 'C2', null, null, null, 'C2', null, null, 'G1'],
      },
      {
        id: 2, name: 'NOISE SNARE', type: 'drum', chip: 1, voice: 2,
        patch: { ctrl: CTRL_BITS.NOISE, pw: 0x0800, ad: 0x04, sr: 0x03, filterEnable: false, drumStyle: 'snare' },
        sequence: [null, null, null, null, 'C4', null, null, null, null, null, null, null, 'C4', null, 'G4', null],
      },
      {
        id: 3, name: 'PULSE BASS', type: 'bass', chip: 0, voice: 0,
        patch: { ctrl: CTRL_BITS.PULSE, pw: 0x0580, ad: 0x06, sr: 0x84, filterEnable: true },
        sequence: ['C2', null, 'C2', 'C3', 'Eb2', null, 'G2', null, 'F2', null, 'F2', 'Ab2', 'G2', null, 'Bb2', 'G2'],
      },
      {
        id: 4, name: 'SAW LEAD', type: 'lead', chip: 0, voice: 1,
        patch: { ctrl: CTRL_BITS.SAW, pw: 0x0400, ad: 0x05, sr: 0x95, filterEnable: true },
        sequence: ['C4', null, 'Eb4', 'G4', null, 'F4', 'Eb4', 'D4', 'C4', null, 'G3', 'Bb3', 'C4', 'D4', 'Eb4', null],
      },
      {
        id: 5, name: 'ARP CHORD', type: 'arp', chip: 1, voice: 0,
        patch: { ctrl: CTRL_BITS.PULSE, pw: 0x0300, ad: 0x04, sr: 0x64, filterEnable: true, detuneCents: 5 },
        sequence: ['C4', 'Eb4', 'G4', 'C5', 'C4', 'Eb4', 'G4', 'Bb4', 'F4', 'Ab4', 'C5', 'F4', 'G4', 'B4', 'D5', 'G4'],
      },
      {
        id: 6, name: 'DUAL PAD', type: 'chord', chip: 1, voice: 1,
        patch: { ctrl: CTRL_BITS.SAW | CTRL_BITS.PULSE, pw: 0x0700, ad: 0x16, sr: 0xa6, filterEnable: true, detuneCents: -7 },
        sequence: ['C3', null, null, null, 'Eb3', null, null, null, 'F3', null, null, null, 'G3', null, null, null],
      },
      {
        id: 7, name: 'RING FX', type: 'fx', chip: 1, voice: 1,
        patch: { ctrl: CTRL_BITS.TRI | CTRL_BITS.RING, pw: 0x0800, ad: 0x05, sr: 0x54, filterEnable: true },
        sequence: [null, null, 'G5', null, null, 'Eb5', null, null, null, null, 'F5', null, null, 'D5', 'C5', null],
      },
      {
        id: 8, name: 'CRISP HAT', type: 'drum', chip: 1, voice: 2,
        patch: { ctrl: CTRL_BITS.NOISE, pw: 0x0800, ad: 0x01, sr: 0x01, filterEnable: false, drumStyle: 'hihat' },
        sequence: ['C6', null, 'C6', 'C6', null, null, 'C6', null, 'C6', null, 'C6', 'C6', null, 'C6', 'C6', null],
      },
    ],
  },
  {
    name: '8580 Acid Resonator',
    key: 'D Minor',
    tempo: 126,
    vibe: 'Cyberpunk City',
    sidState: {
      clock: 'PAL',
      chips: [
        {
          id: 0,
          baseAddress: 0xd400,
          model: '8580',
          pan: -0.35,
          registers: buildRegisters({
            v1Freq: 'D2', v1Pw: 0x0280, v1Ctrl: CTRL_BITS.SAW, v1Ad: 0x05, v1Sr: 0x63,
            v2Freq: 'A2', v2Pw: 0x0480, v2Ctrl: CTRL_BITS.PULSE | CTRL_BITS.SYNC, v2Ad: 0x05, v2Sr: 0x74,
            v3Freq: 'D2', v3Pw: 0x0800, v3Ctrl: CTRL_BITS.TRI, v3Ad: 0x03, v3Sr: 0x02,
            fc: 640, res: 13, filt: FILT_BITS.FILT1 | FILT_BITS.FILT2, mode: MODE_BITS.LP, vol: 15,
          }),
        },
        {
          id: 1,
          baseAddress: 0xd420,
          model: '8580',
          pan: 0.35,
          registers: buildRegisters({
            v1Freq: 'D4', v1Pw: 0x0300, v1Ctrl: CTRL_BITS.PULSE, v1Ad: 0x04, v1Sr: 0x53,
            v2Freq: 'F4', v2Pw: 0x0600, v2Ctrl: CTRL_BITS.TRI | CTRL_BITS.SAW, v2Ad: 0x17, v2Sr: 0x85,
            v3Freq: 'D5', v3Pw: 0x0800, v3Ctrl: CTRL_BITS.NOISE, v3Ad: 0x02, v3Sr: 0x02,
            fc: 1120, res: 10, filt: FILT_BITS.FILT1 | FILT_BITS.FILT2, mode: MODE_BITS.BP | MODE_BITS.LP, vol: 15,
            detuneCents: 9,
          }),
        },
      ],
    },
    pads: [
      {
        id: 1, name: 'ACID KICK', type: 'drum', chip: 0, voice: 2,
        patch: { ctrl: CTRL_BITS.TRI, pw: 0x0800, ad: 0x03, sr: 0x02, filterEnable: false, drumStyle: 'kick' },
        sequence: ['D2', null, null, null, 'D2', null, null, null, 'D2', null, null, null, 'D2', null, 'D2', null],
      },
      {
        id: 2, name: 'CYBER SNAP', type: 'drum', chip: 1, voice: 2,
        patch: { ctrl: CTRL_BITS.NOISE, pw: 0x0800, ad: 0x03, sr: 0x03, filterEnable: false, drumStyle: 'snare' },
        sequence: [null, null, null, null, 'D4', null, null, null, null, null, null, null, 'D4', null, null, 'A4'],
      },
      {
        id: 3, name: '303 SAW', type: 'bass', chip: 0, voice: 0,
        patch: { ctrl: CTRL_BITS.SAW, pw: 0x0300, ad: 0x05, sr: 0x63, filterEnable: true },
        sequence: ['D2', 'D2', 'D3', 'D2', 'F2', null, 'A2', 'G2', 'D2', 'D3', 'C3', 'A2', 'Bb2', null, 'A2', 'G2'],
      },
      {
        id: 4, name: 'SYNC STAB', type: 'lead', chip: 0, voice: 1,
        patch: { ctrl: CTRL_BITS.PULSE | CTRL_BITS.SYNC, pw: 0x0480, ad: 0x05, sr: 0x74, filterEnable: true },
        sequence: [null, null, 'A3', null, null, 'F3', null, 'G3', null, null, 'A3', 'C4', null, 'Bb3', 'A3', null],
      },
      {
        id: 5, name: 'NEON ARP', type: 'arp', chip: 1, voice: 0,
        patch: { ctrl: CTRL_BITS.PULSE, pw: 0x0240, ad: 0x04, sr: 0x53, filterEnable: true, detuneCents: 8 },
        sequence: ['D4', 'F4', 'A4', 'D5', 'A4', 'F4', 'D4', 'A3', 'Bb3', 'D4', 'F4', 'Bb4', 'A4', 'E4', 'C#4', 'A3'],
      },
      {
        id: 6, name: 'GLASS PAD', type: 'chord', chip: 1, voice: 1,
        patch: { ctrl: CTRL_BITS.TRI | CTRL_BITS.SAW, pw: 0x0600, ad: 0x26, sr: 0x95, filterEnable: true, detuneCents: -6 },
        sequence: ['D3', null, null, null, 'F3', null, null, null, 'Bb2', null, null, null, 'A2', null, null, null],
      },
      {
        id: 7, name: 'LASER TOM', type: 'fx', chip: 0, voice: 2,
        patch: { ctrl: CTRL_BITS.TRI | CTRL_BITS.PULSE, pw: 0x0500, ad: 0x04, sr: 0x02, filterEnable: false, drumStyle: 'tom' },
        sequence: [null, null, null, 'A3', null, null, null, null, null, null, 'F3', null, null, 'D3', null, null],
      },
      {
        id: 8, name: 'TICK HAT', type: 'drum', chip: 1, voice: 2,
        patch: { ctrl: CTRL_BITS.NOISE, pw: 0x0800, ad: 0x01, sr: 0x01, filterEnable: false, drumStyle: 'hihat' },
        sequence: [null, null, 'D6', null, null, null, 'D6', 'D6', null, null, 'D6', null, null, 'D6', 'D6', null],
      },
    ],
  },
  {
    name: 'Space Ring-Mod 6581',
    key: 'A Minor',
    tempo: 114,
    vibe: 'Space Shooter',
    sidState: {
      clock: 'NTSC',
      chips: [
        {
          id: 0,
          baseAddress: 0xd400,
          model: '6581',
          pan: -0.6,
          registers: buildRegisters({
            v1Freq: 'A2', v1Pw: 0x0800, v1Ctrl: CTRL_BITS.PULSE | CTRL_BITS.TRI, v1Ad: 0x06, v1Sr: 0x85,
            v2Freq: 'E4', v2Pw: 0x0500, v2Ctrl: CTRL_BITS.TRI | CTRL_BITS.RING, v2Ad: 0x15, v2Sr: 0x95,
            v3Freq: 'A2', v3Pw: 0x0800, v3Ctrl: CTRL_BITS.TRI, v3Ad: 0x04, v3Sr: 0x03,
            fc: 860, res: 9, filt: FILT_BITS.FILT1 | FILT_BITS.FILT2, mode: MODE_BITS.LP, vol: 15,
          }),
        },
        {
          id: 1,
          baseAddress: 0xd420,
          model: '6581',
          pan: 0.6,
          registers: buildRegisters({
            v1Freq: 'A3', v1Pw: 0x0380, v1Ctrl: CTRL_BITS.SAW, v1Ad: 0x05, v1Sr: 0x84,
            v2Freq: 'C4', v2Pw: 0x0780, v2Ctrl: CTRL_BITS.PULSE, v2Ad: 0x26, v2Sr: 0xb6,
            v3Freq: 'A4', v3Pw: 0x0800, v3Ctrl: CTRL_BITS.NOISE, v3Ad: 0x03, v3Sr: 0x02,
            fc: 1180, res: 7, filt: FILT_BITS.FILT1 | FILT_BITS.FILT2, mode: MODE_BITS.BP, vol: 15,
            detuneCents: -8,
          }),
        },
      ],
    },
    pads: [
      {
        id: 1, name: 'ORBIT KICK', type: 'drum', chip: 0, voice: 2,
        patch: { ctrl: CTRL_BITS.TRI, pw: 0x0800, ad: 0x04, sr: 0x02, filterEnable: false, drumStyle: 'kick' },
        sequence: ['A1', null, null, null, null, null, 'A1', null, 'A1', null, null, null, null, null, 'E2', null],
      },
      {
        id: 2, name: 'STATIC HIT', type: 'drum', chip: 1, voice: 2,
        patch: { ctrl: CTRL_BITS.NOISE, pw: 0x0800, ad: 0x04, sr: 0x03, filterEnable: false, drumStyle: 'snare' },
        sequence: [null, null, null, null, 'A4', null, null, null, null, null, null, null, 'A4', null, null, null],
      },
      {
        id: 3, name: 'WARP BASS', type: 'bass', chip: 0, voice: 0,
        patch: { ctrl: CTRL_BITS.PULSE, pw: 0x0700, ad: 0x06, sr: 0x85, filterEnable: true },
        sequence: ['A2', null, 'A2', 'E2', 'F2', null, 'F2', 'C2', 'G2', null, 'G2', 'D2', 'E2', null, 'E2', 'G2'],
      },
      {
        id: 4, name: 'RING BELL', type: 'lead', chip: 0, voice: 1,
        patch: { ctrl: CTRL_BITS.TRI | CTRL_BITS.RING, pw: 0x0500, ad: 0x15, sr: 0x75, filterEnable: true },
        sequence: ['E4', null, null, 'C4', null, 'A3', null, null, 'G4', null, 'E4', null, 'D4', null, 'B3', null],
      },
      {
        id: 5, name: 'STAR ARP', type: 'arp', chip: 1, voice: 0,
        patch: { ctrl: CTRL_BITS.SAW, pw: 0x0380, ad: 0x05, sr: 0x74, filterEnable: true, detuneCents: 6 },
        sequence: ['A3', 'C4', 'E4', 'A4', 'F3', 'A3', 'C4', 'F4', 'G3', 'B3', 'D4', 'G4', 'E3', 'G#3', 'B3', 'E4'],
      },
      {
        id: 6, name: 'NEBULA PAD', type: 'chord', chip: 1, voice: 1,
        patch: { ctrl: CTRL_BITS.PULSE, pw: 0x0780, ad: 0x26, sr: 0xb6, filterEnable: true, detuneCents: -8 },
        sequence: ['A3', null, null, null, 'F3', null, null, null, 'G3', null, null, null, 'E3', null, null, null],
      },
      {
        id: 7, name: 'COMET PING', type: 'fx', chip: 0, voice: 1,
        patch: { ctrl: CTRL_BITS.PULSE | CTRL_BITS.SAW, pw: 0x0200, ad: 0x04, sr: 0x43, filterEnable: true },
        sequence: [null, 'A5', null, null, null, null, 'E5', null, null, 'G5', null, null, null, null, 'D5', null],
      },
      {
        id: 8, name: 'DUST HAT', type: 'drum', chip: 1, voice: 2,
        patch: { ctrl: CTRL_BITS.NOISE, pw: 0x0800, ad: 0x01, sr: 0x01, filterEnable: false, drumStyle: 'hihat' },
        sequence: ['A6', null, 'A6', null, 'A6', null, 'A6', 'A6', 'A6', null, 'A6', null, 'A6', null, 'A6', null],
      },
    ],
  },
];

export function cloneKit(kit: KitConfig): KitConfig {
  return {
    ...kit,
    sidState: {
      clock: kit.sidState.clock,
      chips: [
        { ...kit.sidState.chips[0], registers: [...kit.sidState.chips[0].registers] },
        { ...kit.sidState.chips[1], registers: [...kit.sidState.chips[1].registers] },
      ],
    },
    pads: kit.pads.map((p: PadConfig) => ({
      ...p,
      patch: { ...p.patch },
      sequence: [...p.sequence],
    })),
  };
}

export function createSidRegisterSnapshotPromptContext(state: DualSidState): string {
  const formatChip = (chipIdx: 0 | 1) => {
    const c = state.chips[chipIdx];
    const base = c.baseAddress.toString(16).toUpperCase();
    const hexList = c.registers
      .slice(0, 25)
      .map((v, i) => `$${(c.baseAddress + i).toString(16).toUpperCase()}=0x${(v & 0xff).toString(16).toUpperCase().padStart(2, '0')}`)
      .join(', ');
    return `SID ${chipIdx + 1} ($${base}, model=${c.model}, pan=${c.pan.toFixed(2)}): [${hexList}]`;
  };
  return `Clock=${state.clock}\n${formatChip(0)}\n${formatChip(1)}`;
}
