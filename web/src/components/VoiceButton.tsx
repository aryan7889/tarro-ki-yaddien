import { Pause, Play } from 'lucide-react';
import { useRef, useState } from 'react';
import { playAlone } from './AudioPlayer';

/** Plays one real recording. Its label says whose voice it is and what they say. */
export function VoiceButton({ src, label, text }: { src: string; label: string; text?: [play: string, stop: string] }) {
  const audio = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  const [broken, setBroken] = useState(false);
  const toggle = () => {
    const clip = audio.current!;
    if (playing) { clip.pause(); return; }
    if (!text) clip.currentTime = 0; // a short clip starts over, the full story goes on where it stopped
    setBroken(false);
    // Pausing before it has loaded also ends here; only a real problem is worth showing.
    clip.play().catch((e: unknown) => { if (!(e instanceof DOMException && e.name === 'AbortError')) setBroken(true); });
  };
  return (
    <button type="button" className="voice" data-playing={playing} data-wide={!!text} onClick={toggle} aria-label={`${playing ? 'Stop' : 'Play'}: ${label}`}>
      {playing ? <Pause size={20} aria-hidden="true" /> : <Play size={20} aria-hidden="true" />}
      {text && <span>{broken ? 'Try again' : text[playing ? 1 : 0]}</span>}
      {!text && broken && <span className="voice-broken" role="status">Try again</span>}
      <audio ref={audio} src={src} preload="none" onPlay={() => { playAlone(audio.current!); setPlaying(true); }} onPause={() => setPlaying(false)} onEnded={() => setPlaying(false)} />
    </button>
  );
}
