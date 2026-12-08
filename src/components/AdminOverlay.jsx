import React, { useEffect, useId, useRef } from 'react';

// Shared behaviour for existing editors: preserve their content/API handlers,
// but make focus, Escape and scroll-lock consistent across all admin modules.
const stack = [];
let savedOverflow = '';
export function useModalSurface(ref, onClose, busy = false) {
  const state = useRef({ onClose, busy });
  const token = useRef(Symbol('dialog'));
  state.current = { onClose, busy };
  useEffect(() => {
    const marker = token.current;
    const previous = document.activeElement;
    if (!stack.length) { savedOverflow = document.body.style.overflow; document.body.style.overflow = 'hidden'; }
    stack.push(marker);
    ref.current?.focus();
    const keydown = (event) => {
      if (stack.at(-1) !== marker) return;
      if (event.key === 'Escape' && !state.current.busy) { event.preventDefault(); state.current.onClose?.(); }
      if (event.key !== 'Tab') return;
      const controls = [...(ref.current?.querySelectorAll('button:not(:disabled), input:not(:disabled):not([type="hidden"]), select:not(:disabled), textarea:not(:disabled), a[href], [tabindex="0"]') || [])]
        .filter((element) => !element.closest('[hidden], [aria-hidden="true"]') && window.getComputedStyle(element).display !== 'none');
      const first = controls[0]; const last = controls.at(-1);
      if (!controls.length) { event.preventDefault(); return; }
      const outside = !ref.current?.contains(document.activeElement) || document.activeElement === ref.current;
      if (event.shiftKey && (document.activeElement === first || outside)) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && (document.activeElement === last || outside)) { event.preventDefault(); first.focus(); }
    };
    document.addEventListener('keydown', keydown);
    return () => {
      const index = stack.indexOf(marker);
      if (index !== -1) stack.splice(index, 1);
      if (!stack.length) document.body.style.overflow = savedOverflow;
      document.removeEventListener('keydown', keydown);
      if (previous?.isConnected) previous.focus();
    };
  }, [ref]);
}
export default function AdminOverlay({ onClose, busy = false, children, className = '', ...props }) {
  const panel = useRef(null);
  const id = useId();
  const [labelled, setLabelled] = React.useState(false);
  useModalSurface(panel, onClose, busy);
  useEffect(() => {
    const heading = panel.current?.querySelector('h1, h2, h3, h4');
    if (heading) { if (!heading.id) heading.id = id; setLabelled(heading.id); }
  }, [id]);
  return <div {...props} ref={panel} tabIndex={-1} role="dialog" aria-modal="true" aria-busy={busy}
    aria-labelledby={labelled || undefined} aria-label={labelled ? undefined : 'Ventana de administración'}
    className={`xui-modal-overlay ${className}`}>{children}</div>;
}
