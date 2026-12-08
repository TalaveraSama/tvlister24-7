import React, { useState } from 'react';
import { Tv, Lock, User, MonitorPlay, ArrowRight, Eye, EyeOff, Radio, Users, Server, ShieldCheck, LoaderCircle } from 'lucide-react';
import { apiFetch, setToken } from '../lib/api.js';

export default function LoginPage({ onLoginSuccess, onOpenWebTv }) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [visible, setVisible] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (loading) return;
    setError('');
    setLoading(true);
    try {
      const data = await apiFetch('/api/auth/login', {
        method: 'POST', body: JSON.stringify({ username: username.trim(), password })
      });
      setToken(data.token);
      onLoginSuccess(data.user);
    } catch (err) {
      setError(err.message || 'Error al iniciar sesión');
    } finally {
      setLoading(false);
    }
  };

  return <div className="xui-login">
    <aside className="xui-login-intro">
      <div className="flex items-center gap-3"><span className="xui-brand-icon"><Tv size={22} /></span><span className="font-semibold tracking-tight text-white">TVLister <span className="text-emerald-400">24/7</span></span></div>
      <div className="relative z-10 my-auto py-16">
        <p className="xui-eyebrow">Streaming control panel</p>
        <h1 className="mt-5 max-w-lg text-4xl font-semibold leading-[1.15] tracking-tight text-white xl:text-5xl">Todo tu servicio.<br /><span className="text-emerald-400">Un solo panel.</span></h1>
        <p className="mt-5 max-w-sm text-sm leading-7 text-slate-400">Controla tu contenido, conecta a tus clientes y administra tu infraestructura de distribución.</p>
        <div className="mt-10 space-y-5">
          {[{ icon: Radio, title: 'Contenido en vivo y VOD', text: 'Streams, películas, series y canales 24/7.' },
            { icon: Users, title: 'Clientes y resellers', text: 'Líneas, dispositivos, paquetes y accesos.' },
            { icon: Server, title: 'Infraestructura conectada', text: 'Servidores, cabeceras y balanceadores.' }].map(({ icon: Icon, title, text }) =>
            <div key={title} className="flex items-center gap-4"><div className="rounded-lg border border-white/10 bg-white/[0.02] p-2.5 text-slate-400"><Icon size={18} strokeWidth={1.5} /></div><div><p className="text-xs font-medium text-slate-200">{title}</p><p className="mt-1 text-[11px] text-slate-500">{text}</p></div></div>
          )}
        </div>
      </div>
      <p className="text-[10px] uppercase tracking-[0.2em] text-slate-600">IPTV / OTT / VOD · TVLister 24/7</p>
    </aside>
    <main className="xui-login-main">
      <div className="w-full max-w-sm">
        <div className="mb-10 flex items-center gap-2 text-sm font-semibold text-white lg:hidden"><Tv size={22} className="text-emerald-400" />TVLister 24/7</div>
        <span className="inline-flex items-center gap-2 rounded-full border border-slate-700/70 px-3 py-1 text-[10px] text-slate-400"><ShieldCheck size={12} />Acceso de operadores</span>
        <h2 className="mt-5 text-2xl font-semibold tracking-tight text-white">Bienvenido de nuevo</h2>
        <p className="mb-8 mt-2 text-xs leading-6 text-slate-400">Introduce tus credenciales para acceder al panel de administración.</p>
        <form onSubmit={handleSubmit} aria-busy={loading} className="space-y-5">
          {error && <div id="login-error" role="alert" className="rounded-lg border border-rose-400/20 bg-rose-500/10 p-3 text-xs leading-5 text-rose-300">{error}</div>}
          <div><label htmlFor="panel-username" className="xui-field-label">Usuario</label><div className="relative"><User size={16} className="pointer-events-none absolute left-3.5 top-3.5 text-slate-500" /><input id="panel-username" name="username" type="text" value={username} onChange={(event) => setUsername(event.target.value)} className="xui-login-input" placeholder="Tu nombre de usuario" autoComplete="username" autoCapitalize="none" spellCheck={false} required disabled={loading} aria-describedby={error ? 'login-error' : undefined} /></div></div>
          <div><label htmlFor="panel-password" className="xui-field-label">Contraseña</label><div className="relative"><Lock size={16} className="pointer-events-none absolute left-3.5 top-3.5 text-slate-500" /><input id="panel-password" name="password" type={visible ? 'text' : 'password'} value={password} onChange={(event) => setPassword(event.target.value)} className="xui-login-input pr-12" placeholder="Tu contraseña" autoComplete="current-password" required disabled={loading} aria-describedby={error ? 'login-error' : undefined} /><button type="button" aria-label={visible ? 'Ocultar contraseña' : 'Mostrar contraseña'} aria-pressed={visible} onClick={() => setVisible(!visible)} className="absolute right-2 top-2 rounded-md p-1.5 text-slate-500 hover:text-slate-200">{visible ? <EyeOff size={16} /> : <Eye size={16} />}</button></div></div>
          <button type="submit" disabled={loading || !username.trim() || !password} className="xui-login-submit">{loading ? <><LoaderCircle size={16} className="animate-spin" />Iniciando sesión…</> : <>Iniciar sesión<ArrowRight size={16} /></>}</button>
        </form>
        <div className="mt-8 border-t border-white/5 pt-6"><button type="button" onClick={onOpenWebTv} className="flex w-full items-center justify-center gap-2 rounded-lg border border-white/10 py-3 text-xs text-slate-400 transition hover:border-emerald-400/30 hover:text-emerald-300"><MonitorPlay size={16} />Ir al reproductor WebTV</button></div>
        <p className="mt-8 text-center text-[10px] leading-5 text-slate-600">Acceso exclusivo para administradores y resellers autorizados.</p>
      </div>
    </main>
  </div>;
}
