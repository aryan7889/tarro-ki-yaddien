import { useEffect, useRef } from 'react';
import { ASSISTANT_ID, type ConversationState } from '../state/types';
import './pixel.css';
import { createPainter, stage, type SceneState } from './drawScene';

interface Props {
  state: Pick<ConversationState, 'participants' | 'activeSpeakerId' | 'status' | 'muted' | 'assistant'>;
  /** Loudness now, 0 to 1, and over the last moments. Live or from playback. */
  getLevel(): number;
  getLevels(count: number): number[];
  /** During playback the picture shows whoever spoke then. */
  playbackSpeakerId?: string | null;
}

/** Everyone in the room, drawn as pixels. The towers outside are the last seconds of sound. */
export function PixelScene(props: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const tagRef = useRef<HTMLSpanElement>(null);
  const now = useRef(props);
  now.current = props;
  const speakerId = props.playbackSpeakerId !== undefined ? props.playbackSpeakerId : props.state.activeSpeakerId;
  const speaker = props.state.participants.find((p) => p.id === speakerId);

  useEffect(() => {
    const canvas = canvasRef.current!, g = canvas.getContext('2d')!, paint = createPainter();
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    let visible = true, cell = 4;
    const draw = () => {
      if (!visible || document.hidden || !canvas.width) return;
      const { state, getLevel, getLevels, playbackSpeakerId } = now.current;
      const who = playbackSpeakerId !== undefined ? playbackSpeakerId : state.activeSpeakerId;
      const s = stage(canvas.width, canvas.height, state.participants, who);
      const scene: SceneState = {
        speakerId: who, muted: state.muted, host: state.assistant,
        lamp: state.status === 'live' ? 'on' : state.status === 'paused' ? 'paused' : 'off',
        level: still ? 0.4 : getLevel(), levels: getLevels(40),
      };
      paint(g, s, scene, still ? 0 : performance.now() / 1000);
      const seat = s.shown.findIndex((p) => p.id === who);
      if (seat >= 0) tagRef.current!.style.transform = `translate(${s.xs[seat]! * cell}px, ${(s.tableY - 40) * cell}px) translate(-50%, -100%)`;
    };
    const sizes = new ResizeObserver(() => {
      const { clientWidth: w, clientHeight: h } = canvas;
      if (!w || !h) return;
      // Whole screen pixels per drawn pixel, so the edges stay square.
      cell = Math.max(2, Math.min(5, Math.round(Math.min(h / 118, w / 118))));
      canvas.width = Math.ceil(w / cell); canvas.height = Math.ceil(h / cell);
      draw();
    });
    sizes.observe(canvas);
    const seen = new IntersectionObserver((e) => { visible = e.at(-1)!.isIntersecting; });
    seen.observe(canvas);
    // Twelve pictures a second suits pixel art and leaves the computer alone.
    const id = setInterval(draw, still ? 500 : 83);
    return () => { clearInterval(id); sizes.disconnect(); seen.disconnect(); };
  }, []);

  const names = props.state.participants.map((p) => p.name).join(', ');
  return (
    <div className="px-scene">
      <canvas ref={canvasRef} role="img" aria-label={`A room at night with ${names} at a table`} />
      <span ref={tagRef} className="px-tag" hidden={!speaker}>{speaker?.name}</span>
      {speakerId === ASSISTANT_ID && <span className="px-tag px-tag-host">AI host</span>}
    </div>
  );
}
