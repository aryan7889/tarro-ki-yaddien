import { useSyncExternalStore, type AnchorHTMLAttributes, type MouseEvent } from 'react';

/** The app has two screens, so this is the whole router. */
export const HOME = '/';
export const CONVERSATION = '/conversation';

/** Returns false to stay. Set by a screen that would lose something. */
type Guard = (to: string) => boolean;
let guard: Guard | null = null;
let current = location.pathname;
const listeners = new Set<() => void>();
const changed = () => { current = location.pathname; listeners.forEach((l) => l()); };

window.addEventListener('popstate', () => {
  if (location.pathname !== current && guard && !guard(location.pathname)) { history.pushState(null, '', current); return; }
  changed();
});

export function setLeaveGuard(next: Guard | null) { guard = next; }

export function navigate(to: string) {
  if (to === current || (guard && !guard(to))) return;
  history.pushState(null, '', to);
  changed();
  scrollTo(0, 0);
}

export const usePath = () => useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, () => current);

/** A real link, so it can be opened in a new tab, that changes screen without a reload. */
export function Link({ href, onClick, ...rest }: AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }) {
  const go = (e: MouseEvent<HTMLAnchorElement>) => {
    onClick?.(e);
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    navigate(href);
  };
  return <a href={href} onClick={go} {...rest} />;
}
