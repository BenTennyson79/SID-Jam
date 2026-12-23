export type SidChipModel = '6581' | '8580';
export type SidClockMode = 'PAL' | 'NTSC';
export type SidChipIndex = 0 | 1;

export const SID_CLOCK_HZ: Record<SidClockMode, number> = {
  PAL: 985248,
  NTSC: 1022727,
};

export const SID_REG_COUNT = 29; // $00..$1C (25 writable + 4 read-only)
export const SID_WRITABLE_REG_COUNT = 25; // $00..$18

export const CTRL_BITS = {
  GATE: 0x01,
  SYNC: 0x02,
  RING: 0x04,
  TEST: 0x08,
  TRI: 0x10,
  SAW: 0x20,
  PULSE: 0x40,
  NOISE: 0x80,
} as const;

export const FILT_BITS = {
  FILT1: 0x01,
  FILT2: 0x02,
  FILT3: 0x04,
  FILTEX: 0x08,
} as const;

export const MODE_BITS = {
  LP: 0x10,
  BP: 0x20,
  HP: 0x40,
  VOICE3_OFF: 0x80,
} as const;

export interface SidRegisterInfo {
  offset: number;
  hexOffset: string;
  name: string;
  group: 'voice1' | 'voice2' | 'voice3' | 'filter' | 'readonly';
  writable: boolean;
  description: string;
  bitLabels?: string[]; // MSB (bit 7) to LSB (bit 0)
}

export const SID_REGISTER_MAP: SidRegisterInfo[] = [
  // Voice 1 ($00 - $06)
  { offset: 0x00, hexOffset: '00', name: 'V1_FREQ_LO', group: 'voice1', writable: true, description: 'Voice 1 Frequency Low Byte (bits 0–7)' },
  { offset: 0x01, hexOffset: '01', name: 'V1_FREQ_HI', group: 'voice1', writable: true, description: 'Voice 1 Frequency High Byte (bits 8–15)' },
  { offset: 0x02, hexOffset: '02', name: 'V1_PW_LO', group: 'voice1', writable: true, description: 'Voice 1 Pulse Width Low Byte (bits 0–7)' },
  { offset: 0x03, hexOffset: '03', name: 'V1_PW_HI', group: 'voice1', writable: true, description: 'Voice 1 Pulse Width High Nibble (bits 0–3)' },
  { offset: 0x04, hexOffset: '04', name: 'V1_CTRL', group: 'voice1', writable: true, description: 'Voice 1 Control Register', bitLabels: ['NOISE', 'PULSE', 'SAW', 'TRI', 'TEST', 'RING', 'SYNC', 'GATE'] },
  { offset: 0x05, hexOffset: '05', name: 'V1_AD', group: 'voice1', writable: true, description: 'Voice 1 Attack (hi) / Decay (lo)' },
  { offset: 0x06, hexOffset: '06', name: 'V1_SR', group: 'voice1', writable: true, description: 'Voice 1 Sustain (hi) / Release (lo)' },
  // Voice 2 ($07 - $0D)
  { offset: 0x07, hexOffset: '07', name: 'V2_FREQ_LO', group: 'voice2', writable: true, description: 'Voice 2 Frequency Low Byte (bits 0–7)' },
  { offset: 0x08, hexOffset: '08', name: 'V2_FREQ_HI', group: 'voice2', writable: true, description: 'Voice 2 Frequency High Byte (bits 8–15)' },
  { offset: 0x09, hexOffset: '09', name: 'V2_PW_LO', group: 'voice2', writable: true, description: 'Voice 2 Pulse Width Low Byte (bits 0–7)' },
  { offset: 0x0a, hexOffset: '0A', name: 'V2_PW_HI', group: 'voice2', writable: true, description: 'Voice 2 Pulse Width High Nibble (bits 0–3)' },
  { offset: 0x0b, hexOffset: '0B', name: 'V2_CTRL', group: 'voice2', writable: true, description: 'Voice 2 Control Register', bitLabels: ['NOISE', 'PULSE', 'SAW', 'TRI', 'TEST', 'RING', 'SYNC', 'GATE'] },
  { offset: 0x0c, hexOffset: '0C', name: 'V2_AD', group: 'voice2', writable: true, description: 'Voice 2 Attack (hi) / Decay (lo)' },
  { offset: 0x0d, hexOffset: '0D', name: 'V2_SR', group: 'voice2', writable: true, description: 'Voice 2 Sustain (hi) / Release (lo)' },
  // Voice 3 ($0E - $14)
  { offset: 0x0e, hexOffset: '0E', name: 'V3_FREQ_LO', group: 'voice3', writable: true, description: 'Voice 3 Frequency Low Byte (bits 0–7)' },
  { offset: 0x0f, hexOffset: '0F', name: 'V3_FREQ_HI', group: 'voice3', writable: true, description: 'Voice 3 Frequency High Byte (bits 8–15)' },
  { offset: 0x10, hexOffset: '10', name: 'V3_PW_LO', group: 'voice3', writable: true, description: 'Voice 3 Pulse Width Low Byte (bits 0–7)' },
  { offset: 0x11, hexOffset: '11', name: 'V3_PW_HI', group: 'voice3', writable: true, description: 'Voice 3 Pulse Width High Nibble (bits 0–3)' },
  { offset: 0x12, hexOffset: '12', name: 'V3_CTRL', group: 'voice3', writable: true, description: 'Voice 3 Control Register', bitLabels: ['NOISE', 'PULSE', 'SAW', 'TRI', 'TEST', 'RING', 'SYNC', 'GATE'] },
  { offset: 0x13, hexOffset: '13', name: 'V3_AD', group: 'voice3', writable: true, description: 'Voice 3 Attack (hi) / Decay (lo)' },
  { offset: 0x14, hexOffset: '14', name: 'V3_SR', group: 'voice3', writable: true, description: 'Voice 3 Sustain (hi) / Release (lo)' },
  // Filter & Master ($15 - $18)
  { offset: 0x15, hexOffset: '15', name: 'FC_LO', group: 'filter', writable: true, description: 'Filter Cutoff Low 3 Bits (bits 0–2)' },
  { offset: 0x16, hexOffset: '16', name: 'FC_HI', group: 'filter', writable: true, description: 'Filter Cutoff High 8 Bits (bits 3–10)' },
  { offset: 0x17, hexOffset: '17', name: 'RES_FILT', group: 'filter', writable: true, description: 'Resonance (hi) / Filter Voice Routing (lo)', bitLabels: ['RES3', 'RES2', 'RES1', 'RES0', 'FILTEX', 'FILT3', 'FILT2', 'FILT1'] },
  { offset: 0x18, hexOffset: '18', name: 'MODE_VOL', group: 'filter', writable: true, description: 'Filter Mode (hi) / Master Volume (lo)', bitLabels: ['3OFF', 'HP', 'BP', 'LP', 'VOL3', 'VOL2', 'VOL1', 'VOL0'] },
  // Read-only ($19 - $1C)
  { offset: 0x19, hexOffset: '19', name: 'POTX', group: 'readonly', writable: false, description: 'Paddle X A/D Converter (Read-Only)' },
  { offset: 0x1a, hexOffset: '1A', name: 'POTY', group: 'readonly', writable: false, description: 'Paddle Y A/D Converter (Read-Only)' },
  { offset: 0x1b, hexOffset: '1B', name: 'OSC3', group: 'readonly', writable: false, description: 'Voice 3 Oscillator Output (Read-Only)' },
  { offset: 0x1c, hexOffset: '1C', name: 'ENV3', group: 'readonly', writable: false, description: 'Voice 3 Envelope Output (Read-Only)' },
];

export const SID_ATTACK_MS = [2, 8, 16, 24, 38, 56, 68, 80, 100, 250, 500, 800, 1000, 3000, 5000, 8000];
export const SID_DECAY_RELEASE_MS = [6, 24, 48, 72, 114, 168, 204, 240, 300, 750, 1500, 2400, 3000, 9000, 15000, 24000];

export interface SidChipState {
  id: SidChipIndex;
  baseAddress: number; // 0xD400 or 0xD420
  model: SidChipModel;
  pan: number; // -1 (left) to +1 (right)
  registers: number[]; // length 29, 0..255
}

export interface DualSidState {
  clock: SidClockMode;
  chips: [SidChipState, SidChipState];
}

export interface SidVoicePatch {
  ctrl: number; // waveform + sync/ring/test (bit 0 gate managed by sequencer)
  pw: number; // 0..4095
  ad: number; // 0..255
  sr: number; // 0..255
  filterEnable: boolean;
  detuneCents?: number;
  drumStyle?: 'kick' | 'snare' | 'hihat' | 'tom' | 'none';
}

export interface PadConfig {
  id: number;
  name: string;
  type: 'drum' | 'bass' | 'lead' | 'chord' | 'arp' | 'fx';
  chip: SidChipIndex; // 0 = SID1, 1 = SID2
  voice: 0 | 1 | 2; // Voice 1..3
  patch: SidVoicePatch;
  sequence: (string | null)[]; // 16 steps
}

export interface KitConfig {
  name: string;
  key: string;
  tempo: number;
  vibe?: string;
  sidState: DualSidState;
  pads: PadConfig[];
}

export interface RegisterChange {
  chip: SidChipIndex;
  address: string;
  name: string;
  from: number;
  to: number;
}

export interface GeminiSidPromptResponse {
  summary: string;
  mode: 'patch' | 'kit';
  clock?: SidClockMode;
  sid1?: {
    model?: SidChipModel;
    pan?: number;
    registers?: number[]; // 25 writable bytes ($00..$18)
  };
  sid2?: {
    model?: SidChipModel;
    pan?: number;
    registers?: number[]; // 25 writable bytes ($00..$18)
  };
  kit?: {
    name: string;
    key: string;
    tempo: number;
    pads: PadConfig[];
  };
}
