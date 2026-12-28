import type { ReactNode } from 'react';
import { X } from 'lucide-react';
import { Button } from '.';
import { useModalDialog } from './useModalDialog';

/** A window over the page for detail that needs room. Escape and the close button close it. */
export default function WideDialog({
  title,
  className = '',
  onClose,
  children,
}: {
  title: string;
  className?: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const ref = useModalDialog();
  return (
    <dialog
      ref={ref}
      className={`firmware-dialog wide-dialog ${className}`.trim()}
      aria-label={title}
      onCancel={event => {
        event.preventDefault();
        onClose();
      }}
    >
      <header className="wide-dialog__head">
        <h2>{title}</h2>
        <Button variant="ghost" size="icon" aria-label="Close" title="Close (Esc)" autoFocus onClick={onClose}>
          <X size={18} />
        </Button>
      </header>
      <div className="wide-dialog__body">{children}</div>
    </dialog>
  );
}
