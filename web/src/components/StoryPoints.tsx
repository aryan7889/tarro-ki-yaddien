import { Pause, Play } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { api, messageOf, type Member, type Story } from '../api';
import { asParticipant } from '../pages/people';
import { playAlone } from './AudioPlayer';
import { Portrait } from './Portrait';

/** The key points of one person's story. Each one plays the seconds in which that person said it. */
export function StoryPoints({ member }: { member: Member }) {
  const id = member.recording!.id;
  const [story, setStory] = useState<Story>();
  const [problem, setProblem] = useState('');
  const load = () => { setProblem(''); api.story(id).then(setStory, (e: unknown) => setProblem(messageOf(e))); };
  useEffect(load, [id]);

  return (
    <section className="points" aria-labelledby="points-title">
      <div className="points-head">
        <h2 id="points-title">{story?.title || 'Your story'}</h2>
        {story && <span className="count">{story.points.length} {story.points.length === 1 ? 'point' : 'points'}</span>}
      </div>
      <p>These are the moments in your story. Play one to hear yourself tell it.</p>
      {problem && <p role="alert">{problem} <button type="button" className="btn small" onClick={load}>Try again</button></p>}
      {story && (
        <>
          <ol className="points-list">
            {story.points.map((p) => (
              <li key={p.id}>
                <ClipButton src={p.clip_url} label={p.text} />
                <div>
                  <p dir="auto">{p.text}</p>
                  <span className="points-who"><span className="points-face"><Portrait person={asParticipant(member)} /></span>{member.person.name}</span>
                </div>
              </li>
            ))}
          </ol>
          <details className="points-heard">
            <summary>Read everything we heard</summary>
            <p dir="auto">{story.sentences.map((s) => s.text).join(' ')}</p>
          </details>
        </>
      )}
    </section>
  );
}

function ClipButton({ src, label }: { src: string; label: string }) {
  const audio = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  const [broken, setBroken] = useState(false);
  const toggle = () => {
    const clip = audio.current!;
    if (playing) { clip.pause(); return; }
    clip.currentTime = 0;
    setBroken(false);
    // Pausing before it has loaded also ends here; only a real problem is worth showing.
    clip.play().catch((e: unknown) => { if (!(e instanceof DOMException && e.name === 'AbortError')) setBroken(true); });
  };
  return (
    <button type="button" className="points-play" data-playing={playing} onClick={toggle} aria-label={`${playing ? 'Stop' : 'Play'}: ${label}`} title={broken ? 'This could not be played. Try again.' : undefined}>
      {playing ? <Pause size={20} aria-hidden="true" /> : <Play size={20} aria-hidden="true" />}
      <audio ref={audio} src={src} preload="none" onPlay={() => { playAlone(audio.current!); setPlaying(true); }} onPause={() => setPlaying(false)} onEnded={() => setPlaying(false)} />
    </button>
  );
}
