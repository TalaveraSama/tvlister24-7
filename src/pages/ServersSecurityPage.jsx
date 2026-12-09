import React, { useEffect, useState } from 'react';
import {
  Server,
  ShieldAlert,
  Sliders,
  Download,
  Upload,
  Plus,
  Trash2,
  Key,
  ShieldCheck,
  Wrench,
  RefreshCw,
  Database,
  Save,
  Terminal,
  CheckCircle2,
  AlertTriangle,
  Copy,
  Check,
  Lock,
  ExternalLink,
  Edit3,
  X,
  Zap,
  Gauge
} from 'lucide-react';
import { apiFetch, getToken } from '../lib/api.js';
import { PageHeading, SummaryStrip } from '../components/AdminWorkspace.jsx';

export default function ServersSecurityPage() {
  const [subTab, setSubTab] = useState('sysadmin'); // sysadmin | cluster | security
  const [sys, setSys] = useState({
    servers: [],
    profiles: [],
    firewall: [],
    settings: {},
    admins: [],
    snapshots: [],
    dbSizeKb: 0,
    listenPort: 8080,
    telemetry: {}
  });

  const [settingsForm, setSettingsForm] = useState({
    panel_name: '',
    server_timezone: 'UTC',
    default_output_format: 'ts',
    anti_restreaming: 'true',
    proxy_direct_ts: 'false',
    flood_limit_per_min: '240',
    lb_routing_mode: 'load',
    master_max_bandwidth_mbps: '800',
    lb_master_offload_pct: '0',
    public_stream_base: ''
  });

  // Instalador de balancers: se piden los datos del VPS y el panel entra por SSH.
  const [balForm, setBalForm] = useState({
    name: '',
    host: '',
    port: 8096,
    max_bandwidth_mbps: 800,
    max_clients: 2500,
    ssh_port: 22,
    ssh_user: 'root',
    ssh_password: '',
    ssh_key: '',
    cache_mb: 256,
    master_url: ''
  });
  const [balBusy, setBalBusy] = useState(false);
  const [balJob, setBalJob] = useState(null); // { jobId, host, status, log }
  const [balManual, setBalManual] = useState('');
  const [balError, setBalError] = useState('');
  // Reparto de canales entre nodos (afinidad canal -> balancer).
  const [assign, setAssign] = useState([]);
  const [assignBusy, setAssignBusy] = useState(false);
  const [assignMsg, setAssignMsg] = useState(null);

  const [newAdmin, setNewAdmin] = useState({ username: '', password: '', email: '', notes: '' });
  const [pwdTargetId, setPwdTargetId] = useState(1);
  const [newPwd, setNewPwd] = useState('');

  const [srvForm, setSrvForm] = useState({
    name: '',
    host: '',
    port: 8096,
    lb_mode: 'load',
    region_countries: '',
    isp_match: ''
  });
  const [fwForm, setFwForm] = useState({ rule_type: 'ip', value: '', description: '' });
  const [editingProfId, setEditingProfId] = useState(null);
  const [profForm, setProfForm] = useState({
    name: '',
    video_codec: 'libx264',
    audio_codec: 'aac',
    video_bitrate: '2500k',
    audio_bitrate: '128k',
    resolution: '1280x720',
    preset: 'ultrafast',
    hwaccel: 'none',
    extra_flags: '-tune zerolatency -maxrate 2500k -bufsize 5000k'
  });

  const [sslDomain, setSslDomain] = useState('tv.midominio.com');
  const [sslData, setSslData] = useState(null);
  const [copiedKey, setCopiedKey] = useState('');

  const [notice, setNotice] = useState('');
  const [errMsg, setErrMsg] = useState('');
  const [readiness, setReadiness] = useState(null);
  const [ffEff, setFfEff] = useState(null);
  const [ffForm, setFfForm] = useState({ tsPipeMode: 'auto', h264Threads: 2 });

  const loadAll = async () => {
    const [data, rdy, eff] = await Promise.all([
      apiFetch('/api/system'),
      apiFetch('/api/system/readiness'),
      apiFetch('/api/system/ffmpeg-efficiency').catch(() => null)
    ]);
    setSys(data);
    setReadiness(rdy);
    if (eff) {
      setFfEff(eff);
      setFfForm({ tsPipeMode: eff.tsPipeMode || 'auto', h264Threads: Number(eff.h264Threads) || 2 });
    }
    setSettingsForm({
      panel_name: data.settings?.panel_name || 'TVLister 24/7 Panel',
      server_timezone: data.settings?.server_timezone || 'UTC',
      default_output_format: data.settings?.default_output_format || 'ts',
      anti_restreaming: data.settings?.anti_restreaming || 'true',
      proxy_direct_ts: data.settings?.proxy_direct_ts || 'false',
      flood_limit_per_min: data.settings?.flood_limit_per_min || '240',
      lb_routing_mode: data.settings?.lb_routing_mode || 'load',
      master_max_bandwidth_mbps: String(data.settings?.master_max_bandwidth_mbps || 800),
      lb_master_offload_pct: String(data.settings?.lb_master_offload_pct || 0),
      public_stream_base: data.settings?.public_stream_base || ''
    });
    if (data.admins?.length > 0 && !pwdTargetId) {
      setPwdTargetId(data.admins[0].id);
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  const loadAssign = async () => {
    try {
      const res = await apiFetch('/api/servers/streams');
      setAssign(res.nodes || []);
    } catch {
      /* sin permisos o panel viejo */
    }
  };

  useEffect(() => {
    loadAssign();
  }, []);

  const flash = (msg) => {
    setErrMsg('');
    setNotice(msg);
    setTimeout(() => setNotice(''), 4000);
  };

  const copyText = (key, text) => {
    navigator.clipboard.writeText(text);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(''), 1800);
  };

  const handleSaveSettings = async (e) => {
    e.preventDefault();
    await apiFetch('/api/settings', {
      method: 'PUT',
      body: JSON.stringify(settingsForm)
    });
    flash('Configuración general del sistema guardada.');
    loadAll();
  };

  const handleSaveFfmpegEfficiency = async () => {
    try {
      const res = await apiFetch('/api/system/ffmpeg-efficiency', {
        method: 'PUT',
        body: JSON.stringify(ffForm)
      });
      flash(
        `Motor FFmpeg optimizado (pipe TS: ${res.tsPipeMode || ffForm.tsPipeMode} · ${res.h264Threads || ffForm.h264Threads} hilos H.264). Reiniciados ${res.restartedStreams || 0} canales activos.`
      );
      loadAll();
    } catch (err) {
      setErrMsg(err.message || 'No se pudo aplicar la optimización FFmpeg');
    }
  };

  const handleCreateAdmin = async (e) => {
    e.preventDefault();
    try {
      await apiFetch('/api/system/admins', {
        method: 'POST',
        body: JSON.stringify(newAdmin)
      });
      setNewAdmin({ username: '', password: '', email: '', notes: '' });
      flash('Nuevo Administrador del Sistema creado.');
      loadAll();
    } catch (err) {
      setErrMsg(err.message);
    }
  };

  const handleChangeAdminPwd = async (e) => {
    e.preventDefault();
    try {
      await apiFetch(`/api/system/admins/${pwdTargetId}/password`, {
        method: 'PUT',
        body: JSON.stringify({ newPassword: newPwd })
      });
      setNewPwd('');
      flash('Contraseña de Administrador actualizada correctamente.');
      loadAll();
    } catch (err) {
      setErrMsg(err.message);
    }
  };

  const runMaintenance = async (action) => {
    if (
      action === 'purge_demo_data' &&
      !window.confirm(
        '¿Purgar todos los canales/VOD/series/líneas de demostración y dejar el panel limpio para producción? (Se conservará tu cuenta Super Admin, categorías y perfiles FFmpeg).'
      )
    ) {
      return;
    }
    const res = await apiFetch('/api/system/maintenance', {
      method: 'POST',
      body: JSON.stringify({ action })
    });
    flash(res.message || 'Operación ejecutada.');
    loadAll();
  };

  const generateSslConfig = async (e) => {
    e.preventDefault();
    const res = await apiFetch(`/api/system/ssl-config?domain=${encodeURIComponent(sslDomain)}`);
    setSslData(res);
  };

  // Instala el nodo por SSH desde el propio panel (no hay que copiar comandos).
  const installBalancer = async (e) => {
    e.preventDefault();
    if (!balForm.host.trim()) return;
    setBalBusy(true);
    setBalError('');
    setBalManual('');
    try {
      const res = await apiFetch('/api/servers/install', {
        method: 'POST',
        body: JSON.stringify({
          ...balForm,
          master_url: balForm.master_url.trim() || window.location.origin
        })
      });
      setBalManual(res.manual_command || '');
      setBalJob({ jobId: res.jobId, host: balForm.host, status: 'running', log: '' });
      flash(`Instalando balancer en ${balForm.host}… el progreso sale abajo.`);
      loadAll();
    } catch (err) {
      setBalError(err.message || 'No se pudo iniciar la instalación.');
    } finally {
      setBalBusy(false);
    }
  };

  // Sigue el log de la instalación hasta que termina.
  useEffect(() => {
    if (!balJob?.jobId || balJob.status !== 'running') return undefined;
    let cancelled = false;
    const tick = async () => {
      try {
        const job = await apiFetch(`/api/servers/install/${balJob.jobId}`);
        if (cancelled) return;
        setBalJob((prev) => (prev ? { ...prev, status: job.status, log: job.log || '' } : prev));
        if (job.status !== 'running') {
          loadAll();
          if (job.status === 'ok') flash(`Balancer ${balJob.host} instalado. Esperando su primer latido…`);
        }
      } catch {
        /* el panel se reinició: se corta el seguimiento */
      }
    };
    const timer = setInterval(tick, 1500);
    tick();
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [balJob?.jobId, balJob?.status]);

  // Reparte todos los canales por turnos entre los balancers (ponderado por su
  // capacidad). Así cada nodo pide al maestro sólo sus canales.
  const autoBalanceStreams = async () => {
    setAssignBusy(true);
    setAssignMsg(null);
    try {
      const res = await apiFetch('/api/servers/balance-streams', { method: 'POST', body: JSON.stringify({}) });
      setAssign(res.nodes || []);
      setAssignMsg({ ok: true, text: `Repartidos ${res.total} canales entre ${res.nodes?.length ? res.nodes.length - 1 : 0} balancer(es).` });
      loadAll();
    } catch (err) {
      setAssignMsg({ ok: false, text: err.message || 'No se pudo repartir el catálogo.' });
    } finally {
      setAssignBusy(false);
    }
  };

  const assignAllToNode = async (nodeId) => {
    setAssignBusy(true);
    setAssignMsg(null);
    try {
      const res = await apiFetch(`/api/servers/${nodeId}/streams`, {
        method: 'POST',
        body: JSON.stringify({ mode: 'all' })
      });
      setAssign(res.nodes || []);
      setAssignMsg({ ok: true, text: `Todos los canales asignados a este nodo (${res.assigned}).` });
    } catch (err) {
      setAssignMsg({ ok: false, text: err.message });
    } finally {
      setAssignBusy(false);
    }
  };

  const releaseNodeStreams = async (nodeId) => {
    setAssignBusy(true);
    setAssignMsg(null);
    try {
      const res = await apiFetch(`/api/servers/${nodeId}/streams`, {
        method: 'POST',
        body: JSON.stringify({ mode: 'clear-all' })
      });
      setAssign(res.nodes || []);
      setAssignMsg({ ok: true, text: `Canales devueltos al maestro (${res.cleared}).` });
    } catch (err) {
      setAssignMsg({ ok: false, text: err.message });
    } finally {
      setAssignBusy(false);
    }
  };

  const addServer = async (e) => {
    e.preventDefault();
    if (!srvForm.name || !srvForm.host) return;
    await apiFetch('/api/servers', { method: 'POST', body: JSON.stringify(srvForm) });
    setSrvForm({ name: '', host: '', port: 8096, lb_mode: 'load', region_countries: '', isp_match: '' });
    flash('Nodo Edge Balanceador registrado. Copia su comando instalador abajo.');
    loadAll();
  };

  const addFirewall = async (e) => {
    e.preventDefault();
    if (!fwForm.value) return;
    await apiFetch('/api/firewall', { method: 'POST', body: JSON.stringify(fwForm) });
    setFwForm({ rule_type: 'ip', value: '', description: '' });
    flash('Regla de Firewall aplicada a nivel aplicación.');
    loadAll();
  };

  const startEditProfile = (p) => {
    const isCopy = p.video_codec === 'copy';
    setEditingProfId(p.id);
    setProfForm({
      name: p.name || '',
      video_codec: p.video_codec || 'libx264',
      audio_codec: p.audio_codec || 'aac',
      video_bitrate: isCopy ? 'source' : p.video_bitrate || '2500k',
      audio_bitrate: p.audio_codec === 'copy' ? 'copy' : p.audio_bitrate || '128k',
      resolution: isCopy ? 'source' : p.resolution || '1280x720',
      preset: isCopy ? 'none' : p.preset || 'ultrafast',
      hwaccel: isCopy ? 'none' : p.hwaccel || 'none',
      extra_flags: p.extra_flags || ''
    });
  };

  const cancelEditProfile = () => {
    setEditingProfId(null);
    setProfForm({
      name: '',
      video_codec: 'libx264',
      audio_codec: 'aac',
      video_bitrate: '2500k',
      audio_bitrate: '128k',
      resolution: '1280x720',
      preset: 'ultrafast',
      hwaccel: 'none',
      extra_flags: '-tune zerolatency -maxrate 2500k -bufsize 5000k'
    });
  };

  const addProfile = async (e) => {
    e.preventDefault();
    if (!profForm.name || !profForm.name.trim()) return;
    try {
      const payload = {
        ...profForm,
        video_bitrate: profForm.video_codec === 'copy' ? 'source' : profForm.video_bitrate,
        resolution: profForm.video_codec === 'copy' ? 'source' : profForm.resolution,
        preset: profForm.video_codec === 'copy' ? 'none' : profForm.preset,
        audio_bitrate: profForm.audio_codec === 'copy' ? 'copy' : profForm.audio_bitrate
      };
      if (editingProfId) {
        const res = await apiFetch(`/api/profiles/${editingProfId}`, {
          method: 'PUT',
          body: JSON.stringify(payload)
        });
        cancelEditProfile();
        flash(
          `Perfil FFmpeg actualizado (${res.restartedStreams || 0} canales activos recargados en caliente).`
        );
      } else {
        await apiFetch('/api/profiles', { method: 'POST', body: JSON.stringify(payload) });
        cancelEditProfile();
        flash('Nuevo perfil FFmpeg creado.');
      }
      loadAll();
    } catch (err) {
      flash(`Error: ${err.message}`);
    }
  };

  const handleRestoreFile = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    const json = JSON.parse(text);
    const res = await apiFetch('/api/backup/restore', {
      method: 'POST',
      body: JSON.stringify(json)
    });
    flash(`Respaldo restaurado (${res.restoredCount} registros).`);
    loadAll();
  };

  const handleCreateSnapshot = async () => {
    await apiFetch('/api/backups/snapshots', { method: 'POST' });
    flash('Snapshot guardado en data/backups/ del servidor.');
    loadAll();
  };

  const handleRestoreSnapshot = async (filename) => {
    if (!window.confirm(`¿Restaurar base de datos desde ${filename}?`)) return;
    const res = await apiFetch(`/api/backups/snapshots/${encodeURIComponent(filename)}/restore`, {
      method: 'POST'
    });
    flash(`Snapshot restaurado (${res.restoredCount} registros).`);
    loadAll();
  };

  const handleDeleteSnapshot = async (filename) => {
    await apiFetch(`/api/backups/snapshots/${encodeURIComponent(filename)}`, { method: 'DELETE' });
    loadAll();
  };

  const t = sys.telemetry || {};
  const originBase = typeof window !== 'undefined' ? window.location.origin : `http://127.0.0.1:${sys.listenPort}`;

  return (
    <div className="xui-workspace space-y-5">
      <PageHeading eyebrow="Infraestructura / Administración" title="Servidores y seguridad"
        description="Configura tu infraestructura, los accesos del panel y las políticas de distribución.">
        <SummaryStrip items={[{ label: 'Servidores registrados', value: sys.servers?.length ?? 0 }, { label: 'Perfiles de transcodificación', value: sys.profiles?.length ?? 0 }, { label: 'Reglas de firewall', value: sys.firewall?.length ?? 0 }]} />
      </PageHeading>
      {/* Sub-navigation */}
      <div className="xui-section-switch overflow-x-auto">
        {[
          { id: 'sysadmin', label: 'Sistema y SSL', icon: ShieldCheck },
          { id: 'cluster', label: 'Servidores y balanceo', icon: Server },
          { id: 'security', label: 'Seguridad y respaldos', icon: ShieldAlert }
        ].map((tab) => {
          const Icon = tab.icon;
          const active = subTab === tab.id;
          return (
            <button
              key={tab.id}
              aria-pressed={active}
              onClick={() => setSubTab(tab.id)}
            >
              <Icon className="w-4 h-4" />
              {tab.label}
            </button>
          );
        })}
      </div>

      {notice && (
        <div role="status" className="p-3 rounded-lg bg-emerald-500/15 border border-emerald-500/30 text-xs text-emerald-300 font-medium">
          {notice}
        </div>
      )}
      {errMsg && (
        <div role="alert" className="p-3 rounded-lg bg-rose-500/15 border border-rose-500/30 text-xs text-rose-300 font-medium">
          {errMsg}
        </div>
      )}

      {/* TAB 1: SYSTEM ADMIN, SSL & PRODUCTION */}
      {subTab === 'sysadmin' && (
        <div className="space-y-6">
          {/* Production Readiness Live Audit */}
          {readiness && (
            <div className="rounded-lg bg-[#101824] border border-slate-800/80 p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-bold text-white flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-emerald-400" />
                  Auditoría de Preparación para Producción (Tiempo Real)
                </h2>
                <div className="flex flex-wrap items-center gap-2">
                  {!readiness.streamShieldActive && (
                    <button
                      type="button"
                      onClick={async () => {
                        const r = await apiFetch('/api/system/maintenance', {
                          method: 'POST',
                          body: JSON.stringify({ action: 'enable_production_shield' })
                        });
                        flash(r.message);
                        loadAll();
                      }}
                      className="px-3.5 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-600 text-white text-xs font-bold shadow transition"
                    >
                      Activar Blindaje Producción Total (1 Clic)
                    </button>
                  )}
                  <span
                    className={`px-3 py-1 rounded-full text-xs font-bold border ${
                      readiness.actionNeeded
                        ? 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                        : 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                    }`}
                  >
                    {readiness.actionNeeded
                      ? `${readiness.pendingWarnings || 1} ajuste(s) pendiente(s)`
                      : '100% Listo para Producción Total'}
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2.5 text-xs">
                {readiness.checks.map((chk) => (
                  <div
                    key={chk.id}
                    className={`p-3 rounded-lg border flex items-start gap-2.5 ${
                      chk.severity === 'warn'
                        ? 'bg-amber-500/10 border-amber-500/30'
                        : 'bg-[#090e1a] border-slate-800'
                    }`}
                  >
                    {chk.severity === 'warn' ? (
                      <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                    ) : (
                      <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                    )}
                    <div className="min-w-0">
                      <div className="font-semibold text-white">{chk.label}</div>
                      <div className="text-[11px] text-slate-400 mt-0.5">{chk.hint}</div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Diagnostics & Quick Maintenance */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-7 rounded-lg bg-[#101824] border border-slate-800/80 p-5 space-y-4">
              <h2 className="text-sm font-bold text-white flex items-center gap-2">
                <Terminal className="w-4 h-4 text-emerald-400" />
                Diagnóstico del Servidor & Operaciones de Producción
              </h2>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div className="p-3 rounded-lg bg-[#0b121e] border border-slate-800">
                  <div className="text-slate-400">Hostname & Kernel</div>
                  <div className="font-mono text-white font-semibold mt-0.5">
                    {t.hostname} ({t.platform})
                  </div>
                </div>
                <div className="p-3 rounded-lg bg-[#0b121e] border border-slate-800">
                  <div className="text-slate-400">Motor Node.js & Puerto</div>
                  <div className="font-mono text-emerald-300 font-semibold mt-0.5">
                    {t.nodeVersion || 'v22.x'} • Puerto TCP {sys.listenPort}
                  </div>
                </div>
                <div className="p-3 rounded-lg bg-[#0b121e] border border-slate-800">
                  <div className="text-slate-400">Binario FFmpeg Activo</div>
                  <div className="font-mono text-cyan-300 text-[11px] truncate mt-0.5" title={t.ffmpegBin}>
                    {t.ffmpegBin}
                  </div>
                </div>
                <div className="p-3 rounded-lg bg-[#0b121e] border border-slate-800">
                  <div className="text-slate-400">Base de Datos SQLite (WAL)</div>
                  <div className="font-mono text-white font-semibold mt-0.5">
                    {sys.dbSizeKb} KB • {t.xuiCoexistence ? 'Coexistencia XUI.one Activa' : 'Modo Dedicado'}
                  </div>
                </div>
              </div>

              <div className="pt-2 border-t border-slate-800">
                <div className="text-xs font-semibold text-slate-300 mb-2.5 flex items-center gap-1.5">
                  <Wrench className="w-3.5 h-3.5 text-amber-400" />
                  Acciones de Mantenimiento & Limpieza para Producción
                </div>
                <div className="flex flex-wrap gap-2 text-xs">
                  <button
                    onClick={() => runMaintenance('restart_streams')}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-600/25 hover:bg-emerald-700 text-emerald-200 hover:text-white border border-emerald-500/35 font-semibold transition"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    Reiniciar Motor Live & 24/7 (Reinicio Real)
                  </button>
                  <button
                    onClick={() => runMaintenance('clear_connections')}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-amber-500/15 hover:bg-amber-500/30 text-amber-300 border border-amber-500/30 font-semibold transition"
                  >
                    Purgar Conexiones Fantasma
                  </button>
                  <button
                    onClick={() => runMaintenance('vacuum_db')}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-500/15 hover:bg-emerald-600/30 text-emerald-300 border border-emerald-500/30 font-semibold transition"
                  >
                    <Database className="w-3.5 h-3.5" />
                    Optimizar SQLite (VACUUM)
                  </button>
                  <button
                    onClick={() => runMaintenance('purge_demo_data')}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-rose-500/20 hover:bg-rose-600 text-rose-200 hover:text-white border border-rose-500/40 font-semibold transition"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Purgar Datos Demo (Modo Limpio)
                  </button>
                </div>
              </div>
            </div>

            {/* General Panel Settings */}
            <div className="lg:col-span-5 rounded-lg bg-[#101824] border border-slate-800/80 p-5 space-y-4">
              <h2 className="text-sm font-bold text-white flex items-center gap-2">
                <Sliders className="w-4 h-4 text-cyan-400" />
                Ajustes Globales & Algoritmo Load Balancer
              </h2>

              <form onSubmit={handleSaveSettings} className="space-y-3 text-xs">
                <div>
                  <label className="block text-slate-400 mb-1">Nombre del Panel / Marca</label>
                  <input
                    type="text"
                    value={settingsForm.panel_name}
                    onChange={(e) => setSettingsForm({ ...settingsForm, panel_name: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg bg-[#0b121e] border border-slate-700 text-white"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-slate-400 mb-1">Formato M3U por defecto</label>
                    <select
                      value={settingsForm.default_output_format}
                      onChange={(e) => setSettingsForm({ ...settingsForm, default_output_format: e.target.value })}
                      className="w-full px-3 py-2 rounded-lg bg-[#0b121e] border border-slate-700 text-white"
                    >
                      <option value="ts">MPEG-TS (.ts) — recomendado</option>
                      <option value="hls">HLS (.m3u8) — secundario / pruebas</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-slate-400 mb-1">Enrutamiento Edge LB</label>
                    <select
                      value={settingsForm.lb_routing_mode}
                      onChange={(e) => setSettingsForm({ ...settingsForm, lb_routing_mode: e.target.value })}
                      className="w-full px-3 py-2 rounded-lg bg-[#0b121e] border border-slate-700 text-white"
                    >
                      <option value="load">Menor Carga CPU/Conns</option>
                      <option value="geoip">GeoIP por País</option>
                      <option value="isp">Afinidad por ISP</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-slate-400 mb-1">Capacidad del maestro (Mbps)</label>
                    <input
                      type="number"
                      value={settingsForm.master_max_bandwidth_mbps}
                      onChange={(e) =>
                        setSettingsForm({ ...settingsForm, master_max_bandwidth_mbps: e.target.value })
                      }
                      className="w-full px-3 py-2 rounded-lg bg-[#0b121e] border border-slate-700 text-white font-mono"
                    />
                    <p className="text-[10px] text-slate-500 mt-1">
                      Tope de salida de este panel para el reparto (800 = 1 Gbps con margen).
                    </p>
                  </div>
                  <div>
                    <label className="block text-slate-400 mb-1">Repartir a los balancers desde</label>
                    <div className="flex items-center gap-2">
                      <input
                        type="number"
                        min="0"
                        max="95"
                        value={settingsForm.lb_master_offload_pct}
                        onChange={(e) =>
                          setSettingsForm({ ...settingsForm, lb_master_offload_pct: e.target.value })
                        }
                        className="w-24 px-3 py-2 rounded-lg bg-[#0b121e] border border-slate-700 text-white font-mono"
                      />
                      <span className="text-[11px] text-slate-400">% del maestro</span>
                    </div>
                    <p className="text-[10px] text-slate-500 mt-1">
                      0 = repartir siempre entre maestro y nodos; 70 = el maestro sólo suelta clientes al pasar del 70 %.
                    </p>
                  </div>
                </div>

                <div>
                  <label className="block text-slate-400 mb-1">Modo Entrega Canales en Vivo (Stream Shield)</label>
                  <select
                    value={settingsForm.proxy_direct_ts}
                    onChange={(e) => setSettingsForm({ ...settingsForm, proxy_direct_ts: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg bg-[#0b121e] border border-slate-700 text-white"
                  >
                    <option value="true">Stream Shield Proxy Activo (Oculta URLs de Proveedor & Resuelve IP-Lock)</option>
                    <option value="false">Redirección Directa 302 (Ahorro de Ancho de Banda del VPS)</option>
                  </select>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-slate-400 mb-1">Zona Horaria EPG</label>
                    <input
                      type="text"
                      value={settingsForm.server_timezone}
                      onChange={(e) => setSettingsForm({ ...settingsForm, server_timezone: e.target.value })}
                      className="w-full px-3 py-2 rounded-lg bg-[#0b121e] border border-slate-700 text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-400 mb-1">Límite Peticiones/min</label>
                    <input
                      type="number"
                      value={settingsForm.flood_limit_per_min}
                      onChange={(e) => setSettingsForm({ ...settingsForm, flood_limit_per_min: e.target.value })}
                      className="w-full px-3 py-2 rounded-lg bg-[#0b121e] border border-slate-700 text-white"
                    />
                  </div>
                </div>

                <div className="rounded-lg border border-slate-800 bg-[#0b121e] p-3 space-y-2">
                  <label className="block text-slate-400 mb-1">
                    Dominio de los streams / video (puerto de salida)
                  </label>
                  <input aria-label="http://live-stream.midominio.com   (vacío = mismo dominio del panel)"
                    type="text"
                    value={settingsForm.public_stream_base}
                    onChange={(e) => setSettingsForm({ ...settingsForm, public_stream_base: e.target.value })}
                    placeholder="http://live-stream.midominio.com   (vacío = mismo dominio del panel)"
                    className="w-full px-3 py-2 rounded-lg bg-[#101824] border border-slate-700 text-white font-mono text-[11px]"
                  />
                  <div className="flex flex-wrap gap-1.5">
                    {[
                      { label: 'Automático (seguir la petición)', value: '' },
                      { label: 'Puerto 80', value: 'http://' },
                      { label: 'Puerto 443 (HTTPS)', value: 'https://' }
                    ].map((preset) => (
                      <button
                        key={preset.label}
                        type="button"
                        onClick={() =>
                          setSettingsForm({
                            ...settingsForm,
                            public_stream_base:
                              preset.value === '' ? '' : preset.value + settingsForm.public_stream_base.replace(/^https?:\/\//i, '')
                          })
                        }
                        className="px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-[10px] font-semibold"
                      >
                        {preset.label}
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() => setSettingsForm({ ...settingsForm, public_stream_base: '' })}
                      className="px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-[10px] font-semibold"
                    >
                      Limpiar
                    </button>
                  </div>
                  <p className="text-[10px] leading-relaxed text-slate-500">
                    Todos los enlaces de video (lista M3U, <code>.m3u8</code>, <code>.ts</code>, VOD, catch-up y el
                    <code> server_info </code> de la API Xtream) se construyen con esta base. Si se deja vacío, salen por el
                    mismo dominio y puerto con el que el cliente pide la lista (dominio sin puerto → 80, https → 443).
                    Para video usa un subdominio <b className="text-amber-300">DNS only (gris)</b> en Cloudflare, nunca el
                    naranja.
                  </p>
                </div>

                <button
                  type="submit"
                  className="w-full py-2 rounded-lg bg-emerald-700 hover:bg-emerald-600 text-white font-semibold inline-flex items-center justify-center gap-1.5"
                >
                  <Save className="w-3.5 h-3.5" /> Guardar Ajustes Globales
                </button>
              </form>
            </div>
          </div>

          {/* FFmpeg Efficiency Engine */}
          <div className="rounded-lg bg-[#101824] border border-slate-800/80 p-5 space-y-4">
            <h3 className="text-sm font-bold text-white flex items-center gap-2">
              <Zap className="w-4 h-4 text-amber-400" />
              Optimización FFmpeg (Motor de Streaming Masivo)
            </h3>
            <p className="text-[11px] text-slate-500">
              Métricas y reparación rápida. Los ajustes finos del motor (sonda, ventana HLS, RAMDisk, tailer y
              comando real de FFmpeg) están en la sección <b className="text-slate-300">Motor FFmpeg</b> del menú
              lateral.
            </p>

            <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-2.5 text-xs">
              {[
                { label: 'Procesos FFmpeg', value: ffEff ? ffEff.activeFfmpegProcesses : '—' },
                { label: 'Hilos Totales', value: ffEff ? ffEff.totalFfmpegThreads : '—' },
                { label: 'RAM FFmpeg', value: ffEff ? `${ffEff.totalFfmpegRssMb} MB` : '—' },
                { label: 'RAM por Canal', value: ffEff ? `${ffEff.avgRssMbPerChannel} MB` : '—' },
                { label: 'Prefijo HLS', value: ffEff?.hlsIsRamDisk ? 'RAMDisk' : 'Disco', good: Boolean(ffEff?.hlsIsRamDisk) },
                {
                  label: 'RAMDisk Libre',
                  value: ffEff ? `${ffEff.hlsFreeMb} / ${ffEff.hlsNeededMb} MB` : '—',
                  good: ffEff ? ffEff.hlsFreeMb >= ffEff.hlsNeededMb : false
                },
                { label: 'Pipe TS', value: ffForm.tsPipeMode === 'always' ? 'Siempre' : ffForm.tsPipeMode === 'never' ? 'Nunca' : 'Auto (Troncal)' }
              ].map((box) => (
                <div key={box.label} className="p-3 rounded-lg bg-[#0b121e] border border-slate-800">
                  <div className="text-slate-400">{box.label}</div>
                  <div className={`font-mono font-semibold mt-0.5 ${box.good ? 'text-emerald-300' : 'text-white'}`}>
                    {String(box.value)}
                  </div>
                </div>
              ))}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
              <div>
                <label className="block text-slate-400 mb-1 flex items-center gap-1.5">
                  <Gauge className="w-3.5 h-3.5 text-cyan-400" /> Salida MPEG-TS continua (pipe:1)
                </label>
                <select
                  value={ffForm.tsPipeMode}
                  onChange={(e) => setFfForm({ ...ffForm, tsPipeMode: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg bg-[#0b121e] border border-slate-700 text-white"
                >
                  <option value="auto">Auto — Solo canales troncales Flussonic (Recomendado · menos CPU)</option>
                  <option value="always">Siempre — Todos los canales (máxima compatibilidad .ts, más CPU)</option>
                  <option value="never">Nunca — 100% HLS RAMDisk (máximo ahorro de CPU y RAM)</option>
                </select>
                <div className="text-[11px] text-slate-500 mt-1">
                  En <b>Auto</b> o <b>Nunca</b> FFmpeg escribe HLS nativo en /dev/shm y cierra stdout: cero copias
                  de MPEG-TS hacia Node.js.
                </div>
              </div>
              <div>
                <label className="block text-slate-400 mb-1">Tope de hilos por encoder H.264 (libx264)</label>
                <select
                  value={ffForm.h264Threads}
                  onChange={(e) => setFfForm({ ...ffForm, h264Threads: Number(e.target.value) })}
                  className="w-full px-3 py-2 rounded-lg bg-[#0b121e] border border-slate-700 text-white"
                >
                  <option value={1}>1 hilo (máximo ahorro · 200+ canales)</option>
                  <option value={2}>2 hilos (equilibrado · recomendado)</option>
                  <option value={4}>4 hilos (más calidad y FPS)</option>
                  <option value={8}>8 hilos (pocos canales 4K)</option>
                </select>
                <div className="text-[11px] text-slate-500 mt-1">
                  Sin este tope FFmpeg abre 1.5 × núcleos por canal (24–72 hilos por canal en un Xeon), saturando la
                  caché L3 y subiendo el consumo eléctrico.
                </div>
              </div>
            </div>

            {(ffEff?.stalledStreams > 0 || (ffEff?.hlsIsRamDisk && ffEff?.hlsFreeMb < ffEff?.hlsNeededMb)) && (
              <div className="space-y-2">
                {ffEff?.stalledStreams > 0 && (
                  <div className="p-3 rounded-lg bg-rose-500/10 border border-rose-500/40 text-xs flex flex-wrap items-center justify-between gap-2">
                    <span className="text-rose-200 font-semibold flex items-center gap-1.5">
                      <AlertTriangle className="w-4 h-4" />
                      {ffEff.stalledStreams} canal(es) congelado(s): FFmpeg sin proceso o HLS sin avanzar más de 20 s
                    </span>
                    <button
                      onClick={() => runMaintenance('restart_stalled_streams')}
                      className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white font-semibold"
                    >
                      Reparar Solo Canales Congelados
                    </button>
                  </div>
                )}
                {ffEff?.hlsIsRamDisk && ffEff?.hlsFreeMb < ffEff?.hlsNeededMb && (
                  <div className="p-3 rounded-lg bg-amber-500/10 border border-amber-500/40 text-xs text-amber-200">
                    <b>Aviso de RAM para HLS:</b> el RAMDisk tiene {ffEff.hlsFreeMb} MB libres y la ventana HLS de tus
                    canales necesita ~{ffEff.hlsNeededMb} MB. Los canales excedentes pasan automáticamente a disco para
                    evitar cortes por falta de espacio (ENOSPC). Amplía <code>/dev/shm</code> o usa menos canales en
                    transcodificación.
                  </div>
                )}
              </div>
            )}

            {Array.isArray(ffEff?.workers) && ffEff.workers.length > 0 && (
              <div className="text-xs">
                <div className="text-slate-400 mb-1.5 font-semibold">Estado por Canal (los más atrasados primero)</div>
                <div className="max-h-52 overflow-y-auto rounded-lg border border-slate-800 divide-y divide-slate-800/70">
                  {ffEff.workers.slice(0, 25).map((w) => {
                    const bad = !w.pid || (w.hlsAgeSec !== null && w.hlsAgeSec > 20);
                    return (
                      <div
                        key={w.key}
                        className={`px-3 py-1.5 flex items-center justify-between gap-3 font-mono text-[11px] ${
                          bad ? 'bg-rose-500/10 text-rose-200' : 'text-slate-300'
                        }`}
                      >
                        <span className="truncate">{w.key}</span>
                        <span className="shrink-0">
                          PID {w.pid || '—'} · HLS {w.hlsAgeSec === null ? 'sin manifiesto' : `${w.hlsAgeSec}s`} ·
                          reinicios {w.restarts} · .ts {w.subscribers}
                        </span>
                      </div>
                    );
                  })}
                </div>
                {ffEff.workers.some((w) => w.lastError) && (
                  <div className="text-[11px] text-slate-500 mt-1.5">
                    Último error FFmpeg:{' '}
                    <span className="font-mono text-slate-400">
                      {ffEff.workers.find((w) => w.lastError)?.lastError}
                    </span>
                  </div>
                )}
              </div>
            )}

            {ffEff?.optimizations?.length > 0 && (
              <ul className="text-[11px] text-slate-400 space-y-1 list-disc pl-5">
                {ffEff.optimizations.map((opt) => (
                  <li key={opt}>{opt}</li>
                ))}
              </ul>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
              <button
                onClick={() => runMaintenance('restart_stalled_streams')}
                className="py-2 rounded-lg bg-rose-600/20 hover:bg-rose-600 text-rose-200 hover:text-white border border-rose-500/40 font-semibold inline-flex items-center justify-center gap-1.5 text-xs"
              >
                <AlertTriangle className="w-3.5 h-3.5" /> Reparar Canales Congelados
              </button>
              <button
                onClick={() => runMaintenance('relay_direct_copy_streams')}
                className="py-2 rounded-lg bg-cyan-600/20 hover:bg-cyan-600 text-cyan-200 hover:text-white border border-cyan-500/40 font-semibold inline-flex items-center justify-center gap-1.5 text-xs"
              >
                <Zap className="w-3.5 h-3.5" /> Copy/Copy sin nivelador → Relay Directo (0 % CPU)
              </button>
            </div>

            <button
              onClick={handleSaveFfmpegEfficiency}
              className="w-full py-2 rounded-lg bg-amber-600 hover:bg-amber-500 text-white font-semibold inline-flex items-center justify-center gap-1.5 text-xs"
            >
              <Zap className="w-3.5 h-3.5" /> Aplicar Optimización y Reiniciar Motor FFmpeg (Escalonado)
            </button>
          </div>

          {/* Nginx + SSL Let's Encrypt Configurator */}
          <div className="rounded-lg bg-[#101824] border border-slate-800/80 p-5 space-y-4">
            <h3 className="text-sm font-bold text-white flex items-center gap-2">
              <Lock className="w-4 h-4 text-emerald-400" />
              Configurador Automático Dominio HTTPS / SSL Let's Encrypt (Compatible XUI.one)
            </h3>
            <form onSubmit={generateSslConfig} className="flex flex-wrap gap-2 text-xs">
              <input aria-label="Ej. tv.midominio.com"
                type="text"
                value={sslDomain}
                onChange={(e) => setSslDomain(e.target.value)}
                placeholder="Ej. tv.midominio.com"
                className="flex-1 min-w-[240px] px-3 py-2 rounded-lg bg-[#0b121e] border border-slate-700 text-white font-mono"
              />
              <button
                type="submit"
                className="px-4 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-600 text-white font-semibold"
              >
                Generar Configuración HTTPS & Comando CLI
              </button>
            </form>

            {sslData && (
              <div className="space-y-3 text-xs">
                <div className="p-3 rounded-lg bg-[#0b121e] border border-emerald-500/30 flex items-center justify-between gap-2">
                  <code className="text-emerald-300 font-mono break-all">{sslData.cliCommand}</code>
                  <button
                    onClick={() => copyText('ssl-cli', sslData.cliCommand)}
                    className="px-3 py-1.5 rounded-lg bg-emerald-700 text-white font-semibold shrink-0"
                  >
                    {copiedKey === 'ssl-cli' ? 'Copiado' : 'Copiar CLI'}
                  </button>
                </div>
                <pre className="p-3.5 rounded-lg bg-[#070b13] border border-slate-800 text-[11px] font-mono text-slate-300 overflow-x-auto">
                  {sslData.nginxConf}
                </pre>
              </div>
            )}
          </div>

          {/* System Administrators Management & Password Change */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-6 rounded-lg bg-[#101824] border border-slate-800/80 p-5 space-y-4">
              <h3 className="text-sm font-bold text-white flex items-center gap-2">
                <Key className="w-4 h-4 text-amber-400" />
                Cambiar Contraseña de Administrador
              </h3>

              <form onSubmit={handleChangeAdminPwd} className="space-y-3 text-xs">
                <div>
                  <label className="block text-slate-400 mb-1">Cuenta Super Admin</label>
                  <select
                    value={pwdTargetId}
                    onChange={(e) => setPwdTargetId(Number(e.target.value))}
                    className="w-full px-3 py-2 rounded-lg bg-[#0b121e] border border-slate-700 text-white"
                  >
                    {(sys.admins || []).map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.username} ({a.email || a.notes})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-slate-400 mb-1">Nueva Contraseña Segura *</label>
                  <input aria-label="Mínimo 5 caracteres..."
                    type="password"
                    required
                    minLength={5}
                    value={newPwd}
                    onChange={(e) => setNewPwd(e.target.value)}
                    placeholder="Mínimo 5 caracteres..."
                    className="w-full px-3 py-2 rounded-lg bg-[#0b121e] border border-slate-700 text-white"
                  />
                </div>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold"
                >
                  Actualizar Contraseña Admin
                </button>
              </form>
            </div>

            <div className="lg:col-span-6 rounded-lg bg-[#101824] border border-slate-800/80 p-5 space-y-4">
              <h3 className="text-sm font-bold text-white flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-emerald-400" />
                Agregar Nuevo Administrador del Sistema
              </h3>

              <form onSubmit={handleCreateAdmin} className="grid grid-cols-2 gap-3 text-xs">
                <input aria-label="Usuario nuevo admin"
                  type="text"
                  required
                  placeholder="Usuario nuevo admin"
                  value={newAdmin.username}
                  onChange={(e) => setNewAdmin({ ...newAdmin, username: e.target.value })}
                  className="px-3 py-2 rounded-lg bg-[#0b121e] border border-slate-700 text-white"
                />
                <input aria-label="Contraseña"
                  type="password"
                  required
                  placeholder="Contraseña"
                  value={newAdmin.password}
                  onChange={(e) => setNewAdmin({ ...newAdmin, password: e.target.value })}
                  className="px-3 py-2 rounded-lg bg-[#0b121e] border border-slate-700 text-white"
                />
                <input aria-label="Correo (opcional)"
                  type="email"
                  placeholder="Correo (opcional)"
                  value={newAdmin.email}
                  onChange={(e) => setNewAdmin({ ...newAdmin, email: e.target.value })}
                  className="px-3 py-2 rounded-lg bg-[#0b121e] border border-slate-700 text-white"
                />
                <button
                  type="submit"
                  className="px-4 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-600 text-white font-semibold"
                >
                  + Crear Admin
                </button>
              </form>

              <div className="space-y-1.5 text-xs pt-1">
                {(sys.admins || []).map((a) => (
                  <div
                    key={a.id}
                    className="px-3 py-2 rounded-lg bg-[#0b121e] border border-slate-800 flex items-center justify-between"
                  >
                    <div>
                      <span className="font-semibold text-white">{a.username}</span>{' '}
                      <span className="text-slate-400">• {a.notes || 'Super Admin'}</span>
                    </div>
                    <span className="px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 text-[10px] font-bold">
                      ROOT PANEL
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: CLUSTER EDGE LB & FFMPEG PROFILES */}
      {subTab === 'cluster' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 rounded-lg bg-[#101824] border border-slate-800/80 p-5 space-y-4">
            <div>
              <h2 className="text-sm font-bold text-white flex items-center gap-2">
                <Server className="w-4 h-4 text-emerald-400" />
                Balancers con ancho de banda propio (caché de segmentos)
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Escribe la IP y la clave del VPS y el panel lo instala solo. Cada nodo cachea los segmentos y sirve a sus
                clientes: su 1 Gbps <b className="text-slate-300">se suma</b> al del maestro. Cuando un nodo se llena, el panel
                reparte al que esté más libre (maestro incluido).
              </p>
              <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px]">
                <span className="px-2 py-1 rounded-lg bg-[#0b121e] border border-slate-800 font-mono text-slate-300">
                  Maestro: {Number(sys.egressMbps || 0).toFixed(1)} / {sys.masterMaxBandwidthMbps || 800} Mbps
                </span>
                <span className="text-slate-500">
                  {(sys.servers || []).filter((x) => !x.is_main).length} balancer(es) registrados
                </span>
              </div>
            </div>

            <div className="rounded-lg bg-[#0b121e] border border-slate-800 p-3 space-y-2 text-xs">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <div className="font-semibold text-white">Reparto de canales entre nodos</div>
                  <p className="text-[11px] text-slate-400">
                    Cada nodo pide al maestro <b>una copia por canal</b> que sirva. Repartiendo los canales, el maestro sube
                    una vez por canal en total y no multiplica su 1 Gbps por cada balancer.
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={assignBusy || (sys.servers || []).filter((x) => !x.is_main).length === 0}
                    onClick={autoBalanceStreams}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-600 disabled:opacity-40 text-white font-semibold text-[11px]"
                  >
                    <RefreshCw className="w-3.5 h-3.5" /> Repartir automáticamente
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap gap-2">
                {(assign || []).map((n) => (
                  <span
                    key={n.id}
                    className={`px-2 py-1 rounded-lg border font-mono text-[11px] ${
                      n.is_main ? 'border-slate-700 text-slate-300 bg-[#0b1120]' : 'border-emerald-500/30 text-emerald-200 bg-emerald-500/10'
                    }`}
                  >
                    {n.is_main ? 'Maestro' : n.name}: <b>{n.streams}</b> canal(es)
                    {!n.is_main && (
                      <>
                        {' '}
                        <button aria-label="Poner todos los canales en este nodo"
                          type="button"
                          onClick={() => assignAllToNode(n.id)}
                          className="underline hover:text-white"
                          title="Poner todos los canales en este nodo"
                        >
                          todos
                        </button>
                        {' · '}
                        <button aria-label="Devolver sus canales al maestro"
                          type="button"
                          onClick={() => releaseNodeStreams(n.id)}
                          className="underline hover:text-white"
                          title="Devolver sus canales al maestro"
                        >
                          liberar
                        </button>
                      </>
                    )}
                  </span>
                ))}
              </div>

              {assignMsg && (
                <div
                  className={`p-2 rounded-lg border text-[11px] ${
                    assignMsg.ok
                      ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                      : 'bg-rose-500/10 border-rose-500/30 text-rose-300'
                  }`}
                >
                  {assignMsg.text}
                </div>
              )}
            </div>

            <form onSubmit={installBalancer} className="rounded-lg bg-[#0b121e] border border-slate-800 p-3 space-y-2 text-xs">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                <input aria-label="Nombre (ej. Balancer MX-2)"
                  type="text"
                  placeholder="Nombre (ej. Balancer MX-2)"
                  value={balForm.name}
                  onChange={(e) => setBalForm({ ...balForm, name: e.target.value })}
                  className="px-3 py-2 rounded-lg bg-[#070b13] border border-slate-700 text-white"
                />
                <input aria-label="IP o dominio del VPS"
                  type="text"
                  placeholder="IP o dominio del VPS"
                  value={balForm.host}
                  onChange={(e) => setBalForm({ ...balForm, host: e.target.value })}
                  className="px-3 py-2 rounded-lg bg-[#070b13] border border-slate-700 text-white font-mono"
                />
                <input aria-label="Puerto del nodo"
                  type="number"
                  placeholder="Puerto del nodo"
                  value={balForm.port}
                  onChange={(e) => setBalForm({ ...balForm, port: Number(e.target.value) })}
                  className="px-3 py-2 rounded-lg bg-[#070b13] border border-slate-700 text-white font-mono"
                />
                <input aria-label="Mbps del VPS"
                  type="number"
                  title="Capacidad de subida del VPS en Mbps (800 = 1 Gbps con margen)"
                  placeholder="Mbps del VPS"
                  value={balForm.max_bandwidth_mbps}
                  onChange={(e) => setBalForm({ ...balForm, max_bandwidth_mbps: Number(e.target.value) })}
                  className="px-3 py-2 rounded-lg bg-[#070b13] border border-slate-700 text-white font-mono"
                />
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                <input aria-label="Puerto SSH"
                  type="number"
                  placeholder="Puerto SSH"
                  value={balForm.ssh_port}
                  onChange={(e) => setBalForm({ ...balForm, ssh_port: Number(e.target.value) })}
                  className="px-3 py-2 rounded-lg bg-[#070b13] border border-slate-700 text-white font-mono"
                />
                <input aria-label="Usuario SSH (root)"
                  type="text"
                  placeholder="Usuario SSH (root)"
                  value={balForm.ssh_user}
                  onChange={(e) => setBalForm({ ...balForm, ssh_user: e.target.value })}
                  className="px-3 py-2 rounded-lg bg-[#070b13] border border-slate-700 text-white font-mono"
                />
                <input aria-label="Contraseña SSH"
                  type="password"
                  placeholder="Contraseña SSH"
                  autoComplete="new-password"
                  value={balForm.ssh_password}
                  onChange={(e) => setBalForm({ ...balForm, ssh_password: e.target.value })}
                  className="px-3 py-2 rounded-lg bg-[#070b13] border border-slate-700 text-white font-mono"
                />
                <input aria-label="Caché MB"
                  type="number"
                  title="RAM para la caché de segmentos del nodo"
                  placeholder="Caché MB"
                  value={balForm.cache_mb}
                  onChange={(e) => setBalForm({ ...balForm, cache_mb: Number(e.target.value) })}
                  className="px-3 py-2 rounded-lg bg-[#070b13] border border-slate-700 text-white font-mono"
                />
              </div>

              <details className="rounded-lg border border-slate-800 bg-[#070b13] px-3 py-2">
                <summary className="cursor-pointer text-[11px] text-slate-400">
                  Usar clave privada SSH en vez de contraseña (opcional)
                </summary>
                <textarea aria-label="-----BEGIN OPENSSH PRIVATE KEY-----"
                  rows={3}
                  placeholder="-----BEGIN OPENSSH PRIVATE KEY-----"
                  value={balForm.ssh_key}
                  onChange={(e) => setBalForm({ ...balForm, ssh_key: e.target.value })}
                  className="mt-2 w-full px-3 py-2 rounded-lg bg-[#05080f] border border-slate-700 text-cyan-200 font-mono text-[10px]"
                />
              </details>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="submit"
                  disabled={balBusy || !balForm.host.trim()}
                  className="px-4 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-600 disabled:opacity-40 text-white font-semibold inline-flex items-center gap-1.5"
                >
                  <Download className="w-3.5 h-3.5" />
                  {balBusy ? 'Conectando…' : 'Instalar y conectar el balancer'}
                </button>
                <span className="text-[11px] text-slate-400">
                  El panel entra por SSH y deja el nodo listo (Node aislado + caché + servicio). Puedes añadir los VPS que quieras.
                </span>
              </div>

              {balError && (
                <div className="p-2.5 rounded-lg bg-rose-500/10 border border-rose-500/30 text-rose-200 text-[11px]">
                  {balError}
                </div>
              )}

              {balJob && (
                <div className="rounded-lg border border-slate-800 bg-[#05080f] p-2.5 space-y-1">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-semibold text-slate-200">
                      Instalación en {balJob.host}
                    </span>
                    <span
                      className={
                        balJob.status === 'ok'
                          ? 'text-emerald-300'
                          : balJob.status === 'error'
                            ? 'text-rose-300'
                            : 'text-amber-300'
                      }
                    >
                      {balJob.status === 'ok' ? 'Terminada' : balJob.status === 'error' ? 'Con errores' : 'Instalando…'}
                    </span>
                  </div>
                  <pre className="max-h-44 overflow-auto text-[10px] leading-relaxed text-slate-400 font-mono whitespace-pre-wrap">
                    {balJob.log || 'Conectando por SSH…'}
                  </pre>
                </div>
              )}

              {balManual && (
                <div className="rounded-lg border border-slate-800 bg-[#070b13] p-2 flex items-center justify-between gap-2">
                  <code className="text-[10px] text-cyan-300 font-mono truncate">{balManual}</code>
                  <button
                    type="button"
                    onClick={() => copyText(`bal-manual-${balJob?.jobId || 'x'}`, balManual)}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded bg-slate-800 hover:bg-emerald-700 text-slate-200 hover:text-white shrink-0 font-semibold text-[10px]"
                  >
                    <Copy className="w-3 h-3" /> Copiar comando
                  </button>
                </div>
              )}
            </form>

            <div className="space-y-3 text-xs">
              {sys.servers.map((s) => {
                const installCmd = `curl -fsSL ${originBase}/api/lb/install.sh | sudo bash -s -- --master ${originBase} --token ${s.api_token} --port ${s.http_port || s.port || 8096}`;
                return (
                  <div
                    key={s.id}
                    className="p-3.5 rounded-lg bg-[#0b121e] border border-slate-800 space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <div className="font-semibold text-white flex items-center gap-2">
                          {s.name}
                          <span className="px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 text-[10px] font-bold uppercase">
                            {s.is_main ? 'MASTER NODE' : `EDGE • ${s.status}`}
                          </span>
                        </div>
                        <div className="text-[11px] font-mono text-slate-400 mt-0.5">
                          {s.host}:{s.http_port || s.port} •{' '}
                          <b className="text-slate-200">
                            {Number(s.bandwidth_mbps || 0).toFixed(1)}/{s.max_bandwidth_mbps || 800} Mbps
                          </b>{' '}
                          • CPU {s.cpu_usage || 0}% • RAM {s.ram_usage || 0}% • Conns {s.active_conns || 0}/{s.max_clients}
                          {s.cache_hit_pct ? ` • Caché ${s.cache_hit_pct}%` : ''}
                          {s.edge_version ? ` • v${s.edge_version}` : ''}
                          {s.install_status === 'running' ? ' • Instalando…' : ''}
                          {s.install_status === 'error' ? ' • Falló la instalación' : ''}
                          {s.last_heartbeat_at ? ` • Latido: ${s.last_heartbeat_at}` : ''}
                        </div>
                      </div>
                      {!s.is_main && (
                        <button
                          onClick={async () => {
                            await apiFetch(`/api/servers/${s.id}`, { method: 'DELETE' });
                            loadAll();
                          }}
                          className="p-1.5 rounded bg-rose-500/15 text-rose-300"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>

                    {!s.is_main && s.api_token && (
                      <div className="p-2.5 rounded-lg bg-[#070b13] border border-slate-800 flex items-center justify-between gap-2">
                        <code className="text-[11px] text-cyan-300 font-mono truncate">{installCmd}</code>
                        <button
                          onClick={() => copyText(`edge-${s.id}`, installCmd)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-slate-800 hover:bg-emerald-700 text-slate-200 hover:text-white shrink-0 font-semibold"
                        >
                          {copiedKey === `edge-${s.id}` ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                          {copiedKey === `edge-${s.id}` ? 'Copiado' : '1-Click Install'}
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          <div className="lg:col-span-5 rounded-lg bg-[#101824] border border-slate-800/80 p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-white flex items-center gap-2">
                <Sliders className="w-4 h-4 text-cyan-400" />
                Perfiles Hardware FFmpeg (Zero Latency / NVENC / CPU)
              </h2>
              {editingProfId && (
                <button
                  type="button"
                  onClick={cancelEditProfile}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-800 text-slate-300 hover:text-white text-[11px]"
                >
                  <X className="w-3.5 h-3.5" /> Cancelar edición
                </button>
              )}
            </div>

            <form
              onSubmit={addProfile}
              className={`p-3.5 rounded-lg border space-y-2.5 text-xs ${
                editingProfId
                  ? 'bg-emerald-950/25 border-emerald-500/40'
                  : 'bg-[#090e1a]/60 border-slate-800'
              }`}
            >
              <div className="flex items-center justify-between text-[11px] font-semibold">
                <span className={editingProfId ? 'text-emerald-300' : 'text-slate-300'}>
                  {editingProfId ? `Editando Perfil #${editingProfId}` : '+ Crear Perfil FFmpeg'}
                </span>
                <div className="flex items-center gap-1 flex-wrap">
                  <button
                    type="button"
                    onClick={() =>
                      setProfForm({
                        name: 'Copy / Copy (Bitrate Original · Zero CPU)',
                        video_codec: 'copy',
                        audio_codec: 'copy',
                        video_bitrate: 'source',
                        audio_bitrate: 'copy',
                        resolution: 'source',
                        preset: 'none',
                        hwaccel: 'none',
                        extra_flags: '-fflags +genpts+igndts+nobuffer -max_muxing_queue_size 1024'
                      })
                    }
                    className="px-2 py-0.5 rounded font-mono text-[10px] border bg-emerald-500/20 text-emerald-300 border-emerald-500/40"
                  >
                    ⚡ Copy/Copy (Bitrate Original)
                  </button>
                  {profForm.video_codec !== 'copy' &&
                    [
                      { label: '1.5M', br: '1500k', flags: '-tune zerolatency -maxrate 1500k -bufsize 3000k' },
                      { label: '2.5M', br: '2500k', flags: '-tune zerolatency -maxrate 2500k -bufsize 5000k' },
                      { label: '4.0M', br: '4000k', flags: '-tune zerolatency -maxrate 4000k -bufsize 8000k' }
                    ].map((q) => (
                      <button
                        key={q.label}
                        type="button"
                        onClick={() =>
                          setProfForm({
                            ...profForm,
                            video_bitrate: q.br,
                            extra_flags:
                              profForm.video_codec === 'h264_nvenc'
                                ? `-rc cbr -zerolatency 1 -maxrate ${q.br} -bufsize ${parseInt(q.br, 10) * 2}k`
                                : q.flags
                          })
                        }
                        className={`px-2 py-0.5 rounded font-mono text-[10px] border transition ${
                          profForm.video_bitrate === q.br
                            ? 'bg-cyan-500/20 text-cyan-300 border-cyan-500/40'
                            : 'bg-slate-800 text-slate-400 border-slate-700 hover:text-white'
                        }`}
                      >
                        {q.label}
                      </button>
                    ))}
                </div>
              </div>

              <input aria-label="Nombre perfil (ej. Copy / Copy Bitrate Original)"
                type="text"
                required
                placeholder="Nombre perfil (ej. Copy / Copy Bitrate Original)"
                value={profForm.name}
                onChange={(e) => setProfForm({ ...profForm, name: e.target.value })}
                className="w-full px-3 py-2 rounded-lg bg-[#0b121e] border border-slate-700 text-white"
              />

              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="block text-[10px] text-slate-400 mb-1">Codec Video</label>
                  <select
                    value={profForm.video_codec}
                    onChange={(e) => {
                      const vc = e.target.value;
                      const isCopy = vc === 'copy';
                      setProfForm({
                        ...profForm,
                        video_codec: vc,
                        audio_codec: isCopy ? 'copy' : profForm.audio_codec === 'copy' ? 'aac' : profForm.audio_codec,
                        video_bitrate: isCopy ? 'source' : profForm.video_bitrate === 'source' ? '2500k' : profForm.video_bitrate,
                        audio_bitrate: isCopy ? 'copy' : profForm.audio_bitrate === 'copy' ? '128k' : profForm.audio_bitrate,
                        resolution: isCopy ? 'source' : profForm.resolution === 'source' ? '1280x720' : profForm.resolution,
                        preset: isCopy ? 'none' : profForm.preset === 'none' ? 'ultrafast' : profForm.preset,
                        hwaccel: vc === 'h264_nvenc' ? 'nvenc' : vc === 'h264_qsv' ? 'qsv' : 'none',
                        extra_flags: isCopy
                          ? '-fflags +genpts+igndts+nobuffer -max_muxing_queue_size 1024'
                          : profForm.extra_flags
                      });
                    }}
                    className="w-full px-3 py-2 rounded-lg bg-[#0b121e] border border-slate-700 text-white"
                  >
                    <option value="copy">Copy (Bitrate Original)</option>
                    <option value="libx264">CPU libx264</option>
                    <option value="h264_nvenc">NVIDIA NVENC</option>
                    <option value="h264_qsv">Intel QSV</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[10px] text-slate-400 mb-1">Codec Audio</label>
                  <select
                    value={profForm.audio_codec}
                    onChange={(e) => {
                      const ac = e.target.value;
                      setProfForm({
                        ...profForm,
                        audio_codec: ac,
                        audio_bitrate: ac === 'copy' ? 'copy' : profForm.audio_bitrate === 'copy' ? '128k' : profForm.audio_bitrate
                      });
                    }}
                    className="w-full px-3 py-2 rounded-lg bg-[#0b121e] border border-slate-700 text-white"
                  >
                    <option value="copy">Copy (Original)</option>
                    <option value="aac">AAC Estéreo</option>
                    <option value="mp2">MP2 Broadcast</option>
                    <option value="mp3">MP3</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[10px] text-slate-400 mb-1">Bitrate Video</label>
                  {profForm.video_codec === 'copy' ? (
                    <div className="w-full px-2.5 py-2 rounded-lg bg-emerald-500/10 border border-emerald-500/35 text-emerald-300 font-mono text-[11px] font-semibold">
                      source (Original)
                    </div>
                  ) : (
                    <input aria-label="2500k"
                      type="text"
                      value={profForm.video_bitrate}
                      onChange={(e) => setProfForm({ ...profForm, video_bitrate: e.target.value })}
                      placeholder="2500k"
                      className="w-full px-3 py-2 rounded-lg bg-[#0b121e] border border-slate-700 text-white font-mono"
                    />
                  )}
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="block text-[10px] text-slate-400 mb-1">Resolución</label>
                  <select
                    value={profForm.resolution}
                    disabled={profForm.video_codec === 'copy'}
                    onChange={(e) => setProfForm({ ...profForm, resolution: e.target.value })}
                    className="w-full px-2.5 py-2 rounded-lg bg-[#0b121e] border border-slate-700 text-white disabled:opacity-50"
                  >
                    <option value="source">Original (source)</option>
                    <option value="1280x720">HD 720p (1280x720)</option>
                    <option value="1920x1080">FHD 1080p (1920x1080)</option>
                    <option value="854x480">SD 480p (854x480)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[10px] text-slate-400 mb-1">Preset Velocidad</label>
                  <select
                    value={profForm.preset}
                    disabled={profForm.video_codec === 'copy'}
                    onChange={(e) => setProfForm({ ...profForm, preset: e.target.value })}
                    className="w-full px-2.5 py-2 rounded-lg bg-[#0b121e] border border-slate-700 text-white disabled:opacity-50"
                  >
                    <option value="none">none (Copy)</option>
                    <option value="ultrafast">ultrafast (Zero Latency)</option>
                    <option value="superfast">superfast</option>
                    <option value="veryfast">veryfast</option>
                    <option value="faster">faster</option>
                    <option value="p2">NVENC p2 (Ultra Low-Lat)</option>
                    <option value="p4">NVENC p4</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[10px] text-slate-400 mb-1">Audio Bitrate</label>
                  <select
                    value={profForm.audio_bitrate}
                    disabled={profForm.audio_codec === 'copy'}
                    onChange={(e) => setProfForm({ ...profForm, audio_bitrate: e.target.value })}
                    className="w-full px-2.5 py-2 rounded-lg bg-[#0b121e] border border-slate-700 text-white font-mono disabled:opacity-50"
                  >
                    <option value="copy">copy (Original)</option>
                    <option value="96k">96k</option>
                    <option value="128k">128k</option>
                    <option value="160k">160k</option>
                    <option value="192k">192k</option>
                    <option value="256k">256k</option>
                    <option value="source">source</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-[10px] text-slate-400 mb-1">
                  Flags Extra FFmpeg (ej. -tune zerolatency -maxrate 2500k -bufsize 5000k)
                </label>
                <input aria-label="-tune zerolatency -maxrate 2500k -bufsize 5000k"
                  type="text"
                  value={profForm.extra_flags}
                  onChange={(e) => setProfForm({ ...profForm, extra_flags: e.target.value })}
                  placeholder="-tune zerolatency -maxrate 2500k -bufsize 5000k"
                  className="w-full px-3 py-1.5 rounded-lg bg-[#0b121e] border border-slate-700 text-white font-mono text-[11px]"
                />
              </div>

              <div className="flex justify-end pt-1">
                <button
                  type="submit"
                  className="w-full py-2 rounded-lg bg-emerald-700 hover:bg-emerald-600 text-white font-semibold inline-flex items-center justify-center gap-1.5"
                >
                  <Save className="w-3.5 h-3.5" />
                  {editingProfId ? 'Guardar Cambios del Perfil FFmpeg' : 'Crear Perfil FFmpeg'}
                </button>
              </div>
            </form>

            <div className="space-y-2 text-xs">
              {sys.profiles.map((p) => (
                <div
                  key={p.id}
                  className={`px-3 py-2.5 rounded-lg border flex items-center justify-between gap-2 ${
                    editingProfId === p.id
                      ? 'bg-emerald-950/30 border-emerald-500/50'
                      : 'bg-[#090e1a] border-slate-800'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="font-semibold text-white truncate">{p.name}</div>
                    <div className="font-mono text-[11px] text-slate-400 truncate">
                      Video: {p.video_codec} ({p.video_bitrate}) • {p.preset} • Res: {p.resolution}
                    </div>
                    {p.extra_flags && (
                      <div className="font-mono text-[10px] text-cyan-400/90 truncate mt-0.5">
                        {p.extra_flags}
                      </div>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button aria-label="Editar Perfil FFmpeg"
                      type="button"
                      onClick={() => startEditProfile(p)}
                      title="Editar Perfil FFmpeg"
                      className="p-1.5 rounded bg-slate-800 hover:bg-emerald-700 text-slate-200 hover:text-white transition"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                    </button>
                    {p.id > 1 && (
                      <button aria-label="Eliminar Perfil"
                        type="button"
                        onClick={async () => {
                          await apiFetch(`/api/profiles/${p.id}`, { method: 'DELETE' });
                          if (editingProfId === p.id) cancelEditProfile();
                          loadAll();
                        }}
                        title="Eliminar Perfil"
                        className="p-1.5 rounded bg-rose-500/15 hover:bg-rose-500/30 text-rose-300"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: FIREWALL, STALKER MAG & AUTOMATED SNAPSHOTS */}
      {subTab === 'security' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-6 rounded-lg bg-[#101824] border border-slate-800/80 p-5 space-y-4">
            <h2 className="text-sm font-bold text-white flex items-center gap-2">
              <ShieldAlert className="w-4 h-4 text-rose-400" />
              Firewall IPv4 / IPv6 & Anti-Restreaming
            </h2>

            <form onSubmit={addFirewall} className="grid grid-cols-1 sm:grid-cols-12 gap-2 text-xs">
              <select
                value={fwForm.rule_type}
                onChange={(e) => setFwForm({ ...fwForm, rule_type: e.target.value })}
                className="sm:col-span-3 px-3 py-2 rounded-lg bg-[#0b121e] border border-slate-700 text-white"
              >
                <option value="ip">IPv4 / IPv6</option>
                <option value="user_agent">User-Agent</option>
              </select>
              <input aria-label="Ej. 203.0.113.50 o scanner"
                type="text"
                placeholder="Ej. 203.0.113.50 o scanner"
                value={fwForm.value}
                onChange={(e) => setFwForm({ ...fwForm, value: e.target.value })}
                className="sm:col-span-4 px-3 py-2 rounded-lg bg-[#0b121e] border border-slate-700 text-white font-mono"
              />
              <input aria-label="Motivo"
                type="text"
                placeholder="Motivo"
                value={fwForm.description}
                onChange={(e) => setFwForm({ ...fwForm, description: e.target.value })}
                className="sm:col-span-3 px-3 py-2 rounded-lg bg-[#0b121e] border border-slate-700 text-white"
              />
              <button
                type="submit"
                className="sm:col-span-2 px-3 py-2 rounded-lg bg-rose-600 hover:bg-rose-500 text-white font-semibold"
              >
                Bloquear
              </button>
            </form>

            <div className="space-y-2 text-xs max-h-72 overflow-y-auto">
              {sys.firewall.map((r) => (
                <div
                  key={r.id}
                  className="p-3 rounded-lg bg-[#0b121e] border border-slate-800 flex items-center justify-between"
                >
                  <div>
                    <span className="px-1.5 py-0.5 rounded bg-rose-500/20 text-rose-300 uppercase text-[10px] font-bold mr-2">
                      {r.rule_type}
                    </span>
                    <span className="font-mono text-white">{r.value}</span>
                    <div className="text-[11px] text-slate-400 mt-0.5">{r.description}</div>
                  </div>
                  <button
                    onClick={async () => {
                      await apiFetch(`/api/firewall/${r.id}`, { method: 'DELETE' });
                      loadAll();
                    }}
                    className="p-1.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-300"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </div>

          <div className="lg:col-span-6 rounded-lg bg-[#101824] border border-slate-800/80 p-5 space-y-4">
            <h2 className="text-sm font-bold text-white flex items-center gap-2">
              <Key className="w-4 h-4 text-amber-400" />
              Portal MAG Stalker (/c/) & Snapshots Diarios Automáticos
            </h2>

            <div className="p-3 rounded-lg bg-[#0b121e] border border-slate-800 text-xs space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-slate-400 font-semibold">Portal Nativo MAG / STBemu Activo:</span>
                <a
                  href="/c/"
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-emerald-400 hover:text-emerald-300 font-semibold"
                >
                  Probar /c/ <ExternalLink className="w-3.5 h-3.5" />
                </a>
              </div>
              <div className="font-mono text-emerald-300 break-all">{originBase}/c/</div>
              <div className="flex items-center justify-between pt-1 border-t border-slate-800/80">
                <span className="text-slate-400">Stalker Key: {sys.settings?.stalker_key}</span>
                <button
                  onClick={() => runMaintenance('regen_stalker_key')}
                  className="text-[11px] text-amber-400 hover:text-amber-300"
                >
                  Regenerar Key
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
              <a
                href={`/api/backup/export?token=${encodeURIComponent(getToken())}`}
                className="py-2.5 px-3 rounded-lg bg-emerald-700 hover:bg-emerald-600 text-white font-semibold flex items-center justify-center gap-2 transition"
              >
                <Download className="w-4 h-4" />
                Exportar JSON Local
              </a>

              <label className="py-2.5 px-3 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 font-semibold flex items-center justify-center gap-2 cursor-pointer transition">
                <Upload className="w-4 h-4 text-emerald-400" />
                Subir y Restaurar JSON
                <input type="file" accept=".json" onChange={handleRestoreFile} className="hidden" />
              </label>
            </div>

            <div className="pt-2 border-t border-slate-800 space-y-2.5 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-white">
                  Snapshots Automáticos en Servidor (data/backups/ — Retención 10)
                </span>
                <button
                  onClick={handleCreateSnapshot}
                  className="px-3 py-1 rounded-lg bg-emerald-700 hover:bg-emerald-600 text-white font-semibold"
                >
                  + Snapshot Ahora
                </button>
              </div>

              <div className="space-y-1.5 max-h-48 overflow-y-auto">
                {(sys.snapshots || []).map((sn) => (
                  <div
                    key={sn.filename}
                    className="px-3 py-2 rounded-lg bg-[#0b121e] border border-slate-800 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <div className="font-mono text-slate-200 truncate">{sn.filename}</div>
                      <div className="text-[10px] text-slate-500">
                        {sn.sizeKb} KB • {new Date(sn.created_at).toLocaleString()}
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        onClick={() => handleRestoreSnapshot(sn.filename)}
                        className="px-2 py-1 rounded bg-amber-500/20 hover:bg-amber-500 text-amber-300 hover:text-slate-950 font-semibold text-[10px]"
                      >
                        Restaurar
                      </button>
                      <a
                        href={`/api/backups/snapshots/${encodeURIComponent(sn.filename)}/download?token=${encodeURIComponent(getToken())}`}
                        className="p-1 rounded bg-slate-800 hover:bg-slate-700 text-cyan-300"
                        title="Descargar"
                      >
                        <Download className="w-3.5 h-3.5" />
                      </a>
                      <button
                        onClick={() => handleDeleteSnapshot(sn.filename)}
                        className="p-1 rounded bg-rose-500/15 text-rose-300"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
