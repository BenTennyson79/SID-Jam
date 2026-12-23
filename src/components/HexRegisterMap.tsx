import React, { useState } from 'react';
import { Copy, Check, RotateCcw } from 'lucide-react';
import {
  DualSidState,
  SID_REGISTER_MAP,
  SidChipIndex,
} from '../sid/types';
import { formatBinaryByte, formatHex16, formatHexByte } from '../sid/resid';

interface HexRegisterMapProps {
  sidState: DualSidState;
  onWriteRegister: (chip: SidChipIndex, offset: number, value: number) => void;
  onResetChip: (chip: SidChipIndex) => void;
}

const HexByteEditor: React.FC<{
  value: number;
  writable: boolean;
  label: string;
  onCommit: (val: number) => void;
}> = ({ value, writable, label, onCommit }) => {
  const hexVal = formatHexByte(value);
  const [draft, setDraft] = useState<string | null>(null);

  if (!writable) {
    return (
      <span className="font-mono-ibm text-xs tabular-nums text-slate-500 px-1.5 py-0.5 inline-block">
        ${hexVal}
      </span>
    );
  }

  const commitValue = (raw: string) => {
    const cleaned = raw.replace(/[^0-9a-fA-F]/g, '').slice(0, 2);
    if (cleaned.length > 0) {
      const parsed = parseInt(cleaned, 16);
      if (!Number.isNaN(parsed)) {
        onCommit(parsed & 0xff);
      }
    }
    setDraft(null);
  };

  return (
    <input
      type="text"
      aria-label={label}
      value={draft !== null ? draft : hexVal}
      onFocus={() => setDraft(hexVal)}
      onChange={(e) => {
        const next = e.target.value.toUpperCase().replace(/[^0-9A-F]/g, '').slice(0, 2);
        setDraft(next);
        if (next.length === 2) {
          onCommit(parseInt(next, 16) & 0xff);
        }
      }}
      onBlur={(e) => commitValue(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          commitValue((e.target as HTMLInputElement).value);
          (e.target as HTMLInputElement).blur();
        } else if (e.key === 'Escape') {
          setDraft(null);
        }
      }}
      className="w-12 bg-[#f7f7f4] border border-[#1c1f22]/25 px-1.5 py-0.5 text-center font-mono-ibm text-xs font-semibold tabular-nums text-[#121619] focus:outline-none focus:border-[#0891b2]"
    />
  );
};

export const HexRegisterMap: React.FC<HexRegisterMapProps> = ({
  sidState,
  onWriteRegister,
  onResetChip,
}) => {
  const [copied, setCopied] = useState(false);

  const handleCopyDump = async () => {
    const payload = {
      clock: sidState.clock,
      sid1: {
        address: '$D400',
        model: sidState.chips[0].model,
        pan: sidState.chips[0].pan,
        registersHex: sidState.chips[0].registers.map(formatHexByte),
      },
      sid2: {
        address: '$D420',
        model: sidState.chips[1].model,
        pan: sidState.chips[1].pan,
        registersHex: sidState.chips[1].registers.map(formatHexByte),
      },
    };
    try {
      await navigator.clipboard.writeText(JSON.stringify(payload, null, 2));
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };

  return (
    <section aria-label="Raw Dual SID Hex Register Memory Map" className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-[#121619]">
            Direct Hardware Memory Map ($D400–$D41C &amp; $D420–$D43C)
          </h2>
          <p className="text-xs text-slate-500">
            Edit any writable byte in hexadecimal (00–FF) to poke the live reSID registers directly.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleCopyDump}
            className="px-3 py-1.5 text-xs font-mono-ibm bg-white hover:bg-[#eeeee7] border border-[#1c1f22]/20 text-[#121619] flex items-center gap-1.5 cursor-pointer"
          >
            {copied ? <Check size={13} className="text-emerald-600" /> : <Copy size={13} />}
            {copied ? 'Copied Dump' : 'Copy Register JSON'}
          </button>
          <button
            type="button"
            onClick={() => {
              onResetChip(0);
              onResetChip(1);
            }}
            className="px-3 py-1.5 text-xs font-mono-ibm bg-white hover:bg-[#eeeee7] border border-[#1c1f22]/20 text-[#121619] flex items-center gap-1.5 cursor-pointer"
          >
            <RotateCcw size={13} />
            Reset Both Chips
          </button>
        </div>
      </div>

      <div className="bg-white border border-[#1c1f22]/20 overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-[#1c1f22]/20 bg-[#f7f7f4] text-[11px] font-mono-ibm text-slate-600">
              <th className="py-2 px-3">Offset</th>
              <th className="py-2 px-3">Register</th>
              <th className="py-2 px-3 text-[#0891b2]">SID 1 ($D4xx)</th>
              <th className="py-2 px-3 text-[#0891b2]">SID 1 Binary</th>
              <th className="py-2 px-3 text-[#b45309]">SID 2 ($D42x+)</th>
              <th className="py-2 px-3 text-[#b45309]">SID 2 Binary</th>
              <th className="py-2 px-3">Hardware Function</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#1c1f22]/10 text-xs">
            {SID_REGISTER_MAP.map((info) => {
              const v0 = sidState.chips[0].registers[info.offset] ?? 0;
              const v1 = sidState.chips[1].registers[info.offset] ?? 0;
              const addr0 = `$${formatHex16(0xd400 + info.offset)}`;
              const addr1 = `$${formatHex16(0xd420 + info.offset)}`;

              return (
                <tr
                  key={info.offset}
                  className={info.writable ? 'hover:bg-[#fafaf7]' : 'bg-[#f3f3ee]/70'}
                >
                  <td className="py-1.5 px-3 font-mono-ibm tabular-nums text-slate-500">
                    +${info.hexOffset}
                  </td>
                  <td className="py-1.5 px-3 font-mono-ibm font-semibold text-[#121619]">
                    {info.name}
                  </td>
                  <td className="py-1.5 px-3">
                    <div className="flex items-center gap-2">
                      <span className="font-mono-ibm text-[11px] text-slate-400">{addr0}</span>
                      <HexByteEditor
                        value={v0}
                        writable={info.writable}
                        label={`SID 1 ${addr0} ${info.name}`}
                        onCommit={(val) => onWriteRegister(0, info.offset, val)}
                      />
                    </div>
                  </td>
                  <td className="py-1.5 px-3 font-mono-ibm text-[11px] tabular-nums text-slate-600">
                    {formatBinaryByte(v0)}
                  </td>
                  <td className="py-1.5 px-3">
                    <div className="flex items-center gap-2">
                      <span className="font-mono-ibm text-[11px] text-slate-400">{addr1}</span>
                      <HexByteEditor
                        value={v1}
                        writable={info.writable}
                        label={`SID 2 ${addr1} ${info.name}`}
                        onCommit={(val) => onWriteRegister(1, info.offset, val)}
                      />
                    </div>
                  </td>
                  <td className="py-1.5 px-3 font-mono-ibm text-[11px] tabular-nums text-slate-600">
                    {formatBinaryByte(v1)}
                  </td>
                  <td className="py-1.5 px-3 text-slate-600">
                    {info.description}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
};
