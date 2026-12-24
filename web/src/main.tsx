import '@fontsource-variable/hanken-grotesk';
import '@fontsource-variable/red-hat-display';
import { lazy, StrictMode, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import { CONVERSATION, usePath } from './router';
import './styles/tokens.css';
import './styles/studio.css';
import './styles/controls.css';

const App = lazy(() => import('./App').then((m) => ({ default: m.App })));
const LandingPage = lazy(() => import('./landing/LandingPage').then((m) => ({ default: m.LandingPage })));

function Screens() {
  const path = usePath().replace(/\/+$/, '');
  return <Suspense>{path === CONVERSATION ? <App /> : <LandingPage />}</Suspense>;
}

createRoot(document.getElementById('root')!).render(<StrictMode><Screens /></StrictMode>);
