import { useEffect, useRef } from 'react';

interface Props {
  getLevel(): number;
  /** Bars settle to a flat line and drawing stops when false. */
  active: boolean;
  bars?: number;
  className?: string;
}

/** Recent loudness, newest at the right. Inherits its colour from CSS `color`. */
export function AudioWaveform({ getLevel, active, bars = 28, className = '' }: Props) {
  const ref = useRef<HTMLCanvasElement>(null);
  const history = useRef<number[]>([]);

  useEffect(() => {
    const canvas = ref.current!;
    const g = canvas.getContext('2d')!;
    const interval = matchMedia('(prefers-reduced-motion: reduce)').matches ? 260 : 55;
    const values = (history.current = Array.from({ length: bars }, (_, i) => history.current[i] ?? 0));
    let frame = 0;
    let last = 0;

    const draw = () => {
      const dpr = Math.min(devicePixelRatio, 2);
      const w = canvas.clientWidth, h = canvas.clientHeight;
      if (canvas.width !== Math.round(w * dpr)) canvas.width = Math.round(w * dpr);
      if (canvas.height !== Math.round(h * dpr)) canvas.height = Math.round(h * dpr);
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.clearRect(0, 0, w, h);
      g.fillStyle = getComputedStyle(canvas).color;
      const step = w / bars, bar = Math.max(2, step * 0.46);
      values.forEach((v, i) => {
        const size = Math.max(bar, v * h);
        g.globalAlpha = 0.35 + 0.65 * (i / Math.max(1, bars - 1));
        g.beginPath();
        g.roundRect(i * step + (step - bar) / 2, (h - size) / 2, bar, size, bar / 2);
        g.fill();
      });
    };

    const loop = (ms: number) => {
      if (ms - last >= interval) {
        last = ms;
        values.shift();
        values.push(active ? getLevel() : 0);
        draw();
      }
      if (active || values.some((v) => v > 0.01)) frame = requestAnimationFrame(loop);
    };
    draw();
    frame = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(frame);
  }, [active, bars, getLevel]);

  return <canvas ref={ref} className={`waveform ${className}`} aria-hidden="true" />;
}
