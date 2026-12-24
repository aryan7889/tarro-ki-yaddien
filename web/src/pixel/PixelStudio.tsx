import { useCallback, useEffect, useMemo, useState, useSyncExternalStore, type ComponentProps, type ReactNode } from 'react';
import { createPlayer, type Player } from '../audio/player';
import type { Tape } from '../audio/tape';
import { ConversationControls } from '../components/ConversationControls';
import { LiveTranscription } from '../components/LiveTranscription';
import { ParticipantsPanel } from '../components/ParticipantsPanel';
import { SharedMediaGallery } from '../components/SharedMediaGallery';
import { ASSISTANT_ID, type ConversationState } from '../state/types';
import { PhasePanel } from './PhasePanel';
import { PhaseTimeline } from './PhaseTimeline';
import { derivePhases, homePhase, type PhaseId } from './phases';
import './pixel.css';
import { PixelScene } from './PixelScene';
import { PlaybackBar } from './PlaybackBar';
import { useLevels } from './useLevels';

interface Props {
  state: ConversationState;
  tape: Tape;
  simulated: boolean;
  getLevel(): number;
  getElapsed(): number;
  header: ReactNode;
  /** The same props the classic screen gives these components. */
  controls: ComponentProps<typeof ConversationControls>;
  people: ComponentProps<typeof ParticipantsPanel>;
  media: ComponentProps<typeof SharedMediaGallery>;
  transcript: Pick<ComponentProps<typeof LiveTranscription>, 'onEdit' | 'onOpenMedia'>;
}

const IDLE = { positionMs: 0, playing: false };
const never = () => () => {};

/** Experimental recording interface. It only shows and calls what the classic screen already uses. */
export function PixelStudio(p: Props) {
  const { state, tape, getLevel, getElapsed } = p;
  const { status, segments } = state;
  const kept = useSyncExternalStore(tape.subscribe, tape.get);
  const phases = derivePhases({ status, people: state.participants.length, tape: kept });
  const [picked, setPicked] = useState<PhaseId | null>(null);
  useEffect(() => setPicked(null), [status]);
  const shown = picked ?? homePhase(status);

  const { levelsUpTo, overview } = useLevels(getLevel, getElapsed, status === 'live', status === 'ready');
  const totalMs = status === 'ended' ? getElapsed() : 0;
  const player = useMemo<Player | null>(() => (kept.status === 'ready' && totalMs ? createPlayer(kept.clips, totalMs) : null), [kept, totalMs]);
  useEffect(() => () => player?.pause(), [player]);
  const at = useSyncExternalStore(player?.subscribe ?? never, player?.get ?? (() => IDLE));
  const reviewing = player !== null && (at.playing || at.positionMs > 0);
  const line = reviewing ? segments.findLast((s) => s.startMs <= at.positionMs + 80) : undefined;

  const getLevels = useCallback((n: number) => levelsUpTo(player ? player.get().positionMs : getElapsed(), n), [levelsUpTo, player, getElapsed]);
  const sceneLevel = useCallback(() => (player ? (player.get().playing ? levelsUpTo(player.get().positionMs, 1)[0]! : 0) : getLevel()), [levelsUpTo, player, getLevel]);
  const nameOf = (id: string) => (id === ASSISTANT_ID ? 'AI host' : state.participants.find((x) => x.id === id)?.name ?? 'Unknown speaker');

  return (
    <div className="studio px" data-status={status} data-reviewing={player !== null}>
      {p.header}
      <main>
        <div className="px-view">
          <PixelScene state={state} getLevel={sceneLevel} getLevels={getLevels} playbackSpeakerId={player ? (at.playing ? line?.speakerId ?? null : null) : undefined} />
          {line && <p className="px-caption"><strong>{nameOf(line.speakerId)}</strong> {line.text}</p>}
        </div>
        <div className="px-panel" data-phase={shown}>
          <p className="px-panel-title"><span>{phases.find((x) => x.id === shown)!.label}</span>{picked && picked !== homePhase(status) && <button type="button" onClick={() => setPicked(null)}>Back to {status === 'ready' ? 'preparation' : 'transcript'}</button>}</p>
          {shown === 'recording' && status !== 'ready'
            ? <LiveTranscription state={state} simulated={p.simulated} getLevel={getLevel} {...p.transcript} />
            : shown === 'recording'
              ? <section className="px-panel-body" aria-label="Recording"><h2>Not started</h2><p>Words appear here as people speak, with the name and time of each line.</p></section>
              : <PhasePanel phase={phases.find((x) => x.id === shown)!} state={state} tape={kept} simulated={p.simulated} durationMs={getElapsed()} />}
        </div>
        <aside className="px-side">
          <ParticipantsPanel {...p.people} />
          <SharedMediaGallery {...p.media} />
        </aside>
        <div className="px-deck">
          <PhaseTimeline phases={phases} shown={shown} onShow={setPicked} status={status} getElapsed={getElapsed} />
          <div className="px-controls">
            {player && <PlaybackBar player={player} at={at} totalMs={totalMs} segments={segments} overview={overview} />}
            <ConversationControls {...p.controls} />
          </div>
        </div>
      </main>
    </div>
  );
}
