import { formatDuration } from '../state/format';
import type { ConversationState } from '../state/types';
import { Portrait } from './Portrait';

/** Where the generated postcard will go. Shows only facts the session already holds. */
export function PostcardOutline({ state, durationMs }: { state: ConversationState; durationMs: number }) {
  const cover = state.media.find((m) => m.segmentId) ?? state.media[0];
  const voices = state.participants.filter((p) => state.segments.some((s) => s.speakerId === p.id));
  return (
    <article className="postcard">
      {cover && <img src={cover.url} alt="" />}
      <div>
        <h2>{state.title}</h2>
        <p>{formatDuration(durationMs)} recorded, {state.segments.length} {state.segments.length === 1 ? 'line' : 'lines'}</p>
        <div className="postcard-people">{voices.map((p) => <span key={p.id} title={p.name}><Portrait person={p} /></span>)}</div>
        <p className="postcard-pending">The written summary goes here once AI processing is connected. Check the transcript above first.</p>
      </div>
    </article>
  );
}
