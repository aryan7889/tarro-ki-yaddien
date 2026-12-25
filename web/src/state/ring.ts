/** The ring has no first or last place: place 7 of 5 photos shows photo 2. */
export const photoAt = (place: number, count: number) => ((place % count) + count) % count;

/** The place showing this photo that takes the shortest turn from here. */
export function nearestPlace(from: number, index: number, count: number) {
  const ahead = photoAt(index - from, count);
  return from + (ahead > count / 2 ? ahead - count : ahead);
}

/** Where a drag ends: the nearest photo, but a clear flick always turns at least one. */
export function placeAfterDrag(from: number, dx: number, width: number) {
  return from + (Math.round(-dx / width) || (Math.abs(dx) > 30 ? -Math.sign(dx) : 0));
}
