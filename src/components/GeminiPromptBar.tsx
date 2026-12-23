import React, { useState } from 'react';
import { Loader2, Send, Sliders, Music, X } from 'lucide-react';
import { RegisterChange } from '../sid/types';
import { formatHexByte } from '../sid/resid';

interface GeminiPromptBarProps {
  loading: boolean;
  error: string | null;
  lastSummary: string | null;
  lastChanges: RegisterChange[];
  onClearError: () => void;
  onClearSummary: () => void;
  onSubmit: (params: {
    prompt: string;
    mode: 'patch' | 'kit';
    musicKey: string;
  }) => Promise<void>;
}

const QUICK_PROMPTS: Array<{ label: string; mode: 'patch' | 'kit'; prompt: string }> = [
  {
    label: '6581 Resonant Acid Bass',
    mode: 'patch',
    prompt: 'Set SID 1 to a dirty 6581 resonant lowpass sawtooth bass with high resonance (12) and SID 2 to a crisp detuned 8580 narrow pulse lead.',
  },
  {
    label: 'Ring-Mod Sci-Fi Lead',
    mode: 'patch',
    prompt: 'Enable triangle ring modulation on SID 1 Voice 2 and hard sync on SID 2 Voice 1 with bandpass filtering for metallic sci-fi bells.',
  },
  {
    label: 'Boss Battle Kit (C Minor)',
    mode: 'kit',
    prompt: 'High-energy Commodore 64 final boss battle theme with driving 16th pulse bass, fast arpeggios, noise snare, and resonant 6581 lead.',
  },
  {
    label: 'Chill Space Synth Kit',
    mode: 'kit',
    prompt: 'Atmospheric dual-SID space exploration beat with warm stereo detuned pads, subtle triangle sub-bass, and crisp bandpass arps.',
  },
];

const MUSICAL_KEYS = [
  'Random', 'C Minor', 'C Major', 'D Minor', 'D Major', 'E Minor',
  'F Minor', 'F# Minor', 'G Minor', 'A Minor', 'A Major', 'B Minor',
];

export const GeminiPromptBar: React.FC<GeminiPromptBarProps> = ({
  loading,
  error,
  lastSummary,
  lastChanges,
  onClearError,
  onClearSummary,
  onSubmit,
}) => {
  const [prompt, setPrompt] = useState('');
  const [mode, setMode] = useState<'patch' | 'kit'>('patch');
  const [musicKey, setMusicKey] = useState('Random');
  const [validationError, setValidationError] = useState<string | null>(null);

  const handleFormSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = prompt.trim();
    if (!trimmed) {
      setValidationError('Enter a sound design or register prompt before sending to Gemini.');
      return;
    }
    setValidationError(null);
    await onSubmit({ prompt: trimmed, mode, musicKey });
  };

  const handleQuickPrompt = async (q: { mode: 'patch' | 'kit'; prompt: string }) => {
    setMode(q.mode);
    setPrompt(q.prompt);
    setValidationError(null);
    await onSubmit({ prompt: q.prompt, mode: q.mode, musicKey });
  };

  return (
    <section
      aria-label="Gemini Dual-SID Register Prompt"
      className="bg-white border border-[#1c1f22]/15 p-4 flex flex-col gap-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <h2 className="text-sm font-semibold text-[#121619]">
            Gemini SID Register Architect
          </h2>
          <span className="text-xs font-mono-ibm text-slate-500">
            Exposes all 50 writable registers ($D400–$D418 &amp; $D420–$D438)
          </span>
        </div>

        <div className="flex items-center gap-2">
          <div
            role="tablist"
            aria-label="Gemini prompt target"
            className="inline-flex items-center bg-[#eeeee7] p-0.5 border border-[#1c1f22]/15"
          >
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'patch'}
              onClick={() => setMode('patch')}
              className={`px-3 py-1 text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                mode === 'patch'
                  ? 'bg-[#121619] text-white'
                  : 'text-[#121619]/70 hover:text-[#121619]'
              }`}
            >
              <Sliders size={13} />
              Patch Registers
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'kit'}
              onClick={() => setMode('kit')}
              className={`px-3 py-1 text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                mode === 'kit'
                  ? 'bg-[#121619] text-white'
                  : 'text-[#121619]/70 hover:text-[#121619]'
              }`}
            >
              <Music size={13} />
              Full 8-Pad Kit
            </button>
          </div>

          {mode === 'kit' && (
            <label className="flex items-center gap-1.5 text-xs font-mono-ibm text-slate-600">
              <span>Key</span>
              <select
                aria-label="Musical key for generated kit"
                value={musicKey}
                onChange={(e) => setMusicKey(e.target.value)}
                disabled={loading}
                className="bg-[#f7f7f4] border border-[#1c1f22]/20 px-2 py-1 text-xs text-[#121619] font-mono-ibm cursor-pointer"
              >
                {MUSICAL_KEYS.map((k) => (
                  <option key={k} value={k}>
                    {k}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
      </div>

      <form onSubmit={handleFormSubmit} className="flex flex-col sm:flex-row gap-2">
        <label htmlFor="gemini-sid-prompt" className="sr-only">
          Describe Dual SID register settings or musical kit
        </label>
        <input
          id="gemini-sid-prompt"
          type="text"
          value={prompt}
          onChange={(e) => {
            setPrompt(e.target.value);
            if (validationError) setValidationError(null);
          }}
          disabled={loading}
          placeholder={
            mode === 'patch'
              ? 'e.g. "Open SID 1 filter cutoff to 1400, set 8580 on SID 2 with narrow pulse width and ring mod on voice 2"'
              : 'e.g. "Fast Commodore 64 cyberpunk boss beat with 6581 acid bass and detuned 8580 lead"'
          }
          className="flex-1 bg-[#f7f7f4] border border-[#1c1f22]/25 px-3.5 py-2.5 text-sm text-[#121619] placeholder:text-slate-400 focus:outline-none focus:border-[#0891b2]"
        />
        <button
          type="submit"
          disabled={loading}
          className="px-5 py-2.5 bg-[#121619] hover:bg-[#23292e] text-white text-sm font-semibold flex items-center justify-center gap-2 whitespace-nowrap shrink-0 transition-colors disabled:opacity-50 cursor-pointer"
        >
          {loading ? (
            <>
              <Loader2 size={15} className="animate-spin" />
              Programming SIDs...
            </>
          ) : (
            <>
              <Send size={14} />
              {mode === 'patch' ? 'Apply to Dual SID' : 'Generate Kit'}
            </>
          )}
        </button>
      </form>

      <div className="flex flex-wrap items-center gap-2">
        <span className="text-[11px] font-mono-ibm text-slate-500">Quick prompts:</span>
        {QUICK_PROMPTS.map((q) => (
          <button
            key={q.label}
            type="button"
            disabled={loading}
            onClick={() => handleQuickPrompt(q)}
            className="text-xs px-2.5 py-1 bg-[#f3f3ee] hover:bg-[#e5e5dd] border border-[#1c1f22]/15 text-[#121619] transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
          >
            {q.label}
          </button>
        ))}
      </div>

      {validationError && (
        <div
          role="alert"
          className="text-xs font-medium text-amber-900 bg-amber-50 border border-amber-300 px-3 py-2 flex items-center justify-between gap-2"
        >
          <span>{validationError}</span>
          <button
            type="button"
            onClick={() => setValidationError(null)}
            aria-label="Dismiss validation error"
            className="text-amber-800 hover:text-amber-950 cursor-pointer"
          >
            <X size={14} />
          </button>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="text-xs font-medium text-red-900 bg-red-50 border border-red-300 px-3 py-2 flex items-center justify-between gap-2"
        >
          <span>{error}</span>
          <button
            type="button"
            onClick={onClearError}
            aria-label="Dismiss Gemini error"
            className="text-red-800 hover:text-red-950 cursor-pointer"
          >
            <X size={14} />
          </button>
        </div>
      )}

      {lastSummary && (
        <div
          role="status"
          className="bg-[#f3f7f8] border border-[#0891b2]/30 px-3 py-2.5 flex flex-col gap-1.5"
        >
          <div className="flex items-start justify-between gap-3">
            <p className="text-xs text-[#121619] leading-relaxed">
              <strong className="font-semibold text-[#0891b2]">Gemini Applied: </strong>
              {lastSummary}
            </p>
            <button
              type="button"
              onClick={onClearSummary}
              aria-label="Dismiss Gemini summary"
              className="text-slate-500 hover:text-slate-900 shrink-0 cursor-pointer"
            >
              <X size={14} />
            </button>
          </div>
          {lastChanges.length > 0 && (
            <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] font-mono-ibm tabular-nums text-slate-600">
              {lastChanges.slice(0, 14).map((ch, idx) => (
                <span key={`${ch.address}-${idx}`}>
                  <span className={ch.chip === 0 ? 'text-[#0891b2] font-semibold' : 'text-[#b45309] font-semibold'}>
                    {ch.address}
                  </span>{' '}
                  {ch.name}: {formatHexByte(ch.from)}→{formatHexByte(ch.to)}
                </span>
              ))}
              {lastChanges.length > 14 && (
                <span className="text-slate-500">+{lastChanges.length - 14} more registers</span>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
};
