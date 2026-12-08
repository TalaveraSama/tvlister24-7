// Only existing destinations are exposed. Roles hide navigation; API authorization
// remains enforced by the server, independently of this presentation layer.
const admin = ['admin'];
const both = ['admin', 'reseller'];
export const navigation = [
  { id: 'overview', label: 'General', items: [
    { id: 'dashboard', label: 'Dashboard', description: 'Resumen y monitoreo', icon: 'LayoutDashboard', roles: both }
  ] },
  { id: 'content', label: 'Contenido', items: [
    { id: 'streams', label: 'Streams en vivo', icon: 'Radio', roles: admin },
    { id: 'vod', label: 'Películas y series', icon: 'Film', roles: admin },
    { id: 'channels247', label: 'Canales 24/7', icon: 'Tv2', roles: admin },
    { id: 'epg', label: 'EPG y reportes', icon: 'CalendarClock', roles: admin }
  ] },
  { id: 'customers', label: 'Clientes y servicio', items: [
    { id: 'lines', label: 'Líneas y dispositivos', icon: 'Users', roles: both },
    { id: 'resellers', label: 'Resellers y paquetes', icon: 'UserCheck', roles: admin },
    { id: 'bouquets', label: 'Bouquets y categorías', icon: 'Layers', roles: admin }
  ] },
  { id: 'infrastructure', label: 'Infraestructura', items: [
    { id: 'system', label: 'Servidores y seguridad', icon: 'Server', roles: admin },
    { id: 'headend', label: 'Nodos de cabecera', icon: 'Cpu', roles: admin },
    { id: 'flussonic-2312', label: 'Flussonic 23.12', icon: 'Zap', roles: admin },
    { id: 'ingest-protocols', label: 'Ingesta y protocolos', icon: 'Network', roles: admin },
    { id: 'ffmpeg-engine', label: 'Motor FFmpeg', icon: 'Activity', roles: admin }
  ] },
  { id: 'management', label: 'Administración', items: [
    { id: 'xui-import', label: 'Importar XUI.one', icon: 'Database', roles: admin },
    { id: 'access-codes', label: 'Códigos de acceso', icon: 'KeyRound', roles: admin }
  ] }
];

const normalize = (text) => String(text).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
export function getNavigation(role, query = '') {
  const term = normalize(query.trim());
  return navigation.map((group) => ({
    ...group,
    items: group.items.filter((item) => item.roles.includes(role) &&
      (!term || normalize(`${group.label} ${item.label}`).includes(term)))
  })).filter((group) => group.items.length > 0);
}
