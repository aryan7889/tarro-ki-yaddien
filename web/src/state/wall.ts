/**
 * Which photo stands out after the wall changed. New photos never move someone away from the one they look at.
 * If that photo was removed, the one that took its place is chosen. A first look starts in the middle.
 */
export function chosenAfter(before: string[], now: string[], chosen: string | null): string | null {
  if (chosen && now.includes(chosen)) return chosen;
  if (!now.length) return null;
  const was = chosen ? before.indexOf(chosen) : -1;
  if (was < 0) return now[Math.floor((now.length - 1) / 2)]!;
  const left = new Set(now);
  return before.slice(was + 1).find((id) => left.has(id)) ?? before.slice(0, was).reverse().find((id) => left.has(id)) ?? now.at(-1)!;
}
