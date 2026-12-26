import type { Conversation, ConversationType, JoinLink, Member, Person } from '../api';
import type { Participant } from '../state/types';

export const face = (p: Person) => ({ portrait: p.portrait, photoUrl: p.photo_url ?? undefined });
export const asParticipant = (m: Member): Participant => ({ id: m.id, name: m.person.name, connected: m.joined, ...face(m.person) });

export const TYPES: { id: ConversationType; label: string; about: string }[] = [
  { id: 'memory', label: 'Memory conversation', about: 'Everyone tells the same memory, each alone. Then each person sees what they missed.' },
  { id: 'family', label: 'Family board', about: 'One person speaks about many. Each person privately gets only their own part.' },
  { id: 'friends', label: 'Friends board', about: 'Like a family board, for friends.' },
  { id: 'work', label: 'Work board', about: 'You record one feedback note. After your check, each person gets only their own part. Everyone needs a login.' },
];
export const typeLabel = (type: ConversationType) => TYPES.find((t) => t.id === type)!.label;

/** What everyone must know before anyone speaks. */
export const NOTICE = (type: ConversationType) =>
  type === 'memory'
    ? 'Everyone in this conversation can hear your recording and read its postcard.'
    : 'Each person hears only the part meant for them.';

/** On a board nobody is told who has recorded. */
export const memberStatus = (m: Member, type: ConversationType) =>
  !m.joined ? 'Not joined yet' : type !== 'memory' ? 'Joined' : { not_recorded: 'Not recorded', recording: 'Recording', processing: 'Processing', ready: 'Postcard ready', saved: 'Story saved', failed: 'Failed' }[m.status];

const STATUS: Record<string, string> = { recording: 'Recording', processing: 'Processing', ready: 'Ready' };
export const conversationStatus = (c: Conversation) => (c.locked ? 'Log in' : c.type === 'memory' ? STATUS[c.status] ?? c.status : typeLabel(c.type));

/** Links can be read only once, when they are made. They stay here until the page is reloaded. */
const links = new Map<string, JoinLink>();
export const rememberLink = (link: JoinLink) => { links.set(link.member_id, link); };
export const linkFor = (memberId: string) => links.get(memberId);
