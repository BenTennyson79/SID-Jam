import React, { useState } from 'react';
import { Play, RotateCcw } from 'lucide-react';
import {
  CTRL_BITS,
  DualSidState,
  FILT_BITS,
  MODE_BITS,
  SID_ATTACK_MS,
  SID_DECAY_RELEASE_MS,
  SidChipIndex,
  SidChipModel,
  SidChipState,
  SidClockMode,
} from '../sid/types';
import {
  formatHex16,
  formatHexByte,
  noteToSidFreq,
  sidCutoffToHz,
  sidFreqToHz,
} from '../sid/resid';

interface RegisterRackProps {
  sidState: DualSidState;
  onWriteRegister: (chip: SidChipIndex, offset: number, value: number) => void;
  onSetChipModel: (chip: SidChipIndex, model: SidChipModel) => void;
  onSetChipPan: (chip: SidChipIndex, pan: number) => void;
  onResetChip: (chip: SidChipIndex) => void;
  onAuditionVoice: (chip: SidChipIndex, voice: 0 | 1 | 2) => void;
}

function formatMs(ms: number): string {
  return ms >= 1000 ? `${(ms / 1000).toFixed(1)}s` : `${ms}ms`;
}

const AdsrCurve: React.FC<{ a: number; d: number; s: number; r: number; color: string }> = ({
  a,
  d,
  s,
  r,
  color,
}) => {
  const xA = 4 + (a / 15) * 28;
  const xD = xA + 4 + (d / 15) * 28;
  const yS = 34 - (s / 15) * 28;
  const xS = xD + 16;
  const xR = Math.min(118, xS + 4 + (r / 15) * 28);
  const path = `M 2 34 L ${xA} 6 L ${xD} ${yS} L ${xS} ${yS} L ${xR} 34`;

  return (
    <svg viewBox="0 0 120 38" className="w-24 h-8 bg-[#f7f7f4] border border-[#1c1f22]/15 shrink-0" aria-hidden="true">
      <path d={path} fill="none" stroke={color} strokeWidth="2" strokeLinejoin="round" />
    </svg>
  );
};

const CTRL_FLAGS = [
  { label: 'NOISE', bit: CTRL_BITS.NOISE },
  { label: 'PULSE', bit: CTRL_BITS.PULSE },
  { label: 'SAW', bit: CTRL_BITS.SAW },
  { label: 'TRI', bit: CTRL_BITS.TRI },
  { label: 'TEST', bit: CTRL_BITS.TEST },
  { label: 'RING', bit: CTRL_BITS.RING },
  { label: 'SYNC', bit: CTRL_BITS.SYNC },
  { label: 'GATE', bit: CTRL_BITS.GATE },
];

const QUICK_NOTES = ['C2', 'C3', 'G3', 'C4', 'A4'];

const ChipRack: React.FC<{
  chipState: SidChipState;
  clock: SidClockMode;
  onWriteRegister: (chip: SidChipIndex, offset: number, value: number) => void;
  onSetChipModel: (chip: SidChipIndex, model: SidChipModel) => void;
  onSetChipPan: (chip: SidChipIndex, pan: number) => void;
  onResetChip: (chip: SidChipIndex) => void;
  onAuditionVoice: (chip: SidChipIndex, voice: 0 | 1 | 2) => void;
}> = ({
  chipState,
  clock,
  onWriteRegister,
  onSetChipModel,
  onSetChipPan,
  onResetChip,
  onAuditionVoice,
}) => {
  const chip = chipState.id;
  const regs = chipState.registers;
  const baseHex = chip === 0 ? 'D400' : 'D420';
  const accent = chip === 0 ? '#0891b2' : '#d97706';
  const accentText = chip === 0 ? 'text-[#0891b2]' : 'text-[#b45309]';
  const accentBg = chip === 0 ? 'bg-[#0891b2] border-[#0891b2]' : 'bg-[#d97706] border-[#d97706]';

  // Filter registers $15..$18
  const fc11 = ((regs[0x16] & 0xff) << 3) | (regs[0x15] & 0x07);
  const res4 = (regs[0x17] >> 4) & 0x0f;
  const filtMask = regs[0x17] & 0x0f;
  const modeMask = regs[0x18] & 0xf0;
  const vol4 = regs[0x18] & 0x0f;
  const cutoffHz = Math.round(sidCutoffToHz(fc11, chipState.model));

  const setFc = (val: number) => {
    const clamped = Math.max(0, Math.min(2047, val));
    onWriteRegister(chip, 0x15, clamped & 0x07);
    onWriteRegister(chip, 0x16, (clamped >> 3) & 0xff);
  };

  const setRes = (r: number) => {
    onWriteRegister(chip, 0x17, ((r & 0x0f) << 4) | filtMask);
  };

  const toggleFiltBit = (bit: number) => {
    onWriteRegister(chip, 0x17, (res4 << 4) | (filtMask ^ bit));
  };

  const toggleModeBit = (bit: number) => {
    onWriteRegister(chip, 0x18, (modeMask ^ bit) | vol4);
  };

  const setVol = (v: number) => {
    onWriteRegister(chip, 0x18, modeMask | (v & 0x0f));
  };

  return (
    <div className="bg-white border border-[#1c1f22]/20 flex flex-col">
      {/* Chip Hardware Header */}
      <div className="p-3.5 border-b border-[#1c1f22]/15 bg-[#f7f7f4] flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <h3 className={`text-sm font-mono-ibm font-semibold ${accentText}`}>
            SID {chip + 1} · ${baseHex}–${formatHex16(chipState.baseAddress + 0x1c)}
          </h3>
          <div className="inline-flex border border-[#1c1f22]/20 bg-white">
            {(['6581', '8580'] as SidChipModel[]).map((m) => (
              <button
                key={m}
                type="button"
                aria-pressed={chipState.model === m}
                onClick={() => onSetChipModel(chip, m)}
                className={`px-2.5 py-1 text-xs font-mono-ibm cursor-pointer ${
                  chipState.model === m
                    ? 'bg-[#121619] text-white font-semibold'
                    : 'text-slate-600 hover:text-[#121619]'
                }`}
              >
                MOS {m}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-3">
          <label className="flex items-center gap-2 text-xs font-mono-ibm text-slate-600 tabular-nums">
            <span>Pan</span>
            <input
              type="range"
              aria-label={`SID ${chip + 1} stereo pan`}
              min={-100}
              max={100}
              value={Math.round(chipState.pan * 100)}
              onChange={(e) => onSetChipPan(chip, Number(e.target.value) / 100)}
              className="w-20 accent-[#121619] cursor-pointer"
            />
            <span className="w-9 text-right">
              {chipState.pan < -0.05
                ? `L${Math.round(Math.abs(chipState.pan) * 100)}`
                : chipState.pan > 0.05
                ? `R${Math.round(chipState.pan * 100)}`
                : 'CTR'}
            </span>
          </label>
          <button
            type="button"
            onClick={() => onResetChip(chip)}
            aria-label={`Reset SID ${chip + 1} registers`}
            className="px-2.5 py-1 text-xs font-mono-ibm bg-white hover:bg-[#eeeee7] border border-[#1c1f22]/20 text-slate-700 flex items-center gap-1 cursor-pointer"
          >
            <RotateCcw size={12} />
            Reset
          </button>
        </div>
      </div>

      {/* 3 Voices ($00–$14) */}
      <div className="divide-y divide-[#1c1f22]/15">
        {([0, 1, 2] as const).map((voiceIdx) => {
          const base = voiceIdx * 7;
          const freq16 = (regs[base + 1] << 8) | regs[base + 0];
          const pw12 = ((regs[base + 3] & 0x0f) << 8) | regs[base + 2];
          const ctrl = regs[base + 4];
          const ad = regs[base + 5];
          const sr = regs[base + 6];
          const atk = (ad >> 4) & 0x0f;
          const dec = ad & 0x0f;
          const sus = (sr >> 4) & 0x0f;
          const rel = sr & 0x0f;
          const hz = sidFreqToHz(freq16, clock);
          const addrStart = formatHex16(chipState.baseAddress + base);
          const addrEnd = formatHex16(chipState.baseAddress + base + 6);

          const setFreq = (val: number) => {
            const c = Math.max(0, Math.min(0xffff, val));
            onWriteRegister(chip, base + 0, c & 0xff);
            onWriteRegister(chip, base + 1, (c >> 8) & 0xff);
          };

          const setPw = (val: number) => {
            const c = Math.max(0, Math.min(0x0fff, val));
            onWriteRegister(chip, base + 2, c & 0xff);
            onWriteRegister(chip, base + 3, (c >> 8) & 0x0f);
          };

          return (
            <div key={voiceIdx} className="p-3.5 flex flex-col gap-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <span className="text-xs font-semibold text-[#121619]">
                    Voice {voiceIdx + 1}
                  </span>
                  <span className="text-[11px] font-mono-ibm text-slate-500 tabular-nums">
                    ${addrStart}–${addrEnd}
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  {QUICK_NOTES.map((n) => (
                    <button
                      key={n}
                      type="button"
                      onClick={() => setFreq(noteToSidFreq(n, clock))}
                      className="px-1.5 py-0.5 text-[10px] font-mono-ibm bg-[#f7f7f4] hover:bg-[#e5e5dd] border border-[#1c1f22]/15 text-slate-700 cursor-pointer"
                    >
                      {n}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => onAuditionVoice(chip, voiceIdx)}
                    aria-label={`Audition SID ${chip + 1} Voice ${voiceIdx + 1}`}
                    className="ml-1 px-2.5 py-0.5 text-[11px] font-mono-ibm bg-[#121619] hover:bg-[#2a3137] text-white flex items-center gap-1 cursor-pointer"
                  >
                    <Play size={10} fill="currentColor" />
                    Test
                  </button>
                </div>
              </div>

              {/* Frequency ($00/$01) & Pulse Width ($02/$03) */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="flex flex-col gap-1">
                  <div className="flex items-center justify-between text-[11px] font-mono-ibm tabular-nums">
                    <span className="text-slate-600">FREQ (${formatHexByte(base)}/${formatHexByte(base + 1)})</span>
                    <span className="text-[#121619] font-medium">
                      ${formatHex16(freq16)} · {hz.toFixed(1)} Hz
                    </span>
                  </div>
                  <input
                    type="range"
                    aria-label={`SID ${chip + 1} Voice ${voiceIdx + 1} frequency`}
                    min={0}
                    max={65535}
                    value={freq16}
                    onChange={(e) => setFreq(Number(e.target.value))}
                    className="w-full accent-[#121619] cursor-pointer"
                  />
                </div>

                <div className="flex flex-col gap-1">
                  <div className="flex items-center justify-between text-[11px] font-mono-ibm tabular-nums">
                    <span className="text-slate-600">PW (${formatHexByte(base + 2)}/${formatHexByte(base + 3)})</span>
                    <span className="text-[#121619] font-medium">
                      ${pw12.toString(16).toUpperCase().padStart(3, '0')} · {Math.round((pw12 / 4095) * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    aria-label={`SID ${chip + 1} Voice ${voiceIdx + 1} pulse width`}
                    min={0}
                    max={4095}
                    value={pw12}
                    onChange={(e) => setPw(Number(e.target.value))}
                    className="w-full accent-[#121619] cursor-pointer"
                  />
                </div>
              </div>

              {/* Control Register ($04 / $0B / $12) — All 8 hardware bits */}
              <div className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between text-[11px] font-mono-ibm tabular-nums">
                  <span className="text-slate-600">CTRL (${formatHexByte(base + 4)})</span>
                  <span className="text-[#121619] font-medium">${formatHexByte(ctrl)}</span>
                </div>
                <div className="grid grid-cols-4 sm:grid-cols-8 gap-1">
                  {CTRL_FLAGS.map((flag) => {
                    const isSet = (ctrl & flag.bit) !== 0;
                    return (
                      <button
                        key={flag.label}
                        type="button"
                        aria-pressed={isSet}
                        aria-label={`SID ${chip + 1} Voice ${voiceIdx + 1} ${flag.label}`}
                        onClick={() => onWriteRegister(chip, base + 4, ctrl ^ flag.bit)}
                        className={`py-1 text-[10px] font-mono-ibm font-semibold border transition-colors cursor-pointer ${
                          isSet
                            ? `${accentBg} text-white`
                            : 'bg-[#f7f7f4] text-slate-600 border-[#1c1f22]/20 hover:border-[#1c1f22]/50'
                        }`}
                      >
                        {flag.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* ADSR Envelope Registers ($05/$06, $0C/$0D, $13/$14) */}
              <div className="flex items-center gap-3">
                <AdsrCurve a={atk} d={dec} s={sus} r={rel} color={accent} />
                <div className="flex-1 grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  {[
                    {
                      label: 'ATK',
                      val: atk,
                      unit: formatMs(SID_ATTACK_MS[atk]),
                      onChange: (v: number) => onWriteRegister(chip, base + 5, (v << 4) | dec),
                    },
                    {
                      label: 'DEC',
                      val: dec,
                      unit: formatMs(SID_DECAY_RELEASE_MS[dec]),
                      onChange: (v: number) => onWriteRegister(chip, base + 5, (atk << 4) | v),
                    },
                    {
                      label: 'SUS',
                      val: sus,
                      unit: `${Math.round((sus / 15) * 100)}%`,
                      onChange: (v: number) => onWriteRegister(chip, base + 6, (v << 4) | rel),
                    },
                    {
                      label: 'REL',
                      val: rel,
                      unit: formatMs(SID_DECAY_RELEASE_MS[rel]),
                      onChange: (v: number) => onWriteRegister(chip, base + 6, (sus << 4) | v),
                    },
                  ].map((env) => (
                    <div key={env.label} className="flex flex-col gap-0.5">
                      <div className="flex items-center justify-between text-[10px] font-mono-ibm tabular-nums">
                        <span className="text-slate-500">{env.label} {env.val.toString(16).toUpperCase()}</span>
                        <span className="text-slate-700">{env.unit}</span>
                      </div>
                      <input
                        type="range"
                        aria-label={`SID ${chip + 1} Voice ${voiceIdx + 1} ${env.label}`}
                        min={0}
                        max={15}
                        value={env.val}
                        onChange={(e) => env.onChange(Number(e.target.value))}
                        className="w-full accent-[#121619] cursor-pointer"
                      />
                    </div>
                  ))}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Filter & Master Volume Registers ($15–$18) */}
      <div className="p-3.5 border-t border-[#1c1f22]/20 bg-[#fafaf7] flex flex-col gap-3">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold text-[#121619]">
            Multimode Filter &amp; Master Volume
          </span>
          <span className="text-[11px] font-mono-ibm text-slate-500 tabular-nums">
            ${formatHex16(chipState.baseAddress + 0x15)}–${formatHex16(chipState.baseAddress + 0x18)}
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="flex flex-col gap-1">
            <div className="flex items-center justify-between text-[11px] font-mono-ibm tabular-nums">
              <span className="text-slate-600">CUTOFF ($15/$16)</span>
              <span className="text-[#121619] font-medium">{fc11} · {cutoffHz} Hz</span>
            </div>
            <input
              type="range"
              aria-label={`SID ${chip + 1} filter cutoff`}
              min={0}
              max={2047}
              value={fc11}
              onChange={(e) => setFc(Number(e.target.value))}
              className="w-full accent-[#121619] cursor-pointer"
            />
          </div>

          <div className="flex flex-col gap-1">
            <div className="flex items-center justify-between text-[11px] font-mono-ibm tabular-nums">
              <span className="text-slate-600">RESONANCE ($17 hi)</span>
              <span className="text-[#121619] font-medium">{res4} / 15</span>
            </div>
            <input
              type="range"
              aria-label={`SID ${chip + 1} filter resonance`}
              min={0}
              max={15}
              value={res4}
              onChange={(e) => setRes(Number(e.target.value))}
              className="w-full accent-[#121619] cursor-pointer"
            />
          </div>

          <div className="flex flex-col gap-1">
            <div className="flex items-center justify-between text-[11px] font-mono-ibm tabular-nums">
              <span className="text-slate-600">VOLUME ($18 lo)</span>
              <span className="text-[#121619] font-medium">{vol4} / 15</span>
            </div>
            <input
              type="range"
              aria-label={`SID ${chip + 1} master volume`}
              min={0}
              max={15}
              value={vol4}
              onChange={(e) => setVol(Number(e.target.value))}
              className="w-full accent-[#121619] cursor-pointer"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="flex flex-col gap-1">
            <span className="text-[10px] font-mono-ibm text-slate-500">
              FILTER ROUTING ($17 lo = ${formatHexByte(regs[0x17])})
            </span>
            <div className="grid grid-cols-4 gap-1">
              {[
                { label: 'FILT1', bit: FILT_BITS.FILT1 },
                { label: 'FILT2', bit: FILT_BITS.FILT2 },
                { label: 'FILT3', bit: FILT_BITS.FILT3 },
                { label: 'EXT', bit: FILT_BITS.FILTEX },
              ].map((r) => {
                const on = (filtMask & r.bit) !== 0;
                return (
                  <button
                    key={r.label}
                    type="button"
                    aria-pressed={on}
                    aria-label={`SID ${chip + 1} ${r.label}`}
                    onClick={() => toggleFiltBit(r.bit)}
                    className={`py-1 text-[10px] font-mono-ibm font-semibold border cursor-pointer ${
                      on ? `${accentBg} text-white` : 'bg-white text-slate-600 border-[#1c1f22]/20'
                    }`}
                  >
                    {r.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex flex-col gap-1">
            <span className="text-[10px] font-mono-ibm text-slate-500">
              FILTER MODE ($18 hi = ${formatHexByte(regs[0x18])})
            </span>
            <div className="grid grid-cols-4 gap-1">
              {[
                { label: 'LP', bit: MODE_BITS.LP },
                { label: 'BP', bit: MODE_BITS.BP },
                { label: 'HP', bit: MODE_BITS.HP },
                { label: '3OFF', bit: MODE_BITS.VOICE3_OFF },
              ].map((m) => {
                const on = (modeMask & m.bit) !== 0;
                return (
                  <button
                    key={m.label}
                    type="button"
                    aria-pressed={on}
                    aria-label={`SID ${chip + 1} ${m.label}`}
                    onClick={() => toggleModeBit(m.bit)}
                    className={`py-1 text-[10px] font-mono-ibm font-semibold border cursor-pointer ${
                      on ? `${accentBg} text-white` : 'bg-white text-slate-600 border-[#1c1f22]/20'
                    }`}
                  >
                    {m.label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      {/* Read-Only Registers ($19–$1C) */}
      <div className="p-3.5 border-t border-[#1c1f22]/15 bg-[#f3f3ee] grid grid-cols-2 sm:grid-cols-4 gap-3">
        {[
          { reg: 0x19, name: 'POTX', val: regs[0x19] },
          { reg: 0x1a, name: 'POTY', val: regs[0x1a] },
          { reg: 0x1b, name: 'OSC3', val: regs[0x1b] },
          { reg: 0x1c, name: 'ENV3', val: regs[0x1c] },
        ].map((ro) => (
          <div key={ro.name} className="flex flex-col gap-1">
            <div className="flex items-center justify-between text-[10px] font-mono-ibm tabular-nums">
              <span className="text-slate-600">
                ${formatHexByte(ro.reg)} {ro.name}
              </span>
              <span className="font-semibold text-[#121619]">${formatHexByte(ro.val)}</span>
            </div>
            <div className="w-full h-1.5 bg-[#dcdcd2] overflow-hidden">
              <div
                className="h-full"
                style={{
                  width: `${Math.round(((ro.val & 0xff) / 255) * 100)}%`,
                  backgroundColor: accent,
                }}
              />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};

export const RegisterRack: React.FC<RegisterRackProps> = ({
  sidState,
  onWriteRegister,
  onSetChipModel,
  onSetChipPan,
  onResetChip,
  onAuditionVoice,
}) => {
  const [view, setView] = useState<'dual' | 'sid1' | 'sid2'>('dual');

  return (
    <section aria-label="Dual SID Full Register Workstation" className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-[#121619]">
            Complete Dual-SID Hardware Register Matrix
          </h2>
          <p className="text-xs text-slate-500">
            All 29 registers per chip ($00–$18 writable, $19–$1C live read-only) directly wired to the reSID DSP core.
          </p>
        </div>

        <div
          role="tablist"
          aria-label="SID chip view"
          className="inline-flex bg-[#eeeee7] p-0.5 border border-[#1c1f22]/15"
        >
          {[
            { id: 'dual', label: 'Dual Split (SID 1 + 2)' },
            { id: 'sid1', label: 'SID 1 ($D400)' },
            { id: 'sid2', label: 'SID 2 ($D420)' },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={view === tab.id}
              onClick={() => setView(tab.id as 'dual' | 'sid1' | 'sid2')}
              className={`px-3 py-1 text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer ${
                view === tab.id
                  ? 'bg-[#121619] text-white'
                  : 'text-[#121619]/70 hover:text-[#121619]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      <div className={`grid gap-4 ${view === 'dual' ? 'grid-cols-1 xl:grid-cols-2' : 'grid-cols-1'}`}>
        {(view === 'dual' || view === 'sid1') && (
          <ChipRack
            chipState={sidState.chips[0]}
            clock={sidState.clock}
            onWriteRegister={onWriteRegister}
            onSetChipModel={onSetChipModel}
            onSetChipPan={onSetChipPan}
            onResetChip={onResetChip}
            onAuditionVoice={onAuditionVoice}
          />
        )}
        {(view === 'dual' || view === 'sid2') && (
          <ChipRack
            chipState={sidState.chips[1]}
            clock={sidState.clock}
            onWriteRegister={onWriteRegister}
            onSetChipModel={onSetChipModel}
            onSetChipPan={onSetChipPan}
            onResetChip={onResetChip}
            onAuditionVoice={onAuditionVoice}
          />
        )}
      </div>
    </section>
  );
};
