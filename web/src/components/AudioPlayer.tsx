import { useRef } from 'react';

let playing: HTMLAudioElement | null = null;

/** Plays a real recording. Starting one stops any other. */
export function AudioPlayer({ src, label }: { src: string; label: string }) {
  const ref = useRef<HTMLAudioElement>(null);
  return (
    <audio ref={ref} className="player" controls preload="metadata" src={src} aria-label={label}
      onPlay={() => { if (playing !== ref.current) playing?.pause(); playing = ref.current; }} />
  );
}
