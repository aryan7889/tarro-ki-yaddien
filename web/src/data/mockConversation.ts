import type { ScriptLine } from '../engine/mockEngine.ts';
import { ASSISTANT_ID, type ConversationState } from '../state/types.ts';
import houseboat from './media/houseboat.svg';
import station from './media/station.svg';
import teaHills from './media/tea-hills.svg';

/** Sample session. Everything here is invented for the demo. */
export const initialConversation: ConversationState = {
  title: 'Kerala trip, first plan',
  status: 'ready',
  muted: false,
  assistant: 'idle',
  activeSpeakerId: null,
  live: null,
  segments: [],
  problem: null,
  participants: [
    { id: 'meera', name: 'Meera', connected: true, portrait: 0 },
    { id: 'kabir', name: 'Kabir', connected: true, portrait: 1 },
    { id: 'ananya', name: 'Ananya', connected: true, portrait: 2 },
    { id: 'dev', name: 'Dev', connected: false, portrait: 3 },
  ],
  media: [
    { id: 'm1', url: teaHills, name: 'tea-hills.svg', description: 'Tea hills above Munnar', addedAtMs: null, segmentId: 'l2' },
    { id: 'm2', url: houseboat, name: 'houseboat.svg', description: 'Houseboat at Alleppey', addedAtMs: null, segmentId: 'l4' },
    { id: 'm3', url: station, name: 'station.svg', description: 'Early train platform', addedAtMs: null, segmentId: null },
  ],
};

export const mockScript: ScriptLine[] = [
  { id: 'l1', speakerId: 'meera', gap: 700, text: 'Okay, so we have four days. I really want us to slow down this time, not tick off ten places.' },
  { id: 'l2', speakerId: 'kabir', text: 'Agreed. Two nights in Munnar, up in the tea hills, and then we come down to the water.', misheard: { word: 'Munnar,', as: 'manner,' } },
  { id: 'l3', speakerId: 'ananya', text: 'My aunt says the Allure station is closest, so we could take the early train.', uncertain: ['Allure'] },
  { id: 'l4', speakerId: 'meera', text: 'And one night on a houseboat. I shared a photo of the one my parents stayed on.' },
  { id: 'l5', speakerId: ASSISTANT_ID, text: 'I have two nights in the hills and one on the houseboat. Where would you like to spend the last evening?' },
  { id: 'l6', speakerId: 'kabir', gap: 1500, text: 'Fort Kochi. We walk by the sea, eat too much, and fly home the next morning.' },
  { id: 'l7', speakerId: 'ananya', text: 'Perfect. I will look at train times tonight if someone else handles the houseboat.' },
  { id: 'l8', speakerId: 'meera', text: 'I can call them tomorrow. Let us keep the budget under twenty thousand each.' },
  { id: 'l9', speakerId: ASSISTANT_ID, text: 'Noted. Ananya has the trains, Meera has the houseboat, and the budget is twenty thousand each.' },
];
