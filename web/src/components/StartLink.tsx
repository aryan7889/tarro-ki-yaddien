import { ArrowRight } from 'lucide-react';
import { NEW, Link } from '../router';

/** The one way to start a conversation. `plain` leaves out the arrow where space is tight. */
export function StartLink({ plain = false }: { plain?: boolean }) {
  return (
    <Link className={plain ? 'btn primary' : 'btn primary go'} href={NEW}>
      Start Conversation{!plain && <i><ArrowRight aria-hidden="true" /></i>}
    </Link>
  );
}
