import React, { useEffect, useRef, useState } from 'react';
import {
  CTRL_BITS,
  DualSidState,
  KitConfig,
  MODE_BITS,
  PadConfig,
  SidChipIndex,
  SidChipModel,
} from '../sid/types';
import { formatHexByte, sidCutoffToHz } from '../sid/resid';

interface PadGridProps {
  kit: KitConfig;
  sidState: DualSidState;
  activePads: Set<number>;
  currentStep: number;
  onTogglePad: (id: number) => void;
  onFilterXYChange: (x: number, y: number) => void;
  onDelayChange: (x: number, y: number) => void;
  onWriteRegister: (chip: SidChipIndex, offset: number, value: number) => void;
  onSetChipModel: (chip: SidChipIndex, model: SidChipModel) => void;
  onOpenRegisters: () => void;
}

const PixelMatrix: React.FC<{ active: boolean; padId: number; chip: SidChipIndex; step: number }> = ({
  active,
  padId,
  chip,
  step,
}) => {
  const rows = 4;
  const cols = 16;
  const activeColor = chip === 0 ? 'bg-[#06b6d4]' : 'bg-[#f59e0b]';
  const midColor = chip === 0 ? 'bg-[#0e7490]' : 'bg-[#b45309]';

  const getCellColor = (r: number, c: number) => {
    if (!active) {
      const h = Math.floor(1 + ((Math.sin(padId * 12.98 + Math.floor(c / 2) * 78.23) * 43758.5) % 1 + 1) % 1 * 2.5);
      if (r >= h + 1) return 'bg-[#404850]';
      if (r >= h) return 'bg-[#2e353b]';
      return 'bg-[#1a1f24]';
    }

    if (c === step) {
      return r >= 1 ? activeColor : 'bg-white';
    }
    const wave = Math.floor(Math.abs(Math.sin((c + step + padId) * 0.65)) * 3);
    if (r >= wave + 1) return activeColor;
    if (r >= wave) return midColor;
    return 'bg-[#1a1f24]';
  };

  return (
    <div
      className="w-full grid gap-[1px] bg-[#121619] p-[2px]"
      style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}
      aria-hidden="true"
    >
      {Array.from({ length: rows * cols }).map((_, i) => {
        const r = Math.floor(i / cols);
        const c = i % cols;
        return <div key={i} className={`w-full h-2.5 ${getCellColor(r, c)}`} />;
      })}
    </div>
  );
};

const PerformanceXYPad: React.FC<{
  title: string;
  subtitle: string;
  xLabel: string;
  yLabel: string;
  xValue: number;
  yValue: number;
  accent: string;
  onChange: (x: number, y: number) => void;
}> = ({ title, subtitle, xLabel, yLabel, xValue, yValue, accent, onChange }) => {
  const padRef = useRef<HTMLDivElement>(null);
  const [dragging, setDragging] = useState(false);

  const updatePos = (e: React.PointerEvent) => {
    if (!padRef.current) return;
    const rect = padRef.current.getBoundingClientRect();
    const nx = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const ny = Math.max(0, Math.min(1, 1 - (e.clientY - rect.top) / rect.height));
    onChange(nx, ny);
  };

  return (
    <div className="bg-white border border-[#1c1f22]/15 p-3.5 flex flex-col gap-2.5">
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-xs font-semibold text-[#121619]">{title}</span>
        <span className="text-[11px] font-mono-ibm text-slate-500 tabular-nums">{subtitle}</span>
      </div>
      <div
        ref={padRef}
        role="slider"
        tabIndex={0}
        aria-label={title}
        aria-valuetext={`${xLabel}, ${yLabel}`}
        onPointerDown={(e) => {
          setDragging(true);
          e.currentTarget.setPointerCapture(e.pointerId);
          updatePos(e);
        }}
        onPointerMove={(e) => {
          if (dragging) updatePos(e);
        }}
        onPointerUp={(e) => {
          setDragging(false);
          e.currentTarget.releasePointerCapture(e.pointerId);
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowRight') onChange(Math.min(1, xValue + 0.05), yValue);
          if (e.key === 'ArrowLeft') onChange(Math.max(0, xValue - 0.05), yValue);
          if (e.key === 'ArrowUp') onChange(xValue, Math.min(1, yValue + 0.05));
          if (e.key === 'ArrowDown') onChange(xValue, Math.max(0, yValue - 0.05));
        }}
        className="w-full h-36 bg-[#f7f7f4] border border-[#1c1f22]/30 relative cursor-crosshair touch-none select-none"
      >
        <div className="absolute inset-0 pointer-events-none">
          <div className="absolute w-full h-[1px] bg-[#1c1f22]/15" style={{ bottom: `${yValue * 100}%` }} />
          <div className="absolute h-full w-[1px] bg-[#1c1f22]/15" style={{ left: `${xValue * 100}%` }} />
          <div
            className="absolute w-3.5 h-3.5 -ml-[7px] -mb-[7px] rounded-full border-2 border-white shadow"
            style={{
              left: `${xValue * 100}%`,
              bottom: `${yValue * 100}%`,
              backgroundColor: accent,
            }}
          />
        </div>
      </div>
      <div className="flex items-center justify-between text-[11px] font-mono-ibm tabular-nums text-slate-600">
        <span>{xLabel}</span>
        <span>{yLabel}</span>
      </div>
    </div>
  );
};

function describeWaveform(ctrl: number): string {
  const parts: string[] = [];
  if (ctrl & CTRL_BITS.TRI) parts.push('TRI');
  if (ctrl & CTRL_BITS.SAW) parts.push('SAW');
  if (ctrl & CTRL_BITS.PULSE) parts.push('PLS');
  if (ctrl & CTRL_BITS.NOISE) parts.push('NOI');
  if (ctrl & CTRL_BITS.RING) parts.push('RING');
  if (ctrl & CTRL_BITS.SYNC) parts.push('SYNC');
  return parts.length > 0 ? parts.join('+') : 'OFF';
}

export const PadGrid: React.FC<PadGridProps> = ({
  kit,
  sidState,
  activePads,
  currentStep,
  onTogglePad,
  onFilterXYChange,
  onDelayChange,
  onWriteRegister,
  onSetChipModel,
  onOpenRegisters,
}) => {
  const fc11 = ((sidState.chips[0].registers[0x16] & 0xff) << 3) | (sidState.chips[0].registers[0x15] & 0x07);
  const res4 = (sidState.chips[0].registers[0x17] >> 4) & 0x0f;
  const filterX = fc11 / 2047;
  const filterY = res4 / 15;

  const [delayXY, setDelayXY] = useState<[number, number]>([0, 0]);

  useEffect(() => {
    onDelayChange(delayXY[0], delayXY[1]);
  }, [delayXY, onDelayChange]);

  const toggleFilterMode = (chip: SidChipIndex, bit: number) => {
    const cur = sidState.chips[chip].registers[0x18];
    onWriteRegister(chip, 0x18, cur ^ bit);
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
      {/* Left 8-Pad Dual SID Performance Matrix */}
      <div className="lg:col-span-8 flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono-ibm text-slate-600">
          <div className="flex items-center gap-2">
            <span className="font-semibold text-[#121619]">{kit.name}</span>
            <span aria-hidden="true">·</span>
            <span>{kit.key}</span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">{kit.tempo} BPM</span>
          </div>
          <div className="tabular-nums">
            Step {String(currentStep + 1).padStart(2, '0')}/16 · Active Pads: {activePads.size}/8
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {kit.pads.map((pad: PadConfig) => {
            const isActive = activePads.has(pad.id);
            const accentBg = pad.chip === 0 ? 'bg-[#0891b2]' : 'bg-[#d97706]';
            const chipText = pad.chip === 0 ? 'text-[#0891b2]' : 'text-[#b45309]';
            return (
              <button
                key={pad.id}
                type="button"
                aria-pressed={isActive}
                onClick={() => onTogglePad(pad.id)}
                className={`text-left w-full border transition-colors cursor-pointer select-none flex flex-col overflow-hidden ${
                  isActive
                    ? 'bg-[#ecece4] border-[#121619]'
                    : 'bg-white border-[#1c1f22]/15 hover:border-[#1c1f22]/45'
                }`}
              >
                <div className="flex items-stretch">
                  <div className={`w-1.5 shrink-0 ${isActive ? accentBg : 'bg-[#d8d8cf]'}`} />
                  <div className="flex-1 p-3 flex flex-col gap-2">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="font-rose font-bold text-base leading-tight text-[#121619] tracking-tight">
                          {pad.name}
                        </div>
                        <div className="text-[11px] font-mono-ibm text-slate-500 mt-0.5 flex items-center gap-1.5">
                          <span className={`font-semibold ${chipText}`}>
                            SID {pad.chip + 1} V{pad.voice + 1}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="capitalize">{pad.type}</span>
                          <span aria-hidden="true">·</span>
                          <span>{describeWaveform(pad.patch.ctrl)}</span>
                        </div>
                      </div>
                      <span className="text-[11px] font-mono-ibm tabular-nums text-slate-500">
                        {isActive ? 'ON' : 'OFF'}
                      </span>
                    </div>

                    <PixelMatrix
                      active={isActive}
                      padId={pad.id}
                      chip={pad.chip}
                      step={currentStep}
                    />
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Right Hardware Performance & Dual Filter Strip */}
      <aside className="lg:col-span-4 flex flex-col gap-3">
        <PerformanceXYPad
          title="Dual SID Filter & POTX/Y"
          subtitle={`$${formatHexByte(sidState.chips[0].registers[0x19])}/$${formatHexByte(sidState.chips[0].registers[0x1a])}`}
          xLabel={`FC ${Math.round(sidCutoffToHz(fc11, sidState.chips[0].model))} Hz`}
          yLabel={`RES ${res4}/15`}
          xValue={filterX}
          yValue={filterY}
          accent="#0891b2"
          onChange={onFilterXYChange}
        />

        <PerformanceXYPad
          title="Stereo Tape Delay"
          subtitle={delayXY[0] > 0.04 || delayXY[1] > 0.04 ? 'WET' : 'BYPASS'}
          xLabel={`Time ${Math.round(delayXY[0] * 750)} ms`}
          yLabel={`Fdbk ${Math.round(delayXY[1] * 72)}%`}
          xValue={delayXY[0]}
          yValue={delayXY[1]}
          accent="#d97706"
          onChange={(x, y) => setDelayXY([x, y])}
        />

        {/* Quick Dual Chip Hardware Strip */}
        <div className="bg-white border border-[#1c1f22]/15 p-3.5 flex flex-col gap-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-[#121619]">Dual Chip Quick Filter</span>
            <button
              type="button"
              onClick={onOpenRegisters}
              className="text-xs font-mono-ibm text-[#0891b2] hover:underline cursor-pointer"
            >
              All 58 Registers →
            </button>
          </div>

          {([0, 1] as SidChipIndex[]).map((chip) => {
            const c = sidState.chips[chip];
            const modeByte = c.registers[0x18];
            const vol = modeByte & 0x0f;
            return (
              <div
                key={chip}
                className="pt-2.5 border-t border-[#1c1f22]/10 flex flex-col gap-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <span
                    className={`text-xs font-mono-ibm font-semibold ${
                      chip === 0 ? 'text-[#0891b2]' : 'text-[#b45309]'
                    }`}
                  >
                    SID {chip + 1} (${chip === 0 ? 'D400' : 'D420'})
                  </span>
                  <div className="flex items-center gap-1">
                    {(['6581', '8580'] as SidChipModel[]).map((m) => (
                      <button
                        key={m}
                        type="button"
                        aria-pressed={c.model === m}
                        onClick={() => onSetChipModel(chip, m)}
                        className={`px-2 py-0.5 text-[11px] font-mono-ibm border cursor-pointer ${
                          c.model === m
                            ? 'bg-[#121619] text-white border-[#121619]'
                            : 'bg-[#f7f7f4] text-slate-600 border-[#1c1f22]/20'
                        }`}
                      >
                        {m}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1">
                    {[
                      { label: 'LP', bit: MODE_BITS.LP },
                      { label: 'BP', bit: MODE_BITS.BP },
                      { label: 'HP', bit: MODE_BITS.HP },
                    ].map((item) => {
                      const on = (modeByte & item.bit) !== 0;
                      return (
                        <button
                          key={item.label}
                          type="button"
                          aria-pressed={on}
                          onClick={() => toggleFilterMode(chip, item.bit)}
                          className={`px-2 py-0.5 text-[11px] font-mono-ibm border cursor-pointer ${
                            on
                              ? chip === 0
                                ? 'bg-[#0891b2] text-white border-[#0891b2]'
                                : 'bg-[#d97706] text-white border-[#d97706]'
                              : 'bg-[#f7f7f4] text-slate-600 border-[#1c1f22]/20'
                          }`}
                        >
                          {item.label}
                        </button>
                      );
                    })}
                  </div>
                  <span className="text-[11px] font-mono-ibm tabular-nums text-slate-500">
                    VOL {vol}/15
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      </aside>
    </div>
  );
};
