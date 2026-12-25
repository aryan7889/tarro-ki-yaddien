import type { HighlightProps, Part, VoicePointsProps } from './schema.ts';

const used = (parts: Part[]) => parts.flatMap((p) =>
  p.typeName === 'Highlight' ? [(p as unknown as Part<HighlightProps>).props.pointId]
    : p.typeName === 'VoicePoints' ? (p as unknown as Part<VoicePointsProps>).props.pointIds : []);

/** No point is lost: these were forgotten by the AI and are added at the end. */
export const forgotten = (parts: Part[], pointIds: string[]) => {
  const there = new Set(used(parts));
  return pointIds.filter((id) => !there.has(id));
};
/** Points that appear more than once. */
export const repeated = (parts: Part[]) => { const all = used(parts); return [...new Set(all.filter((id, i) => all.indexOf(id) !== i))]; };
export const unknown = (parts: Part[], pointIds: string[]) => used(parts).filter((id) => !pointIds.includes(id));
