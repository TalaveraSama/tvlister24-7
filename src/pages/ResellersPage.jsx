import React, { useEffect, useRef, useState } from 'react';
import { UserCheck, Plus, Coins, Package, Trash2, Search, RefreshCw, History } from 'lucide-react';
import { apiFetch } from '../lib/api.js';
import { paginateRows } from '../lib/tablePaging.js';
import { Pager } from '../components/StreamsSkin.jsx';
import { PageHeading, SummaryStrip } from '../components/AdminWorkspace.jsx';
import AdminDialog from '../components/AdminDialog.jsx';

const newAccount = () => ({ username: '', password: '', credits: 25, email: '', notes: '', role: 'reseller' });
const newPackage = () => ({ name: '', duration_days: 30, cost_credits: 1, max_connections: 2, is_trial: false });
function Field({ label, children }) { return <label className="block"><span className="xui-field-label">{label}</span>{children}</label>; }

export default function ResellersPage() {
  const [resellers, setResellers] = useState([]);
  const [logs, setLogs] = useState([]);
  const [packages, setPackages] = useState([]);
  const [view, setView] = useState('accounts');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [dialog, setDialog] = useState(null);
  const [form, setForm] = useState(newAccount);
  const [pkgForm, setPkgForm] = useState(newPackage);
  const [delta, setDelta] = useState(10);
  const [reason, setReason] = useState('Recarga de créditos');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [dialogError, setDialogError] = useState('');
  const [notice, setNotice] = useState('');
  const [deleting, setDeleting] = useState(null);
  const pending = useRef(false);
  const mounted = useRef(true);

  const loadAll = async () => {
    const [data, plans] = await Promise.all([apiFetch('/api/resellers'), apiFetch('/api/packages')]);
    if (!mounted.current) return;
    setResellers(data.resellers || []); setLogs(data.logs || []); setPackages(plans || []);
  };
  const refresh = async () => {
    setLoading(true); setError('');
    try { await loadAll(); } catch (err) { if (mounted.current) setError(err.message || 'No se pudo cargar el área de resellers.'); }
    finally { if (mounted.current) setLoading(false); }
  };
  useEffect(() => { mounted.current = true; refresh(); return () => { mounted.current = false; }; }, []);

  // A successful POST is never reported as failed merely because refresh failed:
  // this prevents users repeating a credit adjustment that was already applied.
  const mutate = async (action, message, modal = false) => {
    if (pending.current) return;
    pending.current = true; setBusy(true); setError(''); setDialogError(''); setNotice('');
    try {
      await action();
      if (!mounted.current) return;
      setDialog(null); setDeleting(null); setNotice(message);
      try { await loadAll(); } catch { if (mounted.current) setError('Operación aplicada, pero no se pudo actualizar la lista. Pulsa Actualizar; no repitas la operación.'); }
    } catch (err) {
      if (mounted.current) (modal ? setDialogError : setError)(err.message || 'No se pudo completar la operación.');
    } finally { pending.current = false; if (mounted.current) setBusy(false); }
  };
  const open = (next) => { setDialogError(''); setDialog(next); };
  const switchView = (next) => { setView(next); setPage(1); setQuery(''); };
  const q = query.trim().toLocaleLowerCase();
  const source = view === 'accounts' ? resellers : view === 'packages' ? packages : logs;
  const filtered = source.filter((item) => [item.username, item.email, item.notes, item.name, item.reseller_username, item.reason].some((value) => String(value || '').toLocaleLowerCase().includes(q)));
  const paged = paginateRows(filtered, page, pageSize);
  const count = resellers.filter((item) => item.role === 'reseller').length;

  return <div className="xui-workspace space-y-5">
    <PageHeading eyebrow="Clientes / Distribución comercial" title="Resellers y paquetes" description="Gestiona cuentas comerciales, planes de suscripción y movimientos de créditos."
      actions={<><button type="button" className="xui-btn" disabled={busy || loading} onClick={refresh}><RefreshCw size={14} />Actualizar</button><button type="button" className="xui-btn xui-btn-primary" disabled={busy || loading} onClick={() => { if (view === 'packages') { setPkgForm(newPackage()); open({ type: 'package' }); } else { setForm(newAccount()); open({ type: 'account' }); } }}><Plus size={14} />{view === 'packages' ? 'Crear paquete' : 'Crear reseller'}</button></>}>
      <SummaryStrip items={[{ label: 'Resellers', value: count }, { label: 'Paquetes disponibles', value: packages.length }, { label: 'Créditos de resellers', value: resellers.filter((item) => item.role === 'reseller').reduce((sum, item) => sum + (Number(item.credits) || 0), 0), tone: 'success' }]} />
    </PageHeading>
    <div className="xui-section-switch" aria-label="Secciones de resellers">{[{ id: 'accounts', label: 'Cuentas', icon: UserCheck }, { id: 'packages', label: 'Paquetes', icon: Package }, { id: 'logs', label: 'Movimientos', icon: History }].map(({ id, label, icon: Icon }) => <button type="button" key={id} aria-pressed={view === id} disabled={busy} onClick={() => switchView(id)}><Icon size={15} />{label}</button>)}</div>
    {error && <p role="alert" className="xui-message xui-message-error">{error}</p>}
    {notice && <p role="status" className="xui-message">{notice}</p>}
    <section className="xui-card overflow-hidden" aria-busy={loading}>
      <div className="xui-card-heading"><h3>{view === 'accounts' ? 'Directorio de cuentas' : view === 'packages' ? 'Planes de suscripción' : 'Historial de créditos'} <span className="xui-count ml-2">{filtered.length}</span></h3><label className="xui-search w-full sm:w-72"><Search size={14} /><input value={query} onChange={(event) => { setQuery(event.target.value); setPage(1); }} aria-label="Buscar en resellers" placeholder={view === 'logs' ? 'Buscar cuenta o motivo…' : 'Buscar nombre, correo o notas…'} /></label></div>
      <div className="overflow-x-auto"><table className="xui-data-table w-full min-w-[650px] text-left text-xs"><caption className="sr-only">{view === 'accounts' ? 'Cuentas de administradores y resellers' : view === 'packages' ? 'Paquetes de suscripción disponibles' : 'Registro de ajustes de créditos'}</caption>
        <thead><tr>{(view === 'accounts' ? ['Cuenta', 'Rol', 'Créditos', 'Líneas', 'Acciones'] : view === 'packages' ? ['Paquete', 'Duración', 'Costo', 'Conexiones', 'Acciones'] : ['Cuenta', 'Motivo', 'Ajuste', 'Saldo posterior', 'Fecha']).map((label) => <th scope="col" key={label} className={label === 'Acciones' ? 'text-right' : ''}>{label}</th>)}</tr></thead>
        <tbody>{loading ? <tr><td colSpan={5} className="py-10 text-center text-slate-500">Cargando datos…</td></tr> : !paged.rows.length ? <tr><td colSpan={5} className="py-10 text-center text-slate-500">{q ? 'Sin coincidencias para esta búsqueda.' : 'Todavía no hay registros en esta sección.'}</td></tr> : paged.rows.map((item) => <tr key={item.id}>
          {view === 'accounts' ? <><td><p className="font-medium text-slate-100">{item.username}</p><p className="mt-1 text-[10px] text-slate-500">{item.email || item.notes || 'Sin información adicional'}</p></td><td><span className="xui-count">{item.role === 'admin' ? 'Administrador' : 'Reseller'}</span></td><td className="font-mono text-emerald-300">{item.role === 'admin' ? 'Ilimitados' : item.credits}</td><td className="font-mono text-slate-400">{item.line_count ?? 0}</td><td><div className="flex justify-end gap-2">{item.role === 'reseller' && <button type="button" className="xui-btn" disabled={busy} onClick={() => { setDelta(10); setReason('Recarga de créditos'); open({ type: 'credits', account: item }); }}><Coins size={13} />Créditos</button>}{item.role !== 'admin' && <button type="button" className="xui-icon-btn text-rose-300" disabled={busy} aria-label={`Eliminar cuenta ${item.username}`} onClick={() => { setError(''); setDeleting({ type: 'account', id: item.id, name: item.username }); }}><Trash2 size={14} /></button>}</div></td></> : view === 'packages' ? <><td><p className="font-medium text-slate-100">{item.name}</p>{Boolean(item.is_trial) && <span className="xui-count mt-1">Prueba</span>}</td><td>{item.duration_days} días</td><td className="font-mono text-amber-300">{item.cost_credits}</td><td>{item.max_connections}</td><td className="text-right"><button type="button" className="xui-icon-btn text-rose-300" disabled={busy} aria-label={`Eliminar paquete ${item.name}`} onClick={() => { setError(''); setDeleting({ type: 'package', id: item.id, name: item.name }); }}><Trash2 size={14} /></button></td></> : <><td className="font-medium text-slate-200">{item.reseller_username || 'Cuenta eliminada'}</td><td className="max-w-xs break-words text-slate-400">{item.reason || 'Sin motivo'}</td><td className={`font-mono ${Number(item.delta) >= 0 ? 'text-emerald-300' : 'text-rose-300'}`}>{Number(item.delta) >= 0 ? '+' : ''}{item.delta}</td><td className="font-mono">{item.balance_after}</td><td className="text-slate-500">{item.created_at || '—'}</td></>}
        </tr>)}</tbody>
      </table></div>
      <Pager page={paged.page} pageSize={paged.pageSize} total={filtered.length} onPage={setPage} onPageSize={(size) => { setPageSize(size); setPage(1); }} itemLabel="registros" />
      {view === 'logs' && <p className="border-t border-white/5 px-4 py-3 text-[10px] text-slate-500">Se muestran los últimos 30 movimientos devueltos por el servidor.</p>}
    </section>
    {dialog && <AdminDialog busy={busy} title={dialog.type === 'account' ? 'Crear cuenta reseller' : dialog.type === 'package' ? 'Crear paquete de suscripción' : `Ajustar créditos · ${dialog.account.username}`} onClose={() => setDialog(null)}>
      {dialogError && <p role="alert" className="xui-message xui-message-error mb-4">{dialogError}</p>}
      <form onSubmit={(event) => {
        event.preventDefault();
        if (dialog.type === 'credits') {
          if (!Number.isFinite(Number(delta)) || Number(delta) === 0 || !reason.trim()) { setDialogError('Indica una cantidad distinta de cero y el motivo del ajuste.'); return; }
          mutate(() => apiFetch(`/api/resellers/${dialog.account.id}/credits`, { method: 'POST', body: JSON.stringify({ delta: Number(delta), reason: reason.trim() }) }), 'Ajuste de créditos aplicado.', true);
        } else if (dialog.type === 'account') {
          if (!form.username.trim()) { setDialogError('El usuario no puede estar vacío.'); return; }
          mutate(() => apiFetch('/api/resellers', { method: 'POST', body: JSON.stringify({ ...form, username: form.username.trim() }) }), 'Cuenta reseller creada.', true);
        } else {
          if (!pkgForm.name.trim()) { setDialogError('El nombre del paquete no puede estar vacío.'); return; }
          mutate(() => apiFetch('/api/packages', { method: 'POST', body: JSON.stringify({ ...pkgForm, name: pkgForm.name.trim() }) }), 'Paquete creado.', true);
        }
      }}>
        <fieldset disabled={busy} className="space-y-4">
          {dialog.type === 'account' ? <><Field label="Usuario"><input className="xui-input w-full" required autoComplete="off" value={form.username} onChange={(event) => setForm({ ...form, username: event.target.value })} /></Field><Field label="Contraseña"><input className="xui-input w-full" type="password" required autoComplete="new-password" value={form.password} onChange={(event) => setForm({ ...form, password: event.target.value })} /></Field><div className="grid gap-4 sm:grid-cols-2"><Field label="Créditos iniciales"><input className="xui-input w-full" type="number" min="0" step="1" required value={form.credits} onChange={(event) => setForm({ ...form, credits: Number(event.target.value) })} /></Field><Field label="Correo (opcional)"><input className="xui-input w-full" type="email" value={form.email} onChange={(event) => setForm({ ...form, email: event.target.value })} /></Field></div><Field label="Notas / zona"><input className="xui-input w-full" value={form.notes} onChange={(event) => setForm({ ...form, notes: event.target.value })} /></Field></> : dialog.type === 'package' ? <><Field label="Nombre del paquete"><input className="xui-input w-full" required value={pkgForm.name} onChange={(event) => setPkgForm({ ...pkgForm, name: event.target.value })} /></Field><div className="grid gap-4 sm:grid-cols-3">{[{ key: 'duration_days', label: 'Duración (días)', min: 1 }, { key: 'cost_credits', label: 'Costo en créditos', min: 0 }, { key: 'max_connections', label: 'Conexiones', min: 1 }].map(({ key, label, min }) => <Field key={key} label={label}><input type="number" min={min} step="1" className="xui-input w-full" required value={pkgForm[key]} onChange={(event) => setPkgForm({ ...pkgForm, [key]: Number(event.target.value) })} /></Field>)}</div><label className="xui-check-item"><input type="checkbox" checked={pkgForm.is_trial} onChange={(event) => setPkgForm({ ...pkgForm, is_trial: event.target.checked })} />Paquete de prueba</label></> : <><p className="rounded-lg border border-white/5 p-3 text-xs text-slate-400">Saldo actual: <strong className="text-emerald-300">{dialog.account.credits}</strong>. Usa un valor negativo para descontar créditos.</p><Field label="Cantidad del ajuste"><input type="number" step="1" className="xui-input w-full" required value={delta} onChange={(event) => setDelta(event.target.value)} /></Field><Field label="Motivo del movimiento"><input className="xui-input w-full" required value={reason} onChange={(event) => setReason(event.target.value)} /></Field></>}
          <div className="flex justify-end gap-2 border-t border-white/5 pt-4"><button type="button" className="xui-btn" onClick={() => setDialog(null)}>Cancelar</button><button type="submit" className="xui-btn xui-btn-primary">{busy ? 'Guardando…' : dialog.type === 'credits' ? 'Aplicar ajuste' : 'Guardar'}</button></div>
        </fieldset>
      </form>
    </AdminDialog>}
    {deleting && <AdminDialog busy={busy} title={`Eliminar ${deleting.type === 'account' ? 'cuenta' : 'paquete'}`} onClose={() => { setDeleting(null); setDialogError(''); }}>
      {error && <p role="alert" className="xui-message xui-message-error mb-4">{error}</p>}
      <p className="text-sm leading-6 text-slate-300">¿Quieres eliminar <strong>{deleting.name}</strong>? Esta acción no se puede deshacer.</p><div className="mt-5 flex justify-end gap-2"><button type="button" disabled={busy} className="xui-btn" onClick={() => setDeleting(null)}>Cancelar</button><button type="button" disabled={busy} className="xui-btn border-rose-500/40 text-rose-300" onClick={() => mutate(() => apiFetch(deleting.type === 'account' ? `/api/resellers/${deleting.id}` : `/api/packages/${deleting.id}`, { method: 'DELETE' }), 'Registro eliminado.')}><Trash2 size={14} />{busy ? 'Eliminando…' : 'Confirmar eliminación'}</button></div>
    </AdminDialog>}
  </div>;
}
