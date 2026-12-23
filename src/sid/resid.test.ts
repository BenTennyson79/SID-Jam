import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DualSidEngine,
  SidChip,
  cloneDualSidState,
  createDefaultDualSidState,
  diffDualSidRegisters,
  hzToSidFreq,
  noteToSidFreq,
  sidCutoffToHz,
  sidFreqToHz,
} from './resid';
import { CTRL_BITS, FILT_BITS, MODE_BITS, SID_REGISTER_MAP, SID_REG_COUNT } from './types';
import { FACTORY_KITS } from './presets';

test('SID register map exposes all 29 hardware registers ($00..$1C)', () => {
  assert.equal(SID_REGISTER_MAP.length, SID_REG_COUNT);
  assert.equal(SID_REGISTER_MAP[0].name, 'V1_FREQ_LO');
  assert.equal(SID_REGISTER_MAP[0x18].name, 'MODE_VOL');
  assert.equal(SID_REGISTER_MAP[0x19].writable, false);
  assert.equal(SID_REGISTER_MAP[0x1c].name, 'ENV3');
  assert.equal(SID_REGISTER_MAP[0x1c].writable, false);
});

test('PAL & NTSC frequency register round-trip matches SID formula', () => {
  const a4Pal = noteToSidFreq('A4', 'PAL');
  const hzPal = sidFreqToHz(a4Pal, 'PAL');
  assert.ok(Math.abs(hzPal - 440) < 0.1, `Expected ~440Hz PAL, got ${hzPal}`);

  const a4Ntsc = noteToSidFreq('A4', 'NTSC');
  const hzNtsc = sidFreqToHz(a4Ntsc, 'NTSC');
  assert.ok(Math.abs(hzNtsc - 440) < 0.1, `Expected ~440Hz NTSC, got ${hzNtsc}`);
  assert.notEqual(a4Pal, a4Ntsc);
});

test('MOS 6581 and 8580 cutoff curves differ nonlinearly', () => {
  const mid6581 = sidCutoffToHz(1024, '6581');
  const mid8580 = sidCutoffToHz(1024, '8580');
  assert.ok(mid8580 > mid6581, '8580 linear mid cutoff should be higher than 6581 FET curve');
  assert.ok(sidCutoffToHz(2047, '6581') > 10000);
  assert.ok(sidCutoffToHz(2047, '8580') > 12000);
});

test('SidChip voice generates bounded non-zero PCM when gated and tracks ENV3/OSC3', () => {
  const chip = new SidChip('6581', 'PAL');
  const freq = hzToSidFreq(220, 'PAL');
  // Configure Voice 3 so we can also inspect read-only OSC3 ($1B) and ENV3 ($1C)
  chip.writeRegister(0x0e, freq & 0xff);
  chip.writeRegister(0x0f, (freq >> 8) & 0xff);
  chip.writeRegister(0x10, 0x00);
  chip.writeRegister(0x11, 0x08);
  chip.writeRegister(0x13, 0x02); // fast attack, short decay
  chip.writeRegister(0x14, 0xf4); // full sustain, medium release
  chip.writeRegister(0x18, MODE_BITS.LP | 0x0f); // vol 15
  chip.writeRegister(0x12, CTRL_BITS.SAW | CTRL_BITS.GATE);

  let maxAbs = 0;
  for (let i = 0; i < 1024; i++) {
    const sample = chip.clockSample(44100);
    assert.ok(Number.isFinite(sample), 'Sample must be finite');
    assert.ok(sample >= -1 && sample <= 1, 'Sample must stay within [-1, 1]');
    maxAbs = Math.max(maxAbs, Math.abs(sample));
  }

  assert.ok(maxAbs > 0.05, `Expected audible amplitude, got ${maxAbs}`);
  assert.ok(chip.readRegister(0x1c) > 200, `ENV3 should reach high level, got ${chip.readRegister(0x1c)}`);
  // Release gate and confirm envelope decays toward 0
  chip.writeRegister(0x12, CTRL_BITS.SAW);
  for (let i = 0; i < 12000; i++) {
    chip.clockSample(44100);
  }
  assert.ok(chip.readRegister(0x1c) < 120, `ENV3 should decay after gate off, got ${chip.readRegister(0x1c)}`);
});

test('All waveforms (TRI, SAW, PULSE, NOISE, combined) and Filter LP/BP/HP work cleanly', () => {
  const waveforms = [
    CTRL_BITS.TRI,
    CTRL_BITS.SAW,
    CTRL_BITS.PULSE,
    CTRL_BITS.NOISE,
    CTRL_BITS.TRI | CTRL_BITS.SAW,
    CTRL_BITS.PULSE | CTRL_BITS.SAW,
    CTRL_BITS.TRI | CTRL_BITS.RING,
    CTRL_BITS.SAW | CTRL_BITS.SYNC,
  ];
  const modes = [MODE_BITS.LP, MODE_BITS.BP, MODE_BITS.HP, MODE_BITS.LP | MODE_BITS.BP];

  for (const model of ['6581', '8580'] as const) {
    for (const wf of waveforms) {
      for (const mode of modes) {
        const chip = new SidChip(model, 'PAL');
        const freq = hzToSidFreq(330, 'PAL');
        chip.writeRegister(0x00, freq & 0xff);
        chip.writeRegister(0x01, (freq >> 8) & 0xff);
        chip.writeRegister(0x02, 0x00);
        chip.writeRegister(0x03, 0x08);
        chip.writeRegister(0x05, 0x00);
        chip.writeRegister(0x06, 0xf0);
        chip.writeRegister(0x15, 0x04);
        chip.writeRegister(0x16, 0x80);
        chip.writeRegister(0x17, (12 << 4) | FILT_BITS.FILT1);
        chip.writeRegister(0x18, mode | 0x0f);
        chip.writeRegister(0x04, wf | CTRL_BITS.GATE);

        let energy = 0;
        for (let i = 0; i < 512; i++) {
          const s = chip.clockSample(44100);
          assert.ok(Number.isFinite(s) && s >= -1 && s <= 1);
          energy += Math.abs(s);
        }
        assert.ok(energy > 0.1, `Expected energy for model=${model} wf=${wf} mode=${mode}`);
      }
    }
  }
});

test('DualSidEngine stereo separation & register diffing work accurately', () => {
  const state = createDefaultDualSidState();
  state.chips[0].pan = -1.0; // hard left
  state.chips[1].pan = 1.0;  // hard right
  const engine = new DualSidEngine(state);

  // Gate SID 1 Voice 1 only; leave SID 2 muted
  engine.writeRegister(0, 0x04, CTRL_BITS.SAW | CTRL_BITS.GATE);
  engine.writeRegister(0, 0x05, 0x00);
  engine.writeRegister(0, 0x06, 0xf0);
  engine.writeRegister(1, 0x18, 0x00); // SID 2 vol = 0

  const left = new Float32Array(512);
  const right = new Float32Array(512);
  engine.renderStereoBlock(left, right, 44100);

  const energyL = left.reduce((acc, v) => acc + Math.abs(v), 0);
  const energyR = right.reduce((acc, v) => acc + Math.abs(v), 0);
  assert.ok(energyL > 1, `Expected strong left channel from SID 1, got ${energyL}`);
  assert.ok(energyR < 0.001, `Expected near-silent right channel when SID 1 hard-left & SID 2 vol=0, got ${energyR}`);

  const before = cloneDualSidState(state);
  const after = cloneDualSidState(state);
  after.chips[0].registers[0x16] = 0xc0;
  after.chips[1].registers[0x18] = 0x2f;
  const diffs = diffDualSidRegisters(before, after);
  assert.equal(diffs.length, 2);
  assert.equal(diffs[0].address, '$D416');
  assert.equal(diffs[1].address, '$D438');
});

test('Factory kits all have 8 pads and 16-step sequences', () => {
  assert.ok(FACTORY_KITS.length >= 3);
  for (const kit of FACTORY_KITS) {
    assert.equal(kit.pads.length, 8);
    assert.equal(kit.sidState.chips[0].registers.length, 29);
    assert.equal(kit.sidState.chips[1].registers.length, 29);
    for (const pad of kit.pads) {
      assert.equal(pad.sequence.length, 16);
    }
  }
});
