import React, { Suspense } from 'react';
import { AlertTriangle, LoaderCircle, RefreshCw } from 'lucide-react';

class PageErrorBoundary extends React.Component {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() {
    if (!this.state.failed) return this.props.children;
    return <section role="alert" className="xui-card p-8 text-center">
      <AlertTriangle size={26} className="mx-auto mb-4 text-amber-300" />
      <h2 className="text-base font-semibold text-white">No se pudo abrir esta sección</h2>
      <p className="mx-auto mt-2 max-w-md text-xs leading-6 text-slate-400">La conexión puede haberse interrumpido o la aplicación puede haberse actualizado. Prueba otra sección o recarga el panel.</p>
      <button type="button" className="xui-btn mt-5" onClick={() => window.location.reload()}><RefreshCw size={14} />Recargar panel</button>
    </section>;
  }
}
export default function PageBoundary({ children }) {
  return <PageErrorBoundary><Suspense fallback={<div role="status" className="xui-card flex items-center justify-center gap-3 p-12 text-xs text-slate-400"><LoaderCircle size={17} className="animate-spin" />Cargando sección…</div>}>{children}</Suspense></PageErrorBoundary>;
}
