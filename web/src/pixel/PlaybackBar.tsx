import { Pause, Play, SkipBack, SkipForward } from 'lucide-react';
import { useEffect, useRef, type CSSProperties } from 'react';
import type { Player, PlayerState } from '../audio/player';
import { formatDuration } from '../state/format';
import type { TranscriptSegment } from '../state/types';

interface Props {
  player: Player;
  at: PlayerState;
  totalMs: number;
  segments: TranscriptSegment[];
  overview(totalMs: number, bars: number): number[];
}

/** Listening back. Exists only once there is finished audio to play. */
export function PlaybackBar({ player, at, totalMs, segments, overview }: Props) {
  const ref = useRef<HTMLCanvasElement>(null);
  const done = totalMs ? at.positionMs / totalMs : 0;

  useEffect(() => {
    const canvas = ref.current!;
    const draw = () => {
      const g = canvas.getContext('2d')!, dpr = Math.min(devicePixelRatio, 2), w = canvas.clientWidth, h = canvas.clientHeight;
      canvas.width = w * dpr; canvas.height = h * dpr;
      g.scale(dpr, dpr);
      g.fillStyle = getComputedStyle(canvas).color;
      overview(totalMs, Math.floor(w / 5)).forEach((v, i) => { const size = Math.max(2, Math.round((v * h) / 2) * 2); g.fillRect(i * 5, (h - size) / 2, 3, size); });
    };
    const sizes = new ResizeObserver(draw);
    sizes.observe(canvas);
    return () => sizes.disconnect();
  }, [overview, totalMs]);

  const starts = segments.map((s) => s.startMs);
  const previous = starts.findLast((ms) => ms < at.positionMs - 1500) ?? 0;
  const next = starts.find((ms) => ms > at.positionMs + 50);
  return (
    <section className="px-player" aria-label="Playback">
      <div className="px-track" style={{ '--done': done } as CSSProperties}>
        <canvas ref={ref} aria-hidden="true" />
        {starts.map((ms, i) => <i key={i} style={{ left: `${(ms / totalMs) * 100}%` }} aria-hidden="true" />)}
        <input
          type="range" min={0} max={totalMs} step={100} value={at.positionMs} aria-label="Position in the recording"
          aria-valuetext={`${formatDuration(at.positionMs)} of ${formatDuration(totalMs)}`}
          onChange={(e) => player.seek(Number(e.target.value))}
        />
      </div>
      <div className="px-play-row">
        <button type="button" className="ctl" aria-label="Previous line" title="Previous line" disabled={!starts.length} onClick={() => player.seek(previous)}><SkipBack size={19} aria-hidden="true" /></button>
        <button type="button" className="btn primary" onClick={at.playing ? player.pause : player.play}>
          {at.playing ? <Pause size={19} aria-hidden="true" /> : <Play size={19} aria-hidden="true" />}<span>{at.playing ? <>Pause<small> playback</small></> : <>Play<small> recording</small></>}</span>
        </button>
        <button type="button" className="ctl" aria-label="Next line" title="Next line" disabled={next === undefined} onClick={() => player.seek(next!)}><SkipForward size={19} aria-hidden="true" /></button>
        <span className="px-time"><strong>{formatDuration(at.positionMs)}</strong> / {formatDuration(totalMs)}</span>
      </div>
    </section>
  );
}
