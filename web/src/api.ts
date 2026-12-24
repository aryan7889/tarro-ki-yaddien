/** Talks to the app's server. Types follow the server's JSON in server/app.py. */
export type ConversationType = 'memory' | 'family' | 'friends' | 'work';
export interface Person { id: string; name: string; relation: string; portrait: number; photo_url: string | null }
export interface SavedPerson extends Person { other_names: string[] }
export interface Recording { id: string; status: 'processing' | 'saved' | 'failed'; error: string | null; duration_sec: number | null }
export interface Member {
  id: string; person: Person; joined: boolean;
  status: 'not_recorded' | 'recording' | Recording['status'];
  recording: Recording | null;
}
export interface Conversation {
  id: string; type: ConversationType; title: string; question: string; status: string; created_at: number;
  /** The member this phone or browser is. */
  me: string; is_host: boolean; members: Member[];
}
export interface JoinLink { member_id: string; name: string; url: string }
export interface PersonDraft { name: string; relation?: string; portrait: number; photo?: File }

export class ApiError extends Error {
  readonly status: number;
  constructor(status: number, message: string) { super(message); this.status = status; }
}

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const answer = await fetch(`/api${path}`, init).catch(() => null);
  if (!answer) throw new ApiError(0, 'The app can’t be reached. Check your connection and try again.');
  const body: unknown = await answer.json().catch(() => null);
  if (answer.ok && body !== null) return body as T;
  const detail = (body as { detail?: unknown } | null)?.detail;
  throw new ApiError(answer.status, typeof detail === 'string' ? detail : 'Something went wrong. Try again.');
}
const post = <T>(path: string, body?: unknown) =>
  call<T>(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body ?? {}) });

/** Small enough for a phone connection. Drawing it again also drops the place and time stored inside a photo. */
async function shrink(file: File): Promise<Blob> {
  const unreadable = () => new ApiError(422, 'That photo could not be opened. Try another one.');
  const image = await createImageBitmap(file).catch(() => { throw unreadable(); });
  const side = Math.min(image.width, image.height), size = Math.min(512, side);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  canvas.getContext('2d')!.drawImage(image, (image.width - side) / 2, (image.height - side) / 2, side, side, 0, 0, size, size);
  image.close();
  return new Promise((done, fail) => canvas.toBlob((b) => (b ? done(b) : fail(unreadable())), 'image/jpeg', 0.85));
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
  me: () => call<{ person: Person | null; suggested_name: string }>('/me'),
  saveMe: async (p: PersonDraft) => call<Person>('/me', await personForm(p)),
  people: () => call<SavedPerson[]>('/people'),
  addPerson: async (p: PersonDraft) => call<SavedPerson>('/people', await personForm(p)),
  conversations: () => call<Conversation[]>('/conversations'),
  conversation: (id: string) => call<Conversation>(`/conversations/${encodeURIComponent(id)}`),
  create: (body: { type: ConversationType; title: string; question: string; people: { id: string; other_names?: string[] }[] }) =>
    post<{ id: string; links: JoinLink[] }>('/conversations', body),
  addMember: (conversationId: string, personId: string) => post<JoinLink>(`/conversations/${conversationId}/members`, { id: personId }),
  newLink: (memberId: string) => post<JoinLink>(`/members/${memberId}/link`),
  live: (id: string, language: string, state: string, sound: Uint8Array<ArrayBuffer>) =>
    call<{ events: { id: string; text: string; final: boolean }[]; available: boolean }>(
      `/conversations/${id}/live?language=${language}&state=${state}`, { method: 'POST', body: sound, headers: { 'Content-Type': 'application/octet-stream' } }),
  saveRecording: (id: string, language: string, sound: Blob) => {
    const form = new FormData();
    form.set('file', sound, 'recording');
    return call<{ id: string }>(`/conversations/${id}/recordings?language=${language}`, { method: 'POST', body: form });
  },
  retryRecording: (id: string) => post<{ id: string }>(`/recordings/${id}/retry`),
  deleteRecording: (id: string) => call<{ deleted: boolean }>(`/recordings/${id}`, { method: 'DELETE' }),
  recordingUrl: (id: string) => `/api/recordings/${id}/audio`,
  join: (token: string) => post<{ conversation_id: string }>(`/join/${encodeURIComponent(token)}`),
};
export const messageOf = (error: unknown) => (error instanceof ApiError ? error.message : 'Something went wrong. Try again.');
