import { List } from 'lucide-react';
import type { ReactNode } from 'react';
import { Brand } from '../components/Brand';
import { CONVERSATIONS, Link } from '../router';
import './pages.css';

/** The frame of the plain screens: the studio's room with the same header. */
export function Page({ title, action, children }: { title?: string; action?: ReactNode; children: ReactNode }) {
  return (
    <div className="page">
      <header className="header"><Brand />{title && <h1>{title}</h1>}{action && <div className="page-action">{action}</div>}</header>
      {children}
    </div>
  );
}

/** The way to your conversations and boards. The front screen stays as designed, so it is offered inside the app. */
export function ListLink() {
  return <Link className="btn small list-link" href={CONVERSATIONS} aria-label="Your conversations"><List size={16} aria-hidden="true" /><span>Your conversations</span></Link>;
}

/** One message in the middle of the screen, for loading problems and dead links. */
export function Message({ title, children }: { title: string; children: ReactNode }) {
  return <Page><main className="page-message"><h2>{title}</h2>{children}</main></Page>;
}
