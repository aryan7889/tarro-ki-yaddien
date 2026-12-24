import type { ReactNode } from 'react';
import { Brand } from '../components/Brand';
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

/** One message in the middle of the screen, for loading problems and dead links. */
export function Message({ title, children }: { title: string; children: ReactNode }) {
  return <Page><main className="page-message"><h2>{title}</h2>{children}</main></Page>;
}
