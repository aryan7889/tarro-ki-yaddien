import { Check, Copy, Link2, MessageCircle } from 'lucide-react';
import { useRef, useState } from 'react';
import { api, messageOf, type Conversation, type Member } from '../api';
import { Portrait } from '../components/Portrait';
import { face, linkFor, rememberLink } from './people';

/** The host's list of private links, one per person. */
export function Invites({ conversation }: { conversation: Conversation }) {
  return (
    <section className="invites" aria-labelledby="invites-title">
      <div className="deck-head"><h2 id="invites-title">Private links</h2></div>
      <p className="hint">Send each person their own link. {conversation.type === 'work' ? 'They choose their own password when they first open it. After that the link alone opens nothing.' : 'Whoever opens it joins as that person.'}</p>
      <ul>{conversation.members.map((m) => <Invite key={m.id} member={m} mine={m.id === conversation.me} work={conversation.type === 'work'} title={conversation.title} />)}</ul>
    </section>
  );
}

function Invite({ member, mine, work, title }: { member: Member; mine: boolean; work: boolean; title: string }) {
  const [link, setLink] = useState(() => linkFor(member.id));
  const [copied, setCopied] = useState(false);
  const [problem, setProblem] = useState('');
  const box = useRef<HTMLInputElement>(null);
  const { name } = member.person;

  const make = async (forget = false) => {
    setProblem('');
    try { const made = await api.newLink(member.id, forget); rememberLink(made); setLink(made); } catch (e) { setProblem(messageOf(e)); }
  };
  const copy = async () => {
    // Browsers allow the clipboard only on secure pages. Elsewhere the older way still works.
    box.current!.select();
    const done = await (navigator.clipboard?.writeText(link!.url).then(() => true, () => false) ?? document.execCommand('copy'));
    setProblem(done ? '' : 'Copying is blocked here. The link is selected, so you can copy it yourself.');
    setCopied(done);
    if (done) setTimeout(() => setCopied(false), 2000);
  };

  return (
    <li>
      <span className="picker-face"><Portrait person={face(member.person)} /></span>
      <div className="invite-main">
        <strong>{mine ? `${name} (you)` : name}</strong>
        {link
          ? <input ref={box} readOnly value={link.url} aria-label={`Link for ${name}`} onFocus={(e) => e.target.select()} />
          : <span>{mine ? 'To use another phone or computer as you' : member.joined ? 'Already joined' : 'A new link replaces the one sent before'}</span>}
        {problem && <span role="alert">{problem}</span>}
      </div>
      {link ? (
        <div className="invite-actions">
          {!mine && (
            <a className="btn small" target="_blank" rel="noreferrer" aria-label={`Send to ${name} on WhatsApp`}
              href={`https://wa.me/?text=${encodeURIComponent(`${name}, this is your private link to “${title}” on Do Yaadein. Please don’t forward it.\n${link.url}`)}`}>
              <MessageCircle size={16} aria-hidden="true" /> WhatsApp
            </a>
          )}
          <button type="button" className="btn small" aria-label={`Copy the link for ${name}`} onClick={() => void copy()}>
            {copied ? <Check size={16} aria-hidden="true" /> : <Copy size={16} aria-hidden="true" />} {copied ? 'Copied' : 'Copy'}
          </button>
        </div>
      ) : (
        <div className="invite-actions">
          {work && !mine && member.joined && <button type="button" className="btn small" aria-label={`Reset the password of ${name}`} title="They are logged out and choose a new password with a new link" onClick={() => void make(true)}>Reset password</button>}
          <button type="button" className="btn small" aria-label={`New link for ${name}`} onClick={() => void make()}><Link2 size={16} aria-hidden="true" /> New link</button>
        </div>
      )}
    </li>
  );
}
