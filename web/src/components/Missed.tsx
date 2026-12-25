import { useEffect, useState } from 'react';
import { api, messageOf, type Conversation, type Member, type MissedStory, type SaidPoint } from '../api';
import { asParticipant } from '../pages/people';
import { Portrait } from './Portrait';
import { VoiceButton } from './VoiceButton';

/** What one person did not tell, and what others tell differently. Every line plays the voice of the person who said it. */
export function Missed({ room, member, say }: { room: Conversation; member: Member; say(text: string): string }) {
  const [found, setFound] = useState<MissedStory>();
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const mine = member.id === room.me, name = member.person.name;
  useEffect(() => {
    let here = true;
    api.missed(room.id, member.id).then((m) => {
      if (!here) return;
      setFound((old) => (JSON.stringify(old) === JSON.stringify(m) ? old : m)); // an unchanged list keeps playing
      setProblem('');
    }, (e: unknown) => { if (here) setProblem(messageOf(e)); });
    return () => { here = false; };
  }, [room, member.id]); // the room refreshes every few seconds

  const waiting = room.members.filter((m) => m.status !== 'ready').map((m) => m.person.name);
  const compare = async () => {
    setBusy(true);
    try { await api.compare(room.id); setProblem(''); } catch (e) { setProblem(messageOf(e)); }
    setBusy(false);
  };
  const said = (points: SaidPoint[]) => (
    <ul className="missed-voices">
      {points.map((p) => {
        const who = room.members.find((m) => m.id === p.member_id);
        return who && (
          <li key={p.id}>
            <VoiceButton src={p.clip_url} label={`${who.person.name}, ${say(p.text)}`} />
            <div>
              <p dir="auto">{say(p.text)}</p>
              <span className="missed-who"><span><Portrait person={asParticipant(who)} /></span>{who.person.name}</span>
            </div>
          </li>
        );
      })}
    </ul>
  );
  const start = room.is_host && <button type="button" className="btn small" disabled={busy} onClick={() => void compare()}>{room.comparison === 'failed' ? 'Try again' : 'Compare now'}</button>;

  return (
    <section className="missed" data-colours="rainy-night" aria-labelledby="missed-title">
      <h2 id="missed-title">{mine ? 'What you missed' : `What ${name} missed`}</h2>
      <div className="missed-state" role="status">
        {room.comparison === 'none' && <><p>{waiting.length ? `Waiting for ${waiting.join(', ')}. ` : ''}The stories are compared when everyone has finished.</p>{start}</>}
        {room.comparison === 'comparing' && <p>Comparing the stories. This takes a moment.</p>}
        {room.comparison === 'failed' && <><p>The newest stories could not be compared{found?.included ? ', so this is the last comparison' : ''}.</p>{start}</>}
        {room.comparison === 'ready' && found && !found.included && <p>{mine ? 'Your' : `${name}’s`} story is not part of the comparison yet.</p>}
        {problem && <p role="alert">{problem}</p>}
      </div>
      {found?.included && (
        <>
          {found.missed.length ? (
            <>
              <p>Others told this. {mine ? 'You' : name} did not.</p>
              {/* One voice says it all. A heading would only repeat it. */}
              <ol className="missed-list">{found.missed.map((m) => <li key={m.id}>{m.points.length > 1 && <h3 dir="auto">{say(m.summary)}</h3>}{said(m.points)}</li>)}</ol>
            </>
          ) : <p>We found nothing that others told and {mine ? 'you' : name} did not.</p>}
          {found.different.length > 0 && (
            <>
              <h2>Told differently</h2>
              <p>{mine ? 'You' : name} and someone else tell this in two ways.</p>
              <ol className="missed-list">{found.different.map((d) => <li key={d.id}><h3 dir="auto">{say(d.note)}</h3>{said(d.points)}</li>)}</ol>
            </>
          )}
        </>
      )}
    </section>
  );
}
