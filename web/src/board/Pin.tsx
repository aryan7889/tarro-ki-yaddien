/** A pushpin, seen a little from above, with its shadow on the paper. */
export const Pin = ({ tint }: { tint: number }) => (
  <svg className="mb-pin" data-tint={tint} viewBox="0 0 40 46" aria-hidden="true">
    <ellipse className="mb-pin-shadow" cx="25" cy="38" rx="12" ry="4.5" transform="rotate(24 25 38)" />
    <path className="mb-pin-needle" d="M19 28l1.5 10" />
    <ellipse className="mb-pin-low" cx="19" cy="27" rx="10.5" ry="6" />
    <path className="mb-pin-neck" d="M13.5 13l-1 12c2 3.5 11 3.5 13 0l-1-12z" />
    <ellipse className="mb-pin-top" cx="19" cy="11.5" rx="11.5" ry="8" />
    <ellipse className="mb-pin-light" cx="15" cy="8.5" rx="4.5" ry="2.4" transform="rotate(-24 15 8.5)" />
  </svg>
);
