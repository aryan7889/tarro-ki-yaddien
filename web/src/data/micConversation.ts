import type { ConversationState } from '../state/types.ts';

/** An empty room for a real recording: just whoever is at the microphone. */
export const micConversation: ConversationState = {
  title: 'New conversation',
  status: 'ready',
  muted: false,
  assistant: 'idle',
  activeSpeakerId: null,
  live: null,
  segments: [],
  problem: null,
  participants: [{ id: 'you', name: 'You', connected: true, portrait: 4 }],
  media: [],
};

export const LANGUAGES = [
  ['en-IN', 'English (India)'], ['en-US', 'English (US)'], ['en-GB', 'English (UK)'],
  ['hi-IN', 'Hindi'], ['bn-IN', 'Bengali'], ['gu-IN', 'Gujarati'], ['kn-IN', 'Kannada'],
  ['ml-IN', 'Malayalam'], ['mr-IN', 'Marathi'], ['pa-Guru-IN', 'Punjabi'], ['ta-IN', 'Tamil'],
  ['te-IN', 'Telugu'], ['ur-IN', 'Urdu'],
] as const;
