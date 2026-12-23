import React, { useCallback, useEffect, useState } from 'react';
import { Disc, Download, Play, Square, Volume2 } from 'lucide-react';
import { audioEngine, DualSidState, KitConfig } from './audioEngine';
import {
  GeminiSidPromptResponse,
  RegisterChange,
  SidChipIndex,
  SidChipModel,
  SidClockMode,
} from './sid/types';
import { cloneDualSidState, diffDualSidRegisters } from './sid/resid';
import { FACTORY_KITS, cloneKit } from './sid/presets';
import { Oscilloscope } from './components/Oscilloscope';
import { GeminiPromptBar } from './components/GeminiPromptBar';
import { PadGrid } from './components/PadGrid';
import { RegisterRack } from './components/RegisterRack';
import { HexRegisterMap } from './components/HexRegisterMap';

type WorkspaceTab = 'pads' | 'registers' | 'hex';

export default function App() {
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('pads');
  const [selectedPresetIdx, setSelectedPresetIdx] = useState<number>(0);
  const [kit, setKit] = useState<KitConfig>(() => cloneKit(FACTORY_KITS[0]));
  const [sidState, setSidState] = useState<DualSidState>(() =>
    cloneDualSidState(FACTORY_KITS[0].sidState)
  );
  const [activePads, setActivePads] = useState<Set<number>>(new Set());
  const [currentStep, setCurrentStep] = useState<number>(0);
  const [masterVol, setMasterVol] = useState<number>(85);

  // Recording state
  const [isRecording, setIsRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [recordedBlobUrl, setRecordedBlobUrl] = useState<string | null>(null);

  // Gemini prompt state
  const [geminiLoading, setGeminiLoading] = useState(false);
  const [geminiError, setGeminiError] = useState<string | null>(null);
  const [geminiSummary, setGeminiSummary] = useState<string | null>(null);
  const [geminiChanges, setGeminiChanges] = useState<RegisterChange[]>([]);

  useEffect(() => {
    audioEngine.loadKit(kit);
    const unsub = audioEngine.subscribe((nextState, step) => {
      setSidState(nextState);
      setCurrentStep(step);
    });
    return () => {
      unsub();
      audioEngine.stopAllPads();
    };
    // Initial kit bootstrap once on mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!isRecording) {
      setRecordSeconds(0);
      return;
    }
    const timer = setInterval(() => {
      setRecordSeconds((s) => s + 1);
    }, 1000);
    return () => clearInterval(timer);
  }, [isRecording]);

  const ensureAudio = useCallback(async () => {
    await audioEngine.resume();
  }, []);

  const handleSelectPreset = async (index: number) => {
    setSelectedPresetIdx(index);
    const nextKit = cloneKit(FACTORY_KITS[index]);
    setKit(nextKit);
    setActivePads(new Set());
    audioEngine.loadKit(nextKit);
    setSidState(audioEngine.getState());
  };

  const handleTogglePad = async (padId: number) => {
    await ensureAudio();
    if (activePads.has(padId)) {
      audioEngine.stopPad(padId);
      setActivePads((prev) => {
        const next = new Set(prev);
        next.delete(padId);
        return next;
      });
    } else {
      audioEngine.playPad(padId);
      setActivePads((prev) => {
        const next = new Set(prev);
        next.add(padId);
        return next;
      });
    }
  };

  const handlePlayGroove = async () => {
    await ensureAudio();
    if (activePads.size > 0) {
      audioEngine.stopAllPads();
      setActivePads(new Set());
      return;
    }
    const starterIds = kit.pads.slice(0, 4).map((p) => p.id);
    starterIds.forEach((id) => audioEngine.playPad(id));
    setActivePads(new Set(starterIds));
  };

  const handleTempoChange = (bpm: number) => {
    const clamped = Math.max(60, Math.min(200, bpm));
    setKit((prev) => ({ ...prev, tempo: clamped }));
    audioEngine.setTempo(clamped);
  };

  const handleClockChange = async (clock: SidClockMode) => {
    audioEngine.setClockMode(clock);
    setSidState(audioEngine.getState());
  };

  const handleWriteRegister = useCallback(
    async (chip: SidChipIndex, offset: number, value: number) => {
      await audioEngine.resume().catch(() => {});
      audioEngine.writeRegister(chip, offset, value, true);
    },
    []
  );

  const handleSetChipModel = useCallback((chip: SidChipIndex, model: SidChipModel) => {
    audioEngine.setChipModel(chip, model);
  }, []);

  const handleSetChipPan = useCallback((chip: SidChipIndex, pan: number) => {
    audioEngine.setChipPan(chip, pan);
  }, []);

  const handleResetChip = useCallback((chip: SidChipIndex) => {
    audioEngine.resetChip(chip);
  }, []);

  const handleAuditionVoice = useCallback(async (chip: SidChipIndex, voice: 0 | 1 | 2) => {
    await audioEngine.auditionVoice(chip, voice);
  }, []);

  const handleFilterXYChange = useCallback((x: number, y: number) => {
    audioEngine.setDualFilterAndPots(x, y);
  }, []);

  const handleDelayChange = useCallback((x: number, y: number) => {
    audioEngine.setDelay(x, y);
  }, []);

  const handleMasterVolChange = (val: number) => {
    setMasterVol(val);
    audioEngine.setMasterVolume(val / 100);
  };

  const handleToggleRecording = async () => {
    await ensureAudio();
    if (isRecording) {
      setIsRecording(false);
      const blob = await audioEngine.stopRecording();
      if (recordedBlobUrl) URL.revokeObjectURL(recordedBlobUrl);
      setRecordedBlobUrl(URL.createObjectURL(blob));
    } else {
      setRecordedBlobUrl(null);
      setIsRecording(true);
      audioEngine.startRecording();
    }
  };

  const handleGeminiSubmit = async ({
    prompt,
    mode,
    musicKey,
  }: {
    prompt: string;
    mode: 'patch' | 'kit';
    musicKey: string;
  }) => {
    setGeminiLoading(true);
    setGeminiError(null);
    const beforeState = audioEngine.getState();

    try {
      await ensureAudio().catch(() => {});
      const res = await fetch('/api/sid-prompt', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt,
          mode,
          musicKey,
          tempo: kit.tempo,
          currentState: beforeState,
        }),
      });

      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(body?.error || `Gemini request failed (${res.status}).`);
      }

      const data = body as GeminiSidPromptResponse;
      const nextState: DualSidState = {
        clock: data.clock ?? beforeState.clock,
        chips: [
          {
            id: 0,
            baseAddress: 0xd400,
            model: data.sid1?.model ?? beforeState.chips[0].model,
            pan: data.sid1?.pan ?? beforeState.chips[0].pan,
            registers: data.sid1?.registers
              ? [...data.sid1.registers]
              : [...beforeState.chips[0].registers],
          },
          {
            id: 1,
            baseAddress: 0xd420,
            model: data.sid2?.model ?? beforeState.chips[1].model,
            pan: data.sid2?.pan ?? beforeState.chips[1].pan,
            registers: data.sid2?.registers
              ? [...data.sid2.registers]
              : [...beforeState.chips[1].registers],
          },
        ],
      };

      const diffs = diffDualSidRegisters(beforeState, nextState);
      setGeminiChanges(diffs);
      setGeminiSummary(data.summary || 'Applied Dual-SID register update.');

      if (data.mode === 'kit' && data.kit && Array.isArray(data.kit.pads) && data.kit.pads.length === 8) {
        const nextKit: KitConfig = {
          name: data.kit.name,
          key: data.kit.key,
          tempo: data.kit.tempo,
          sidState: nextState,
          pads: data.kit.pads,
        };
        setKit(nextKit);
        setActivePads(new Set());
        audioEngine.loadKit(nextKit);
      } else {
        audioEngine.loadDualSidState(nextState);
      }
      setSidState(audioEngine.getState());
    } catch (err: any) {
      setGeminiError(err?.message || 'Failed to apply Gemini Dual-SID prompt.');
    } finally {
      setGeminiLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#f7f7f4] text-[#121619] flex flex-col font-sans">
      {/* 3-Zone Top Navigation Bar */}
      <header className="bg-white border-b border-[#1c1f22]/15 sticky top-0 z-20">
        <div className="max-w-[1380px] mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-4 sm:gap-8">
          <a
            href="#top"
            onClick={(e) => {
              e.preventDefault();
              setActiveTab('pads');
            }}
            className="text-xl font-black font-display tracking-tight text-[#121619] whitespace-nowrap shrink-0"
          >
            Dual reSID
          </a>

          <nav
            aria-label="Workstation views"
            className="flex items-center gap-4 sm:gap-6 text-sm font-medium overflow-x-auto no-scrollbar"
          >
            {[
              { id: 'pads', label: 'Pads & Jam' },
              { id: 'registers', label: 'Registers' },
              { id: 'hex', label: 'Hex Map' },
            ].map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  aria-current={active ? 'page' : undefined}
                  onClick={() => setActiveTab(item.id as WorkspaceTab)}
                  className={`py-1 whitespace-nowrap shrink-0 border-b-2 transition-colors cursor-pointer ${
                    active
                      ? 'border-[#121619] text-[#121619] font-semibold'
                      : 'border-transparent text-slate-600 hover:text-[#121619]'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleToggleRecording}
              className={`px-3.5 py-1.5 text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                isRecording
                  ? 'bg-red-600 text-white hover:bg-red-700'
                  : 'bg-[#121619] text-white hover:bg-[#2a3137]'
              }`}
            >
              {isRecording ? (
                <>
                  <Square size={12} fill="currentColor" />
                  Stop ({recordSeconds}s)
                </>
              ) : (
                <>
                  <Disc size={13} className="text-red-400" aria-hidden="true" />
                  Record
                </>
              )}
            </button>
            {recordedBlobUrl && !isRecording && (
              <a
                href={recordedBlobUrl}
                download="dual-resid-jam.webm"
                aria-label="Download recorded audio"
                className="p-1.5 border border-[#1c1f22]/25 bg-white hover:bg-[#eeeee7] text-[#121619]"
              >
                <Download size={15} />
              </a>
            )}
          </div>
        </div>
      </header>

      {/* Main Workstation Container */}
      <main id="top" className="max-w-[1380px] w-full mx-auto px-4 sm:px-6 py-5 flex flex-col gap-5 flex-1">
        {/* Hardware Transport & Live Oscilloscope Ribbon */}
        <section
          aria-label="Dual SID Hardware Transport and Oscilloscope"
          className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch"
        >
          <div className="lg:col-span-7 bg-white border border-[#1c1f22]/15 p-3.5 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={handlePlayGroove}
                className={`px-4 py-2 text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer ${
                  activePads.size > 0
                    ? 'bg-[#0891b2] text-white hover:bg-[#0e7490]'
                    : 'bg-[#121619] text-white hover:bg-[#2a3137]'
                }`}
              >
                {activePads.size > 0 ? (
                  <>
                    <Square size={12} fill="currentColor" />
                    Stop All
                  </>
                ) : (
                  <>
                    <Play size={12} fill="currentColor" />
                    Play Groove
                  </>
                )}
              </button>

              <label className="flex items-center gap-1.5 text-xs font-mono-ibm text-slate-600">
                <span>Preset</span>
                <select
                  aria-label="Factory Dual SID preset"
                  value={selectedPresetIdx}
                  onChange={(e) => handleSelectPreset(Number(e.target.value))}
                  className="bg-[#f7f7f4] border border-[#1c1f22]/20 px-2.5 py-1.5 text-xs text-[#121619] font-sans cursor-pointer"
                >
                  {FACTORY_KITS.map((fk, idx) => (
                    <option key={fk.name} value={idx}>
                      {fk.name}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div className="flex flex-wrap items-center gap-3 text-xs font-mono-ibm tabular-nums">
              <label className="flex items-center gap-1.5 text-slate-600">
                <span>BPM</span>
                <input
                  type="number"
                  aria-label="Tempo BPM"
                  min={60}
                  max={200}
                  value={kit.tempo}
                  onChange={(e) => handleTempoChange(Number(e.target.value))}
                  className="w-16 bg-[#f7f7f4] border border-[#1c1f22]/20 px-2 py-1 text-xs text-[#121619] tabular-nums"
                />
              </label>

              <div className="inline-flex border border-[#1c1f22]/20 bg-[#f7f7f4]">
                {(['PAL', 'NTSC'] as SidClockMode[]).map((clk) => (
                  <button
                    key={clk}
                    type="button"
                    aria-pressed={sidState.clock === clk}
                    onClick={() => handleClockChange(clk)}
                    className={`px-2 py-1 text-[11px] font-mono-ibm cursor-pointer ${
                      sidState.clock === clk
                        ? 'bg-[#121619] text-white font-semibold'
                        : 'text-slate-600 hover:text-[#121619]'
                    }`}
                  >
                    {clk}
                  </button>
                ))}
              </div>

              <label className="flex items-center gap-1.5 text-slate-600">
                <Volume2 size={14} aria-hidden="true" />
                <input
                  type="range"
                  aria-label="Master output volume"
                  min={0}
                  max={100}
                  value={masterVol}
                  onChange={(e) => handleMasterVolChange(Number(e.target.value))}
                  className="w-20 accent-[#121619] cursor-pointer"
                />
                <span className="w-8 text-right">{masterVol}%</span>
              </label>
            </div>
          </div>

          <div className="lg:col-span-5">
            <Oscilloscope sidState={sidState} isPlaying={activePads.size > 0} />
          </div>
        </section>

        {/* Gemini Dual-SID Register Prompt Input */}
        <GeminiPromptBar
          loading={geminiLoading}
          error={geminiError}
          lastSummary={geminiSummary}
          lastChanges={geminiChanges}
          onClearError={() => setGeminiError(null)}
          onClearSummary={() => {
            setGeminiSummary(null);
            setGeminiChanges([]);
          }}
          onSubmit={handleGeminiSubmit}
        />

        {/* Active Workspace Panel */}
        {activeTab === 'pads' && (
          <PadGrid
            kit={kit}
            sidState={sidState}
            activePads={activePads}
            currentStep={currentStep}
            onTogglePad={handleTogglePad}
            onFilterXYChange={handleFilterXYChange}
            onDelayChange={handleDelayChange}
            onWriteRegister={handleWriteRegister}
            onSetChipModel={handleSetChipModel}
            onOpenRegisters={() => setActiveTab('registers')}
          />
        )}

        {activeTab === 'registers' && (
          <RegisterRack
            sidState={sidState}
            onWriteRegister={handleWriteRegister}
            onSetChipModel={handleSetChipModel}
            onSetChipPan={handleSetChipPan}
            onResetChip={handleResetChip}
            onAuditionVoice={handleAuditionVoice}
          />
        )}

        {activeTab === 'hex' && (
          <HexRegisterMap
            sidState={sidState}
            onWriteRegister={handleWriteRegister}
            onResetChip={handleResetChip}
          />
        )}
      </main>
    </div>
  );
}
