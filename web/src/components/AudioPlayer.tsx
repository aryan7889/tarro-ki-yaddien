import { useRef } from 'react';

let playing: HTMLAudioElement | null = null;

/** Stops whatever else is playing. */
export function playAlone(audio: HTMLAudioElement) {
  if (playing !== audio) playing?.pause();
  playing = audio;
}

/** Plays a real recording. Starting one stops any other. */
export function AudioPlayer({ src, label }: { src: string; label: string }) {
  const ref = useRef<HTMLAudioElement>(null);
  return (
    <audio ref={ref} className="player" controls preload="metadata" src={src} aria-label={label}
      onPlay={() => playAlone(ref.current!)} />
  );
}
