import React, { useEffect, useRef } from 'react';
import { audioEngine } from '../audioEngine';
import { DualSidState } from '../sid/types';

interface OscilloscopeProps {
  sidState: DualSidState;
  isPlaying: boolean;
}

export const Oscilloscope: React.FC<OscilloscopeProps> = ({ sidState, isPlaying }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let animId = 0;
    let lastFrame = 0;
    const bufL = new Float32Array(256);
    const bufR = new Float32Array(256);

    const draw = (now: number) => {
      animId = requestAnimationFrame(draw);
      if (now - lastFrame < 33) return; // ~30fps budget
      lastFrame = now;

      const w = canvas.width;
      const h = canvas.height;
      ctx.fillStyle = '#121619';
      ctx.fillRect(0, 0, w, h);

      // Subtle 1px calibration graticule
      ctx.strokeStyle = '#20272d';
      ctx.lineWidth = 1;
      for (let x = 1; x < 8; x++) {
        const gx = Math.round((w / 8) * x) + 0.5;
        ctx.beginPath();
        ctx.moveTo(gx, 0);
        ctx.lineTo(gx, h);
        ctx.stroke();
      }
      for (let y = 1; y < 4; y++) {
        const gy = Math.round((h / 4) * y) + 0.5;
        ctx.beginPath();
        ctx.moveTo(0, gy);
        ctx.lineTo(w, gy);
        ctx.stroke();
      }

      // Center zero axis
      ctx.strokeStyle = '#2e3840';
      ctx.beginPath();
      ctx.moveTo(0, Math.round(h / 2) + 0.5);
      ctx.lineTo(w, Math.round(h / 2) + 0.5);
      ctx.stroke();

      const { left, right } = audioEngine.getAnalysers();
      if (left && right) {
        left.getFloatTimeDomainData(bufL);
        right.getFloatTimeDomainData(bufR);
      } else {
        bufL.fill(0);
        bufR.fill(0);
      }

      const drawTrace = (buf: Float32Array, color: string, yOffset: number) => {
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.75;
        ctx.beginPath();
        const step = w / (buf.length - 1);
        for (let i = 0; i < buf.length; i++) {
          const x = i * step;
          const y = h * 0.5 + yOffset - buf[i] * (h * 0.38);
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
      };

      drawTrace(bufL, '#06b6d4', -2);
      drawTrace(bufR, '#f59e0b', 2);
    };

    animId = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(animId);
  }, []);

  return (
    <div className="bg-[#121619] border border-[#2a3137] p-2.5 flex flex-col gap-2">
      <div className="flex items-center justify-between text-[11px] font-mono-ibm tabular-nums text-slate-300">
        <div className="flex items-center gap-3">
          <span className="text-cyan-400">
            SID 1 · $D400 · {sidState.chips[0].model}
          </span>
          <span className="text-slate-500">/</span>
          <span className="text-amber-400">
            SID 2 · $D420 · {sidState.chips[1].model}
          </span>
        </div>
        <span className="text-slate-400">
          {sidState.clock} · {isPlaying ? 'ACTIVE' : 'READY'}
        </span>
      </div>
      <canvas
        ref={canvasRef}
        width={480}
        height={64}
        data-testid="sid-oscilloscope"
        aria-label="Dual SID stereo waveform oscilloscope"
        className="w-full h-16 block cursor-crosshair"
      />
    </div>
  );
};
