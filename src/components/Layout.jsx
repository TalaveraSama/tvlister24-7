import React, { useEffect, useRef, useState } from 'react';
import {
  LayoutDashboard, Radio, Tv2, Film, Users, Layers, UserCheck, CalendarClock,
  Server, MonitorPlay, LogOut, Tv, Coins, Menu, X, ArrowUp, Database, Zap,
  Cpu, Activity, KeyRound, Network, ChevronDown, ChevronRight, Search, ShieldCheck
} from 'lucide-react';
import { getNavigation } from '../lib/navigation.js';

const icons = { LayoutDashboard, Radio, Tv2, Film, Users, Layers, UserCheck,
  CalendarClock, Server, Database, Zap, Cpu, Activity, KeyRound, Network };

export default function Layout({ user, activeTab, setActiveTab, onLogout, onOpenWebTv, children }) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [query, setQuery] = useState('');
  const groups = getNavigation(user?.role);
  const activeGroup = groups.find((group) => group.items.some((item) => item.id === activeTab));
  const activeItem = activeGroup?.items.find((item) => item.id === activeTab);
  const [expanded, setExpanded] = useState(() => new Set(['overview', activeGroup?.id || 'content']));
  const visible = getNavigation(user?.role, query);
  const menuButton = useRef(null);
  const closeButton = useRef(null);
  const sidebar = useRef(null);
  const main = useRef(null);

  useEffect(() => {
    setExpanded((previous) => new Set([...previous, activeGroup?.id]));
    setMobileOpen(false);
  }, [activeTab, activeGroup?.id]);

  useEffect(() => {
    if (!mobileOpen) return;
    const oldOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    main.current?.setAttribute('inert', '');
    closeButton.current?.focus();
    const onKeyDown = (event) => {
      if (event.key === 'Escape') setMobileOpen(false);
      if (event.key !== 'Tab') return;
      const elements = [...sidebar.current.querySelectorAll('button, input, a[href]')]
        .filter((element) => element.getClientRects().length > 0);
      const first = elements[0];
      const last = elements.at(-1);
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
      if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
    };
    document.addEventListener('keydown', onKeyDown);
    // A menu opened on mobile must not leave desktop content inert on resize.
    const desktop = window.matchMedia('(min-width: 1024px)');
    const onResize = () => { if (desktop.matches) setMobileOpen(false); };
    desktop.addEventListener('change', onResize);
    return () => {
      document.body.style.overflow = oldOverflow;
      main.current?.removeAttribute('inert');
      document.removeEventListener('keydown', onKeyDown);
      desktop.removeEventListener('change', onResize);
      menuButton.current?.focus();
    };
  }, [mobileOpen]);

  const toggle = (id) => setExpanded((previous) => {
    const next = new Set(previous);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });

  return (
    <div className="panel-shell min-h-screen bg-[#0b1019] text-slate-100">
      <a href="#panel-content" className="panel-skip">Saltar al contenido</a>
      {mobileOpen && <button type="button" aria-label="Cerrar menú" tabIndex={-1}
        className="fixed inset-0 z-40 bg-black/70 backdrop-blur-sm lg:hidden" onClick={() => setMobileOpen(false)} />}
      <aside ref={sidebar} id="panel-navigation" aria-label="Menú del panel"
        role={mobileOpen ? 'dialog' : undefined} aria-modal={mobileOpen ? true : undefined}
        className={`panel-sidebar ${mobileOpen ? 'is-open' : ''}`}>
        <div className="flex h-20 shrink-0 items-center gap-3 border-b border-white/5 px-6">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-emerald-400/20 bg-emerald-400/10 text-emerald-300"><Tv className="h-5 w-5" /></div>
          <div className="min-w-0 flex-1"><div className="font-bold tracking-tight text-white">TVLister <span className="text-emerald-400">24/7</span></div>
            <div className="mt-0.5 text-[10px] uppercase tracking-[0.2em] text-slate-500">Streaming control panel</div></div>
          <button ref={closeButton} type="button" aria-label="Cerrar menú" onClick={() => setMobileOpen(false)} className="p-1 text-slate-400 lg:hidden"><X size={20} /></button>
        </div>
        <div className="px-4 pb-3 pt-5">
          <label className="flex items-center gap-2 rounded-lg border border-white/10 bg-black/15 px-3 text-slate-500">
            <Search size={15} aria-hidden="true" />
            <input aria-label="Buscar sección" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Buscar sección…" className="min-w-0 w-full bg-transparent py-2.5 text-xs text-slate-200 outline-none placeholder:text-slate-500" />
            {query && <button type="button" aria-label="Limpiar búsqueda" onClick={() => setQuery('')}><X size={14} /></button>}
          </label>
        </div>
        <nav aria-label="Navegación principal" className="min-h-0 flex-1 overflow-y-auto px-3 pb-5">
          {visible.map((group) => {
            const open = Boolean(query.trim()) || expanded.has(group.id);
            return <section key={group.id} className="mb-2">
              <button type="button" onClick={() => toggle(group.id)} aria-expanded={open} aria-controls={`nav-${group.id}`}
                className="flex w-full items-center justify-between px-3 py-3 text-[10px] font-semibold uppercase tracking-[0.15em] text-slate-500 hover:text-slate-300">
                {group.label}<ChevronDown size={13} className={`transition-transform ${open ? '' : '-rotate-90'}`} />
              </button>
              <div id={`nav-${group.id}`} hidden={!open}>
                {group.items.map((item) => {
                  const Icon = icons[item.icon];
                  const active = activeTab === item.id;
                  return <button type="button" key={item.id} aria-current={active ? 'page' : undefined}
                    onClick={() => { setActiveTab(item.id); setMobileOpen(false); setQuery(''); }}
                    className={`panel-nav-item ${active ? 'is-active' : ''}`}>
                    <Icon size={17} strokeWidth={1.7} aria-hidden="true" /><span className="flex-1 text-left">{item.label}</span>
                    {active && <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />}
                  </button>;
                })}
              </div>
            </section>;
          })}
          {visible.length === 0 && <p role="status" className="px-3 py-5 text-xs text-slate-400">No se encontraron secciones.</p>}
        </nav>
        <div className="shrink-0 border-t border-white/5 p-4">
          <button type="button" onClick={onOpenWebTv} className="flex w-full items-center justify-center gap-2 rounded-lg border border-white/10 py-2.5 text-xs font-medium text-slate-300 transition hover:border-emerald-400/30 hover:text-emerald-300"><MonitorPlay size={16} />Abrir WebTV</button>
          <div className="mt-4 flex items-center gap-3 px-1">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-slate-800 text-xs font-bold text-slate-300">{String(user?.username || 'U').slice(0, 2).toUpperCase()}</div>
            <div className="min-w-0 flex-1"><p className="truncate text-xs font-semibold text-slate-200">{user?.username}</p><p className="mt-0.5 text-[10px] text-slate-500">{user?.role === 'admin' ? 'Administrador' : 'Reseller'}</p></div>
            <button type="button" onClick={onLogout} aria-label="Cerrar sesión" title="Cerrar sesión" className="rounded-lg p-2 text-slate-500 hover:bg-rose-400/10 hover:text-rose-300"><LogOut size={16} /></button>
          </div>
        </div>
      </aside>
      <div ref={main} className="min-h-screen min-w-0 lg:ml-[264px]">
        <header className="sticky top-0 z-30 flex min-h-20 items-center justify-between gap-3 border-b border-white/5 bg-[#0b1019]/95 px-4 backdrop-blur-md lg:px-8">
          <div className="flex min-w-0 items-center gap-3">
            <button ref={menuButton} type="button" aria-label="Abrir menú" aria-expanded={mobileOpen} aria-controls="panel-navigation" onClick={() => setMobileOpen(true)} className="rounded-lg border border-white/10 p-2 text-slate-300 lg:hidden"><Menu size={19} /></button>
            <div className="min-w-0"><div className="mb-1 hidden items-center gap-1.5 text-[10px] text-slate-500 sm:flex"><span>Panel</span><ChevronRight size={11} /><span>{activeGroup?.label}</span></div><h1 className="truncate text-sm font-semibold tracking-tight text-white sm:text-base">{activeItem?.label || 'Panel de control'}</h1></div>
          </div>
          <div className="flex shrink-0 items-center gap-3">
            {user?.role === 'reseller' && <span className="flex items-center gap-1.5 text-xs text-amber-300"><Coins size={14} />{user?.credits ?? 0}<span className="hidden sm:inline">créditos</span></span>}
            <span className="hidden items-center gap-1.5 text-xs text-slate-400 md:flex"><ShieldCheck size={14} />{user?.role === 'admin' ? 'Administración' : 'Área reseller'}</span>
            <button type="button" onClick={onOpenWebTv} className="flex items-center gap-2 rounded-lg bg-emerald-400 px-3 py-2 text-xs font-semibold text-emerald-950 transition hover:bg-emerald-300"><MonitorPlay size={15} />WebTV</button>
          </div>
        </header>
        <main id="panel-content" tabIndex={-1} className="mx-auto w-full max-w-[1800px] p-4 outline-none lg:p-8">{children}</main>
        <footer className="mx-4 flex flex-wrap justify-between gap-2 border-t border-white/5 py-5 text-[10px] text-slate-500 lg:mx-8"><span>TVLister 24/7 · Centro de operaciones</span><span>IPTV / OTT / VOD</span></footer>
        <button type="button" onClick={() => window.scrollTo({ top: 0, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })} aria-label="Volver arriba" className="fixed bottom-5 right-5 z-20 rounded-lg border border-slate-700 bg-slate-800 p-2 text-slate-300 hover:text-white"><ArrowUp size={16} /></button>
      </div>
    </div>
  );
}
