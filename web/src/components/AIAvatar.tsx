import { AudioLines, Ear, Moon, Sparkles } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { AvatarScene } from '../avatar/createAvatarScene';
import type { AssistantState } from '../state/types';

interface Props {
  state: AssistantState;
  getLevel(): number;
  /** In a story room Saathi only asks, in text. It never talks. */
  asks?: boolean;
}

const RAIL = [
  { id: 'listening', label: 'Listening', detail: 'Following your story', Icon: Ear },
  { id: 'processing', label: 'Processing', detail: 'Working out a reply', Icon: Sparkles },
  { id: 'speaking', label: 'Speaking', detail: 'Talking to the group', Icon: AudioLines },
  { id: 'idle', label: 'Idle', detail: 'Waiting for you', Icon: Moon },
] as const;
const ASKING = {
  processing: { label: 'Thinking', detail: 'Finding a question' }, speaking: { label: 'Asking', detail: 'Read it when you like' },
};

/**
 * The host. The 3D scene loads on its own and is replaceable: anything that
 * fulfils the AvatarScene interface can take its place.
 */
export function AIAvatar({ state, getLevel, asks = false }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const sceneRef = useRef<AvatarScene | null>(null);
  const stateRef = useRef(state);
  const [phase, setPhase] = useState<'loading' | 'shown' | 'failed'>('loading');

  useEffect(() => {
    const canvas = canvasRef.current!;
    let cancelled = false;
    let observer: ResizeObserver | undefined;
    import('../avatar/createAvatarScene')
      .then(({ createAvatarScene }) => {
        if (cancelled) return;
        const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
        const scene = createAvatarScene(canvas, getLevel, still);
        sceneRef.current = scene;
        scene.setState(stateRef.current);
        observer = new ResizeObserver(() => {
          const { clientWidth: w, clientHeight: h } = canvas;
          if (w && h) scene.resize(w, h);
        });
        observer.observe(canvas);
        setPhase('shown');
      })
      .catch((error: unknown) => {
        console.error('The 3D host could not start.', error);
        if (!cancelled) setPhase('failed');
      });
    return () => {
      cancelled = true;
      observer?.disconnect();
      sceneRef.current?.dispose();
      sceneRef.current = null;
    };
  }, [getLevel]);

  useEffect(() => {
    stateRef.current = state;
    sceneRef.current?.setState(state);
  }, [state]);

  const rail = RAIL.map((r) => (asks && (r.id === 'processing' || r.id === 'speaking') ? { ...r, ...ASKING[r.id] } : r));
  const current = rail.find((r) => r.id === state)!;
  return (
    <section className="avatar" data-state={state} data-phase={phase} aria-label="AI host">
      <div className="avatar-fallback" aria-hidden="true" />
      <canvas ref={canvasRef} className="avatar-canvas" role="img" aria-label={`AI host, ${current.label.toLowerCase()}`} />
      <ul className="state-rail" aria-hidden="true">
        {rail.map(({ id, label, detail, Icon }) => (
          <li key={id} data-active={id === state}>
            <Icon size={18} />
            <span className="state-text">
              <strong>{label}</strong>
              <small>{detail}</small>
            </span>
          </li>
        ))}
      </ul>
      <p className="sr-only" role="status">AI host is {current.label.toLowerCase()}</p>
    </section>
  );
}
