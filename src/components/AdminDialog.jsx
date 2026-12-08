import React, { useId, useRef } from 'react';
import { X } from 'lucide-react';
import { useModalSurface } from './AdminOverlay.jsx';

/** Shared modal: keyboard containment, scroll lock, close prevention while saving. */
export default function AdminDialog({ title, onClose, busy = false, children }) {
  const id = useId();
  const panel = useRef(null);
  useModalSurface(panel, onClose, busy);
  return <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
    <section ref={panel} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby={id} aria-busy={busy} className="xui-dialog w-full max-w-lg overflow-y-auto rounded-xl border border-slate-700/70 bg-[#101824] shadow-2xl outline-none">
      <div className="xui-card-heading"><h3 id={id}>{title}</h3><button type="button" onClick={onClose} disabled={busy} aria-label="Cerrar ventana" className="xui-icon-btn"><X size={16} /></button></div>
      <div className="p-5">{children}</div>
    </section>
  </div>;
}
