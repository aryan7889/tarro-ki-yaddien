import { Component, type ErrorInfo, type ReactNode } from 'react';

/** What people see instead of an empty page, for example when the app was updated while their page was open. */
export class Broken extends Component<{ children: ReactNode }, { broken: boolean }> {
  override state = { broken: false };
  static getDerivedStateFromError() { return { broken: true }; }
  override componentDidCatch(error: Error, info: ErrorInfo) { console.error('The page stopped.', error, info.componentStack); }
  override render() {
    if (!this.state.broken) return this.props.children;
    return (
      <main className="broken">
        <h1>This page stopped working</h1>
        <p>Nothing that was saved is lost. Open the page again to go on.</p>
        <button type="button" className="btn primary" onClick={() => location.reload()}>Open again</button>
      </main>
    );
  }
}
