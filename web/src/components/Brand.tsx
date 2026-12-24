import { HOME, Link } from '../router';

/** The logo, in the same place on every screen. It always leads home. */
export function Brand() {
  return (
    <Link className="brand" href={HOME} aria-label="Do Yaadein, home page">
      <svg viewBox="0 0 28 28" aria-hidden="true"><path d="M5 11v6M11 7v14M17 4v20M23 10v8" /></svg>
      <span>Do Yaadein</span>
    </Link>
  );
}
