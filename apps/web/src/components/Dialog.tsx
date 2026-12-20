import { useEffect, useId, useRef, type ReactNode } from 'react';
import { X } from 'lucide-react';

/**
 * Modal window on the native <dialog>: the browser keeps the focus inside, closes it with
 * Échap and gives the focus back to the button that opened it. The focus starts on the first
 * field, or on the element marked data-autofocus.
 */
export function Dialog({
  title,
  description,
  onClose,
  children,
  wide = false,
}: {
  title: string;
  description?: ReactNode;
  onClose: () => void;
  children: ReactNode;
  wide?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const descId = useId();

  useEffect(() => {
    const dialog = ref.current;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (dialog && !dialog.open) dialog.showModal();
    // Start on the first field, or on the button marked data-autofocus (« Annuler » for a confirmation).
    // A read-only field (a code given automatically) is skipped.
    (
      dialog?.querySelector<HTMLElement>('[data-autofocus]') ??
      dialog?.querySelector<HTMLElement>('form input:not([type=hidden]):not([readonly]), form select')
    )?.focus();
    return () => {
      dialog?.close();
      // React removes the element before this runs, so the browser cannot give the focus back itself.
      if (opener?.isConnected) opener.focus();
    };
  }, []);

  return (
    <dialog
      ref={ref}
      className={`dialog${wide ? ' wide' : ''}`}
      aria-labelledby={titleId}
      aria-describedby={description ? descId : undefined}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <div className="dialog-head">
        <h2 id={titleId}>{title}</h2>
        <button type="button" className="icon-button" onClick={onClose} aria-label="Fermer">
          <X className="icon" aria-hidden="true" />
        </button>
      </div>
      {description && (
        <p id={descId} className="dialog-desc">
          {description}
        </p>
      )}
      {children}
    </dialog>
  );
}
