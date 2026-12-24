import { ArrowRight } from 'lucide-react';
import { CONVERSATION, Link } from '../router';

/** The one way into the studio. `plain` leaves out the arrow where space is tight. */
export function StartLink({ plain = false }: { plain?: boolean }) {
  return (
    <Link className={plain ? 'btn primary' : 'btn primary go'} href={CONVERSATION}>
      Start Conversation{!plain && <i><ArrowRight aria-hidden="true" /></i>}
    </Link>
  );
}
