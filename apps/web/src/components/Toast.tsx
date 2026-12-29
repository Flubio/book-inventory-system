import type { ReactNode } from 'react';

/** A non-blocking offer in the corner: the user can keep typing and answer whenever they like. */
export function Toast({
  children,
  action,
  onAction,
  onDismiss,
}: {
  children: ReactNode;
  action: string;
  onAction: () => void;
  onDismiss: () => void;
}) {
  return (
    <div className="toast" role="status">
      <div>{children}</div>
      <div className="row">
        <button type="button" onClick={onAction}>
          {action}
        </button>
        <button type="button" className="quiet" onClick={onDismiss}>
          Dismiss
        </button>
      </div>
    </div>
  );
}
