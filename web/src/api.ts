/** Talks to the app's server. Types follow the server's JSON in server/app.py. */
import type { Moment } from './scrapbook/moments.ts';
import type { Sorted } from './scrapbook/pages.ts';

export type ConversationType = 'memory' | 'family' | 'friends' | 'work';
export interface Person { id: string; name: string; relation: string; portrait: number; photo_url: string | null }
export interface SavedPerson extends Person { other_names: string[] }
/** 'saved' is a story kept before the app could find points. */
export interface Recording {
  id: string; status: 'processing' | 'ready' | 'saved' | 'failed'; error: string | null; duration_sec: number | null;
  playable: boolean; can_retry: boolean;
}
/** edited: the speaker corrected a sentence after the points were found. */
export interface Story { edited: boolean; sentences: { id: string; text: string }[] }
/** ref names a point inside the design. openui is null until a design is made; the points and voices work without it. */
export interface Postcard {
  recording_id: string; member_id: string; title: string; full_url: string; levels: number[];
  points: { ref: string; text: string; clip_url: string }[];
  /** Which scrapbook page each point belongs on. null until the story is sorted; the book works without it. */
  scrapbook: Sorted | null;
  design: { id: string; openui: string | null; status: 'designing' | 'ready' | 'simple'; remakes_left: number } | null;
}
export interface Member {
  id: string; person: Person; joined: boolean;
  status: 'not_recorded' | 'recording' | Recording['status'];
  recording: Recording | null;
}
/** added_by is a member's id. The small picture is for the wall, the full one for looking closely. */
export interface Photo { id: string; added_by: string; caption: string; width: number; height: number; url: string; small_url: string }
export interface Conversation {
  id: string; type: ConversationType; title: string; question: string; status: string; created_at: number;
  comparison: 'none' | 'comparing' | 'ready' | 'failed';
  /** The member this phone or browser is. */
  me: string; is_host: boolean;
  /** A work board where this person is not logged in. Only the title and their own name are known. */
  locked: boolean; members: Member[]; photos: Photo[];
}
/** Every moment once, in the order it was told. stories: the members whose story is in it. not_told: whose story does not have this
 *  moment. moments is empty until the stories are compared. */
export interface SharedCard { stories: string[]; moments: Moment[]; design: { openui: string | null; status: 'designing' | 'ready' | 'simple' } | null }
/** excerpt: the sentences around it, as they were heard. said marks the ones this point comes from. */
export interface SaidPoint { id: string; member_id: string; text: string; clip_url: string }
export interface ProvedPoint extends SaidPoint { start_sec: number; excerpt: { text: string; said: boolean }[] }
/** missed: others told it. detail: a small one. gap: told between two things this person told. different: told in two ways.
 * open: nobody told the rest, and ask is the question. text: the words of the first point.
 * important: more than one person told it. mark: only on my own board. */
export interface BoardNote {
  key: string; kind: 'missed' | 'detail' | 'gap' | 'different' | 'open'; text: string; important: boolean; points: ProvedPoint[];
  between: { member_id: string; before: SaidPoint; after: SaidPoint } | null;
  ask: 'next' | 'why' | 'who' | null; mark: 'remembered' | 'unclear' | 'dismissed' | null;
}
/** included is false until this person's story is part of a comparison. */
export interface Board { included: boolean; notes: BoardNote[] }
/** words: {original: translation}. Lines that need no translation, or have none yet, are not in it.
 * held: how many stay as they were said, because no translation of them could be trusted. */
export interface Translation { state: 'working' | 'ready' | 'failed'; words: Record<string, string>; held: number }
/** My own note on a board. held: how many lines wait for my choice. */
export interface BoardMessage {
  id: string; created_at: number; status: 'processing' | 'ready' | 'failed'; error: string | null; held: number; playable: boolean; can_retry: boolean;
  /** Lines that nobody has yet. On a work board they wait for Send all. */
  unsent: number;
}
/** A card that one person got from one note. mine is false when its owner shared it with the board. */
export interface CardSummary {
  id: string; conversation_id: string; title: string; type: ConversationType; mine: boolean; sender: Person; receiver: Person; new: boolean; at: number;
}
/** to_everyone lines were said to the others too. not_shared: my lines that came after I shared the card. */
export interface PrivateCard extends CardSummary {
  lines: { id: string; text: string; to_everyone: boolean; clip_url: string }[]; design: Postcard['design']; shared: boolean; not_shared: number;
}
/** people are person ids: who the line is for. has: who has it on their card now. held waits for the speaker, taken_back goes to nobody. named: who it is for, when they are not on the board. */
export interface BoardLine {
  id: string; text: string; people: string[]; has: string[]; status: 'held' | 'ready' | 'delivered' | 'taken_back';
  why: '' | 'unclear' | 'not_here' | 'same_name' | 'not_sorted'; named: string; clip_url: string;
}
export interface JoinLink { member_id: string; name: string; url: string }
export interface PersonDraft { name: string; relation?: string; portrait: number; photo?: File }

export class ApiError extends Error {
  readonly status: number;
  constructor(status: number, message: string) { super(message); this.status = status; }
}

const UNREACHABLE = 'The app can’t be reached. Check your connection and try again.';

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const answer = await fetch(`/api${path}`, init).catch(() => null);
  if (!answer) throw new ApiError(0, UNREACHABLE);
  const body: unknown = await answer.json().catch(() => null);
  if (answer.ok && body !== null) return body as T;
  const detail = (body as { detail?: unknown } | null)?.detail;
  throw new ApiError(answer.status, typeof detail === 'string' ? detail : 'Something went wrong. Try again.');
}
const post = <T>(path: string, body?: unknown) =>
  call<T>(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body ?? {}) });

/** Small enough for a phone connection. Drawing it again also drops the place and time stored inside a photo. */
async function shrink(file: File): Promise<Blob> {
  const image = await open(file);
  const side = Math.min(image.width, image.height), size = Math.min(512, side);
  const blob = await draw(image, side, side, size, size);
  image.close();
  return blob;
}

const unreadable = () => new ApiError(422, 'That photo could not be opened. Try another one.');
const open = (file: File) => createImageBitmap(file).catch(() => { throw unreadable(); });

/** The middle part of the image, w by h, drawn at a new size. */
function draw(image: ImageBitmap, w: number, h: number, width: number, height: number): Promise<Blob> {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d')!;
  // JPEG has no see-through parts; without this they would turn black.
  context.fillStyle = 'white';
  context.fillRect(0, 0, width, height);
  context.drawImage(image, (image.width - w) / 2, (image.height - h) / 2, w, h, 0, 0, width, height);
  return new Promise((done, fail) => canvas.toBlob((b) => (b ? done(b) : fail(unreadable())), 'image/jpeg', 0.85));
}

/** The whole photo, no side longer than this. */
function fit(image: ImageBitmap, longest: number) {
  const scale = Math.min(1, longest / Math.max(image.width, image.height));
  return draw(image, image.width, image.height, Math.max(1, Math.round(image.width * scale)), Math.max(1, Math.round(image.height * scale)));
}

/** fetch cannot tell how much was sent, so photos go through the older XMLHttpRequest. */
async function sendPhoto(conversationId: string, file: File, onProgress: (part: number) => void): Promise<{ id: string }> {
  const image = await open(file);
  const form = new FormData();
  form.set('photo', await fit(image, 2048), 'photo.jpg');
  form.set('small', await fit(image, 800), 'small.jpg');
  image.close();
  return new Promise((done, fail) => {
    const request = new XMLHttpRequest();
    request.open('POST', `/api/conversations/${conversationId}/photos`);
    request.responseType = 'json';
    request.upload.onprogress = (e) => { if (e.lengthComputable) onProgress(e.loaded / e.total); };
    request.onerror = () => fail(new ApiError(0, UNREACHABLE));
    request.onload = () => {
      const body = request.response as { id?: string; detail?: unknown } | null;
      if (request.status === 200 && body?.id) done({ id: body.id });
      else fail(new ApiError(request.status, typeof body?.detail === 'string' ? body.detail : 'Something went wrong. Try again.'));
    };
    request.send(form);
  });
}

async function personForm(p: PersonDraft) {
  const form = new FormData();
  form.set('name', p.name);
  form.set('portrait', String(p.portrait));
  if (p.relation) form.set('relation', p.relation);
  if (p.photo) form.set('photo', await shrink(p.photo), 'photo.jpg');
  return { method: 'POST', body: form };
}

export const api = {
  me: () => call<{ person: Person | null; suggested_name: string; work: 'new' | 'password' | 'open' }>('/me'),
  saveMe: async (p: PersonDraft) => call<Person>('/me', await personForm(p)),
  people: () => call<SavedPerson[]>('/people'),
  addPerson: async (p: PersonDraft) => call<SavedPerson>('/people', await personForm(p)),
  conversations: () => call<Conversation[]>('/conversations'),
  conversation: (id: string) => call<Conversation>(`/conversations/${encodeURIComponent(id)}`),
  create: (body: { type: ConversationType; title: string; question: string; people: { id: string; other_names?: string[] }[]; password?: string }) =>
    post<{ id: string; links: JoinLink[] }>('/conversations', body),
  addMember: (conversationId: string, personId: string) => post<JoinLink>(`/conversations/${conversationId}/members`, { id: personId }),
  /** forget: this person chooses a new password on a work board. */
  newLink: (memberId: string, forget = false) => post<JoinLink>(`/members/${memberId}/link${forget ? '?forget=true' : ''}`),
  live: (id: string, board: boolean, language: string, state: string, sound: Uint8Array<ArrayBuffer>) =>
    call<{ events: { id: string; text: string; final: boolean }[]; available: boolean }>(
      `/${board ? 'boards' : 'conversations'}/${id}/live?language=${language}&state=${state}`, { method: 'POST', body: sound, headers: { 'Content-Type': 'application/octet-stream' } }),
  /** On a board this adds a private note. In a memory conversation it is my story, which replaces the one before. */
  saveRecording: (id: string, board: boolean, language: string, sound: Blob) => {
    const form = new FormData();
    form.set('file', sound, 'recording');
    return call<{ id: string }>(`/${board ? `boards/${id}/notes` : `conversations/${id}/recordings`}?language=${language}`, { method: 'POST', body: form });
  },
  retryRecording: (id: string) => post<{ id: string }>(`/recordings/${id}/retry`),
  deleteRecording: (id: string) => call<{ deleted: boolean }>(`/recordings/${id}`, { method: 'DELETE' }),
  postcards: (conversationId: string) => call<Postcard[]>(`/conversations/${conversationId}/postcards`),
  words: (conversationId: string, language: string) => call<Translation>(`/conversations/${conversationId}/words?language=${language}`),
  compare: (conversationId: string) => post<{ id: string }>(`/conversations/${conversationId}/compare`),
  shared: (conversationId: string) => call<SharedCard>(`/conversations/${conversationId}/shared`),
  board: (conversationId: string, memberId: string) => call<Board>(`/conversations/${conversationId}/board/${memberId}`),
  markNote: (conversationId: string, key: string, mark: BoardNote['mark']) =>
    call<{ key: string }>(`/conversations/${conversationId}/board/marks`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ key, mark }) }),
  remakeCard: (designId: string) => post<{ id: string }>(`/designs/${designId}/remake`),
  correctSentence: (id: string, text: string) =>
    call<{ id: string }>(`/sentences/${id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text }) }),
  story: (recordingId: string) => call<Story>(`/recordings/${recordingId}/points`),
  notes: (boardId: string) => call<BoardMessage[]>(`/boards/${boardId}/notes`),
  lines: (noteId: string) => call<BoardLine[]>(`/notes/${noteId}/lines`),
  moveLine: (lineId: string, people: string[]) =>
    call<{ id: string }>(`/lines/${lineId}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ people }) }),
  /** cards: every line that was shown for each person. A work board sends only exactly that. */
  sendNote: (id: string, cards: Record<string, string[]> = {}) => post<{ id: string }>(`/notes/${id}/send`, { cards }),
  inbox: () => call<CardSummary[]>('/me/cards'),
  card: (id: string) => call<PrivateCard>(`/cards/${encodeURIComponent(id)}`),
  shareCard: (id: string, on: boolean) => call<{ id: string }>(`/cards/${id}/share`, { method: on ? 'POST' : 'DELETE' }),
  retryNote: (id: string) => post<{ id: string }>(`/notes/${id}/retry`),
  deleteNote: (id: string) => call<{ deleted: boolean }>(`/notes/${id}`, { method: 'DELETE' }),
  noteUrl: (id: string) => `/api/notes/${id}/audio`,
  recordingUrl: (id: string) => `/api/recordings/${id}/audio`,
  sendPhoto,
  captionPhoto: (id: string, caption: string) =>
    call<{ id: string }>(`/photos/${id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ caption }) }),
  removePhoto: (id: string) => call<{ id: string }>(`/photos/${id}`, { method: 'DELETE' }),
  restorePhoto: (id: string) => post<{ id: string }>(`/photos/${id}/restore`),
  join: (token: string) => post<{ conversation_id: string; login: null } | { conversation_id: null; login: { name: string; title: string; new: boolean } }>(`/join/${encodeURIComponent(token)}`),
  joinWithPassword: (token: string, password: string) => post<{ conversation_id: string }>(`/join/${encodeURIComponent(token)}/login`, { password }),
  /** Saathi's question about the speaker's own words, or null. */
  question: (id: string, said: string, asked: string[]) => post<{ question: string | null }>(`/conversations/${id}/question`, { said, asked }),
  login: (boardId: string, password: string) => post<{ conversation_id: string }>(`/conversations/${encodeURIComponent(boardId)}/login`, { password }),
  logout: () => post<{ done: boolean }>('/logout'),
};
export const messageOf = (error: unknown) => (error instanceof ApiError ? error.message : 'Something went wrong. Try again.');
