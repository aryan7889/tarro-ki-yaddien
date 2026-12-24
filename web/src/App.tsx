import { lazy, Suspense, useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { createTape } from './audio/tape';
import { AIAvatar } from './components/AIAvatar';
import { ConversationControls } from './components/ConversationControls';
import { ConversationHeader, type Source, type View } from './components/ConversationHeader';
import { LiveTranscription } from './components/LiveTranscription';
import { MediaPreviewModal } from './components/MediaPreviewModal';
import { Modal } from './components/Modal';
import { ParticipantsPanel } from './components/ParticipantsPanel';
import { PostcardOutline } from './components/PostcardOutline';
import { SharedMediaGallery } from './components/SharedMediaGallery';
import { initialConversation, mockScript } from './data/mockConversation';
import { LANGUAGES, micConversation } from './data/micConversation';
import { createMockEngine, speechLevel } from './engine/mockEngine';
import { browserRecognition, createSpeechEngine } from './engine/speechEngine';
import { useConversation } from './hooks/useConversation';
import { useRecordingClock } from './hooks/useRecordingClock';
import { navigate, setLeaveGuard } from './router';
import type { AssistantState, MediaItem } from './state/types';

const PixelStudio = lazy(() => import('./pixel/PixelStudio').then((m) => ({ default: m.PixelStudio })));

const SpeechRecognition = browserRecognition();

function savedLanguage(): string {
  const wanted = localStorage.getItem('studio.language') ?? navigator.language;
  return LANGUAGES.find(([tag]) => tag === wanted)?.[0] ?? 'en-IN';
}

/** The experimental interface is opt-in: from the source menu, or with ?ui=pixel in the address. */
function savedView(): View {
  const asked = new URLSearchParams(location.search).get('ui') ?? localStorage.getItem('studio.view');
  return asked === 'pixel' ? 'pixel' : 'classic';
}

export function App() {
  const [view, setView] = useState(savedView);
  const changeView = (next: View) => {
    localStorage.setItem('studio.view', next);
    if (location.search) history.replaceState(null, '', location.pathname);
    setView(next);
  };
  const [source, setSource] = useState<Source>(SpeechRecognition ? 'mic' : 'demo');
  // A new source is a new conversation, so it gets fresh state.
  return <Studio key={source} source={source} onSource={setSource} view={view} onView={changeView} />;
}

interface StudioProps { source: Source; onSource(source: Source): void; view: View; onView(view: View): void }

function Studio({ source, onSource, view, onView }: StudioProps) {
  const [language, setLanguage] = useState(savedLanguage);
  const [talkerId, setTalkerId] = useState('you');
  const [tape] = useState(createTape);
  const keepsAudio = useSyncExternalStore(tape.subscribe, () => !['off', 'failed'].includes(tape.get().status));
  useEffect(() => tape.clear, [tape]);
  const [engine] = useState(() =>
    source === 'mic' && SpeechRecognition
      ? createSpeechEngine({ language, speakerId: talkerId, createRecognition: () => new SpeechRecognition(), tape })
      : createMockEngine(mockScript),
  );
  const { state, actions } = useConversation(engine, source === 'mic' ? micConversation : initialConversation);
  const getElapsed = useRecordingClock(state.status);
  const [preview, setPreview] = useState<AssistantState | null>(null);
  // A previewed "speaking" host needs a voice to move to.
  const previewRef = useRef(preview);
  previewRef.current = preview;
  const avatarLevel = useCallback(
    () => (previewRef.current === 'speaking' ? speechLevel(performance.now()) : engine.getLevel()),
    [engine],
  );
  const [galleryOpen, setGalleryOpen] = useState(false);
  const [openMediaId, setOpenMediaId] = useState<string | null>(null);
  // The transcript lives only on this screen, so ask before leaving it.
  const [leavingTo, setLeavingTo] = useState<string | null>(null);
  const hasConversation = state.status !== 'ready';
  useEffect(() => {
    if (!hasConversation) return;
    setLeaveGuard((to) => { setLeavingTo(to); return false; });
    return () => setLeaveGuard(null);
  }, [hasConversation]);

  const changeLanguage = (tag: string) => {
    localStorage.setItem('studio.language', tag);
    setLanguage(tag);
    engine.setLanguage?.(tag);
  };
  const pickTalker = (id: string) => {
    setTalkerId(id);
    engine.setSpeaker?.(id);
  };
  const reset = () => {
    pickTalker('you');
    actions.reset();
    tape.clear();
  };

  const upload = (files: File[]) => {
    const recording = state.status !== 'ready';
    actions.addMedia(files.map((f) => ({
      id: crypto.randomUUID(),
      url: URL.createObjectURL(f),
      name: f.name,
      addedAtMs: recording ? getElapsed() : null,
      segmentId: null,
    })));
  };

  const goToSegment = (id: string) => {
    setOpenMediaId(null);
    const line = document.getElementById(`segment-${id}`);
    line?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    line?.animate([{ backgroundColor: 'var(--ember-line)' }, { backgroundColor: 'transparent' }], { duration: 1800, easing: 'ease-out' });
  };

  const start = () => {
    // Decided once per conversation: only the pixel interface has a player, so only it keeps sound.
    tape.begin(view === 'pixel' && !engine.simulated);
    actions.start();
  };
  const end = () => { actions.end(); tape.finish(); };

  // Both interfaces get the same parts, state and actions.
  const header = (
    <ConversationHeader
      title={state.title}
      source={source} micSupported={!!SpeechRecognition}
      canSwitch={state.status === 'ready' || state.status === 'ended'} onSource={onSource}
      language={language} languages={LANGUAGES} onLanguage={changeLanguage}
      previewState={preview} onPreviewState={setPreview}
      view={view} onView={onView} keepsAudio={keepsAudio}
    />
  );
  const controls = {
    status: state.status, muted: state.muted, getElapsed,
    onStart: start, onPause: actions.pause, onResume: actions.resume,
    onToggleMute: actions.toggleMute, onEnd: end, onReset: reset,
  };
  const people = {
    participants: state.participants, activeSpeakerId: state.activeSpeakerId,
    sessionLive: state.status === 'live', getLevel: engine.getLevel, onAdd: actions.addParticipant,
    talkerId, onPickTalker: engine.setSpeaker && pickTalker,
  };
  const media = {
    items: state.media, expanded: galleryOpen, onToggle: () => setGalleryOpen((v) => !v),
    onUpload: upload, onRemove: actions.removeMedia, onRestore: (m: MediaItem) => actions.addMedia([m]), onOpen: setOpenMediaId,
  };
  const transcript = { onEdit: actions.editSegment, onOpenMedia: setOpenMediaId };

  return (
    <>
      {view === 'pixel' ? (
        <Suspense>
          <PixelStudio
            state={preview ? { ...state, assistant: preview } : state} tape={tape} simulated={engine.simulated} getLevel={engine.getLevel} getElapsed={getElapsed}
            header={header} controls={controls} people={people} media={media} transcript={transcript}
          />
        </Suspense>
      ) : (
        <div className="studio" data-status={state.status}>
          {header}
          <main>
            <div className="stage">
              <AIAvatar state={preview ?? state.assistant} getLevel={avatarLevel} />
              <LiveTranscription
                state={state} simulated={engine.simulated} getLevel={engine.getLevel} {...transcript}
                epilogue={state.status === 'ended' && <PostcardOutline state={state} durationMs={getElapsed()} />}
              />
            </div>
            <div className="deck" data-gallery={galleryOpen}>
              <ConversationControls {...controls} />
              <ParticipantsPanel {...people} />
              <SharedMediaGallery {...media} />
            </div>
          </main>
        </div>
      )}
      {openMediaId && (
        <MediaPreviewModal
          items={state.media} openId={openMediaId} segments={state.segments}
          onOpen={setOpenMediaId} onClose={() => setOpenMediaId(null)}
          onRemove={actions.removeMedia} onGoToSegment={goToSegment}
        />
      )}
      {leavingTo && (
        <Modal label="Leave this conversation?" className="narrow" onClose={() => setLeavingTo(null)}>
          <h2>Leave this conversation?</h2>
          <p>Recording stops, and the transcript and shared media on this screen are lost.</p>
          <div className="modal-actions">
            <button type="button" className="btn" autoFocus onClick={() => setLeavingTo(null)}>Stay here</button>
            <button type="button" className="btn danger" onClick={() => { setLeaveGuard(null); navigate(leavingTo); }}>Leave</button>
          </div>
        </Modal>
      )}
    </>
  );
}
