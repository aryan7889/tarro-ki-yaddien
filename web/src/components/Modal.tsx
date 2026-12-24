import { useEffect, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

interface Props {
  label: string;
  className?: string;
  onClose(): void;
  children: ReactNode;
}

/**
 * Native dialog: focus trapping, Escape and focus return come from the browser.
 * It sits directly in the body, so a form inside it is never nested in the page's form.
 * Mark the field to start in with `data-autofocus`; otherwise the browser picks the first control.
 */
export function Modal({ label, className = '', onClose, children }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    if (!dialog.open) dialog.showModal();
    dialog.querySelector<HTMLElement>('[data-autofocus]')?.focus();
    return () => dialog.close();
  }, []);
  return createPortal(
    <dialog
      ref={ref}
      aria-label={label}
      className={`modal ${className}`}
      // Closing a file chooser also sends "cancel", from the file field.
      onCancel={(e) => { if (e.target !== ref.current) return; e.preventDefault(); onClose(); }}
      onClick={(e) => { if (e.target === ref.current) onClose(); }}
    >
      <div className="modal-body">{children}</div>
    </dialog>,
    document.body,
  );
}
