import React, { useEffect, useRef, useState } from 'react';
import { Layers, Plus, Trash2, Save, ArrowUp, ArrowDown, Search, RefreshCw, FolderTree, Radio, Tv2, Film } from 'lucide-react';
import { apiFetch } from '../lib/api.js';
import { useUnsavedChanges } from '../lib/useUnsavedChanges.js';
import { PageHeading, SummaryStrip } from '../components/AdminWorkspace.jsx';

const types = { live: 'TV en vivo', channel247: 'Canales 24/7', vod: 'Películas VOD', series: 'Series' };

function ContentSelector({ title, icon: Icon, items, selected, onToggle, field }) {
  const [query, setQuery] = useState('');
  const visible = items.filter((item) => String(item.name || item.title || '').toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()));
  return <section className="xui-content-selector">
    <div className="flex items-center justify-between gap-2 border-b border-white/5 p-3"><h4 className="flex items-center gap-2 text-xs font-medium text-slate-200"><Icon size={14} className="text-emerald-400" />{title}</h4><span className="xui-count">{selected.length} seleccionados</span></div>
    <div className="p-3"><label className="xui-search"><Search size={14} /><input aria-label={`Buscar ${title.toLowerCase()}`} value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Buscar contenido…" /></label></div>
    <div className="h-64 overflow-y-auto px-3 pb-3">
      {visible.map((item) => <label key={item.id} className="xui-check-item"><input type="checkbox" checked={selected.includes(item.id)} onChange={() => onToggle(field, item.id)} /><span className="min-w-0 truncate" title={item.name || item.title}>{item.name || item.title}</span></label>)}
      {!visible.length && <p className="py-8 text-center text-xs text-slate-500">{items.length ? 'Sin coincidencias.' : 'No hay contenido disponible.'}</p>}
    </div>
  </section>;
}

export default function BouquetsPage() {
  const [view, setView] = useState('bouquets');
  const [bouquets, setBouquets] = useState([]);
  const [categories, setCategories] = useState([]);
  const [streams, setStreams] = useState([]);
  const [channels247, setChannels247] = useState([]);
  const [vods, setVods] = useState([]);
  const [selectedBouquet, setSelectedBouquet] = useState(null);
  const [newBouquetName, setNewBouquetName] = useState('');
  const [newCatName, setNewCatName] = useState('');
  const [newCatType, setNewCatType] = useState('live');
  const [query, setQuery] = useState('');
  const [dirty, setDirty] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const mounted = useRef(true);

  const loadAll = async () => {
    const [bq, cats, st, ch, vd] = await Promise.all([
      apiFetch('/api/bouquets'), apiFetch('/api/categories'), apiFetch('/api/streams'),
      apiFetch('/api/channels247'), apiFetch('/api/vod')
    ]);
    if (!mounted.current) return;
    setBouquets(bq); setCategories(cats); setStreams(st); setChannels247(ch); setVods(vd);
    setSelectedBouquet((previous) => bq.find((item) => item.id === previous?.id) || bq[0] || null);
    setDirty(false);
  };

  const refresh = async () => {
    setError(''); setLoading(true);
    try { await loadAll(); } catch (err) { if (mounted.current) setError(err.message || 'No se pudo cargar el servicio.'); }
    finally { if (mounted.current) setLoading(false); }
  };
  useEffect(() => {
    mounted.current = true;
    refresh();
    return () => { mounted.current = false; };
  }, []);
  useUnsavedChanges(dirty);

  const runAction = async (action, message) => {
    if (busy) return;
    setBusy(true); setError(''); setNotice('');
    try { await action(); await loadAll(); if (mounted.current) setNotice(message); }
    catch (err) { if (mounted.current) setError(err.message || 'No se pudo completar la operación.'); }
    finally { if (mounted.current) setBusy(false); }
  };
  const discardAllowed = () => !dirty || window.confirm('Hay cambios sin guardar en el bouquet. ¿Quieres descartarlos?');
  const createBouquet = (event) => {
    event.preventDefault();
    if (!newBouquetName.trim() || !discardAllowed()) return;
    runAction(async () => {
      await apiFetch('/api/bouquets', { method: 'POST', body: JSON.stringify({
        name: newBouquetName.trim(), description: 'Paquete personalizado',
        stream_ids: streams.map((item) => item.id), channel247_ids: channels247.map((item) => item.id), vod_ids: vods.map((item) => item.id)
      }) });
      setNewBouquetName('');
    }, 'Bouquet creado. Incluye el contenido disponible; puedes ajustar su selección.');
  };
  const toggle = (field, id) => {
    if (busy) return;
    setSelectedBouquet((previous) => {
      const values = previous[field] || [];
      return { ...previous, [field]: values.includes(id) ? values.filter((value) => value !== id) : [...values, id] };
    });
    setDirty(true); setNotice('');
  };
  const createCategory = (event) => {
    event.preventDefault();
    if (!newCatName.trim() || !discardAllowed()) return;
    runAction(async () => {
      await apiFetch('/api/categories', { method: 'POST', body: JSON.stringify({ name: newCatName.trim(), type: newCatType }) });
      setNewCatName('');
    }, 'Categoría creada correctamente.');
  };
  const moveCategory = (index, delta) => {
    const copy = [...categories];
    const [item] = copy.splice(index, 1);
    copy.splice(index + delta, 0, item);
    runAction(() => apiFetch('/api/categories/reorder', { method: 'POST', body: JSON.stringify({ orderedIds: copy.map((row) => row.id) }) }), 'Orden de categorías actualizado.');
  };
  const switchView = (next) => {
    if (next === view || !discardAllowed()) return;
    setDirty(false);
    setSelectedBouquet((previous) => bouquets.find((item) => item.id === previous?.id) || null);
    setView(next); setQuery('');
  };
  const normalizedQuery = query.trim().toLocaleLowerCase();
  const visibleBouquets = bouquets.filter((item) => item.name.toLocaleLowerCase().includes(normalizedQuery));
  const visibleCategories = categories.filter((item) => item.name.toLocaleLowerCase().includes(normalizedQuery));

  return <div className="xui-workspace space-y-5">
    <PageHeading eyebrow="Servicio / Organización" title="Bouquets y categorías"
      description="Los bouquets definen qué contenido recibe cada cliente. Las categorías organizan ese contenido en el reproductor."
      actions={<button type="button" className="xui-btn" disabled={busy || loading} onClick={() => { if (discardAllowed()) refresh(); }}><RefreshCw size={14} />Actualizar</button>}>
      <SummaryStrip items={[{ label: 'Bouquets', value: bouquets.length }, { label: 'Categorías', value: categories.length }, { label: 'Streams disponibles', value: streams.length, tone: 'success' }]} />
    </PageHeading>
    <div className="xui-section-switch" aria-label="Secciones del servicio">
      <button type="button" disabled={busy} aria-pressed={view === 'bouquets'} onClick={() => switchView('bouquets')}><Layers size={15} />Bouquets<span className="xui-count">{bouquets.length}</span></button>
      <button type="button" disabled={busy} aria-pressed={view === 'categories'} onClick={() => switchView('categories')}><FolderTree size={15} />Categorías<span className="xui-count">{categories.length}</span></button>
    </div>
    {error && <div role="alert" className="xui-message xui-message-error">{error}<button type="button" className="ml-3 underline" disabled={busy || loading} onClick={() => { if (discardAllowed()) refresh(); }}>Reintentar carga</button></div>}
    {notice && <p role="status" className="xui-message">{notice}</p>}
    {loading ? <div role="status" className="xui-card p-10 text-center text-xs text-slate-400">Cargando bouquets y categorías…</div> :
      view === 'bouquets' ? <div className="grid items-start gap-5 xl:grid-cols-[280px_minmax(0,1fr)]">
        <section className="xui-card overflow-hidden">
          <div className="xui-card-heading"><h3>Paquetes de contenido</h3><Layers size={15} className="text-slate-500" /></div>
          <form onSubmit={createBouquet} className="space-y-2 border-b border-white/5 p-4"><label htmlFor="new-bouquet" className="xui-field-label">Crear bouquet</label><div className="flex gap-2"><input id="new-bouquet" value={newBouquetName} onChange={(event) => setNewBouquetName(event.target.value)} placeholder="Nombre del paquete" className="xui-input min-w-0 flex-1" required disabled={busy} /><button type="submit" className="xui-btn xui-btn-primary" disabled={busy || !newBouquetName.trim()} aria-label="Crear bouquet"><Plus size={16} /></button></div><p className="text-[10px] leading-5 text-slate-500">Los nuevos bouquets incluyen el contenido actual. Ajusta su selección después de crearlos.</p></form>
          <div className="p-3"><label className="xui-search"><Search size={14} /><input value={query} onChange={(event) => setQuery(event.target.value)} aria-label="Buscar bouquets" placeholder="Buscar bouquet…" /></label></div>
          <div className="max-h-96 space-y-1 overflow-y-auto p-2 pt-0">{visibleBouquets.map((item) => <button type="button" key={item.id} className={`xui-bouquet-item ${selectedBouquet?.id === item.id ? 'is-selected' : ''}`} aria-pressed={selectedBouquet?.id === item.id} disabled={busy} onClick={() => { if (item.id === selectedBouquet?.id || !discardAllowed()) return; setSelectedBouquet(item); setDirty(false); setNotice(''); }}><Layers size={15} /><span className="min-w-0 flex-1 truncate text-left">{item.name}</span><span className="font-mono text-[10px] text-slate-500">#{item.id}</span></button>)}{!visibleBouquets.length && <p className="px-2 py-6 text-center text-xs text-slate-500">{bouquets.length ? 'Sin coincidencias.' : 'Crea tu primer bouquet.'}</p>}</div>
        </section>
        <section className="xui-card overflow-hidden">
          {selectedBouquet ? <>
            <div className="xui-card-heading"><div><h3>{selectedBouquet.name}</h3><p className="mt-1 text-[10px] text-slate-500">{dirty ? 'Cambios sin guardar' : 'Selecciona el contenido incluido en este paquete'}</p></div><button type="button" disabled={busy || !dirty} className="xui-btn xui-btn-primary" onClick={() => runAction(() => apiFetch(`/api/bouquets/${selectedBouquet.id}`, { method: 'PUT', body: JSON.stringify(selectedBouquet) }), 'Bouquet actualizado correctamente.')}><Save size={14} />{busy ? 'Guardando…' : 'Guardar cambios'}</button></div>
            <fieldset disabled={busy} className="grid min-w-0 gap-3 p-4 md:grid-cols-3">
              <legend className="sr-only">Contenido del bouquet {selectedBouquet.name}</legend>
              <ContentSelector key={`live-${selectedBouquet.id}`} title="Streams en vivo" icon={Radio} items={streams} selected={selectedBouquet.stream_ids || []} field="stream_ids" onToggle={toggle} />
              <ContentSelector key={`247-${selectedBouquet.id}`} title="Canales 24/7" icon={Tv2} items={channels247} selected={selectedBouquet.channel247_ids || []} field="channel247_ids" onToggle={toggle} />
              <ContentSelector key={`vod-${selectedBouquet.id}`} title="Películas VOD" icon={Film} items={vods} selected={selectedBouquet.vod_ids || []} field="vod_ids" onToggle={toggle} />
            </fieldset>
          </> : <div className="p-16 text-center"><Layers size={28} className="mx-auto mb-4 text-slate-600" /><h3 className="text-sm text-slate-300">Organiza tu primer paquete</h3><p className="mt-2 text-xs text-slate-500">Crea un bouquet para seleccionar su contenido.</p></div>}
        </section>
      </div> : <section className="xui-card overflow-hidden">
        <div className="xui-card-heading"><h3>Organización de categorías</h3><span className="text-[10px] text-slate-500">El orden se aplica al guardar cada movimiento</span></div>
        <form onSubmit={createCategory} className="xui-toolbar flex flex-wrap items-end gap-3">
          <div className="min-w-[180px] flex-1"><label htmlFor="category-name" className="xui-field-label">Nombre</label><input id="category-name" value={newCatName} onChange={(event) => setNewCatName(event.target.value)} className="xui-input w-full" placeholder="Ej. Deportes" required disabled={busy} /></div>
          <div><label htmlFor="category-type" className="xui-field-label">Tipo de contenido</label><select id="category-type" className="xui-input" value={newCatType} onChange={(event) => setNewCatType(event.target.value)} disabled={busy}><option value="live">TV en vivo</option><option value="channel247">Canales 24/7</option><option value="vod">Películas VOD</option></select></div>
          <button type="submit" className="xui-btn xui-btn-primary" disabled={busy || !newCatName.trim()}><Plus size={14} />Crear categoría</button>
        </form>
        <div className="border-y border-white/5 p-3"><label className="xui-search max-w-md"><Search size={14} /><input value={query} onChange={(event) => setQuery(event.target.value)} aria-label="Buscar categorías" placeholder="Buscar categoría…" /></label></div>
        <div className="overflow-x-auto"><table className="xui-data-table w-full min-w-[550px] text-left text-xs"><caption className="sr-only">Categorías del servicio y orden de presentación</caption><thead><tr><th scope="col">Orden</th><th scope="col">Nombre</th><th scope="col">Tipo</th><th scope="col" className="text-right">Acciones</th></tr></thead><tbody>
          {visibleCategories.map((item) => { const index = categories.findIndex((category) => category.id === item.id); return <tr key={item.id}><td className="w-20 font-mono text-slate-500">{index + 1}</td><td className="font-medium text-slate-200">{item.name}</td><td><span className="xui-count">{types[item.type] || item.type}</span></td><td><div className="flex justify-end gap-1"><button type="button" className="xui-icon-btn" disabled={busy || index === 0} aria-label={`Subir ${item.name}`} onClick={() => moveCategory(index, -1)}><ArrowUp size={14} /></button><button type="button" className="xui-icon-btn" disabled={busy || index === categories.length - 1} aria-label={`Bajar ${item.name}`} onClick={() => moveCategory(index, 1)}><ArrowDown size={14} /></button><button type="button" className="xui-icon-btn text-rose-300" disabled={busy} aria-label={`Eliminar ${item.name}`} onClick={() => { if (window.confirm(`¿Eliminar la categoría «${item.name}»?`)) runAction(() => apiFetch(`/api/categories/${item.id}`, { method: 'DELETE' }), 'Categoría eliminada.'); }}><Trash2 size={14} /></button></div></td></tr>; })}
          {!visibleCategories.length && <tr><td colSpan={4} className="py-10 text-center text-slate-500">{categories.length ? 'Sin coincidencias.' : 'Todavía no hay categorías.'}</td></tr>}
        </tbody></table></div>
        <div className="border-t border-white/5 px-4 py-3 text-[11px] text-slate-500">{visibleCategories.length} de {categories.length} categorías</div>
      </section>}
  </div>;
}
