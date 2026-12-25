import { useSyncExternalStore, type AnchorHTMLAttributes, type MouseEvent } from 'react';

/** The app has few screens, so this is the whole router. main.tsx says which screen belongs to which path. */
/** The front screen: always the landing page, for everyone. */
export const HOME = '/';
export const CONVERSATIONS = '/conversations';
export const BOARDS = '/boards';
export const NEW = '/new';
export const NEW_BOARD = '/new/board';
export const roomPath = (id: string) => `/c/${id}`;
/** One private card. It opens only for the people the server allows. */
export const cardPath = (id: string) => `/card/${id}`;
/** The studio with its demo script. Nothing links to it. */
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

/** `replace` leaves no way back, for addresses that should not stay in the history. */
export function navigate(to: string, replace = false) {
  if (to === current || (guard && !guard(to))) return;
  if (replace) history.replaceState(null, '', to);
  else history.pushState(null, '', to);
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
