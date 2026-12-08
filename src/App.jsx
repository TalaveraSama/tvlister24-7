import React, { lazy, useEffect, useState } from 'react';
import PageBoundary from './components/PageBoundary.jsx';
import { getNavigation } from './lib/navigation.js';
import { requestNavigation } from './lib/useUnsavedChanges.js';
import { apiFetch, getToken, setToken } from './lib/api.js';
import Layout from './components/Layout.jsx';
const VideoModal = lazy(() => import('./components/VideoModal.jsx'));

const LoginPage = lazy(() => import('./pages/LoginPage.jsx'));
const DashboardPage = lazy(() => import('./pages/DashboardPage.jsx'));
const LiveStreamsPage = lazy(() => import('./pages/LiveStreamsPage.jsx'));
const HeadendNodesPage = lazy(() => import('./pages/HeadendNodesPage.jsx'));
const Flussonic2312Page = lazy(() => import('./pages/Flussonic2312Page.jsx'));
const Channels247Page = lazy(() => import('./pages/Channels247Page.jsx'));
const VodPage = lazy(() => import('./pages/VodPage.jsx'));
const UsersDevicesPage = lazy(() => import('./pages/UsersDevicesPage.jsx'));
const BouquetsPage = lazy(() => import('./pages/BouquetsPage.jsx'));
const ResellersPage = lazy(() => import('./pages/ResellersPage.jsx'));
const EpgMessagesPage = lazy(() => import('./pages/EpgMessagesPage.jsx'));
const ServersSecurityPage = lazy(() => import('./pages/ServersSecurityPage.jsx'));
const FfmpegEnginePage = lazy(() => import('./pages/FfmpegEnginePage.jsx'));
const XuiImportPage = lazy(() => import('./pages/XuiImportPage.jsx'));
const IngestProtocolsPage = lazy(() => import('./pages/IngestProtocolsPage.jsx'));
const WebTvPortal = lazy(() => import('./pages/WebTvPortal.jsx'));
const AccessCodesPage = lazy(() => import('./pages/AccessCodesPage.jsx'));

export default function App() {
  const [user, setUser] = useState(null);
  const [checkingAuth, setCheckingAuth] = useState(true);
  const [activeTab, updateActiveTab] = useState('dashboard');
  const setActiveTab = (tab) => {
    if (tab !== activeTab && requestNavigation()) updateActiveTab(tab);
  };
  const openWebTv = () => { if (requestNavigation()) setWebTvMode(true); };
  const [previewItem, setPreviewItem] = useState(null);
  const [webTvMode, setWebTvMode] = useState(false);

  useEffect(() => {
    const item = getNavigation(user?.role).flatMap((group) => group.items).find((entry) => entry.id === activeTab);
    document.title = `${webTvMode ? 'WebTV' : user ? (item?.label || 'Panel') : 'Acceso'} · TVLister 24/7`;
  }, [activeTab, webTvMode, user?.role]);

  const refreshUser = async () => {
    if (!getToken()) {
      setCheckingAuth(false);
      return;
    }
    try {
      const res = await apiFetch('/api/auth/me');
      setUser(res.user);
    } catch {
      setToken('');
      setUser(null);
    } finally {
      setCheckingAuth(false);
    }
  };

  useEffect(() => {
    refreshUser();
  }, []);

  const handleLogout = () => {
    if (!requestNavigation()) return;
    setToken('');
    setUser(null);
    updateActiveTab('dashboard');
  };

  if (webTvMode) {
    return <PageBoundary><WebTvPortal onBackToAdmin={() => setWebTvMode(false)} /></PageBoundary>;
  }

  if (checkingAuth) {
    return (
      <div className="min-h-screen bg-[#090d16] flex items-center justify-center text-slate-400 text-sm">
        Iniciando motor TVLister 24/7...
      </div>
    );
  }

  if (!user) {
    return (
      <PageBoundary><LoginPage
        onLoginSuccess={(u) => {
          setUser(u);
          setActiveTab('dashboard');
        }}
        onOpenWebTv={openWebTv}
      /></PageBoundary>
    );
  }

  return (
    <>
      <Layout
        user={user}
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        onLogout={handleLogout}
        onOpenWebTv={openWebTv}
      >
        <PageBoundary key={activeTab}>
        {activeTab === 'dashboard' && (
          <DashboardPage user={user} onPreview={setPreviewItem} setActiveTab={setActiveTab} />
        )}
        {activeTab === 'streams' && user.role === 'admin' && (
          <LiveStreamsPage onPreview={setPreviewItem} onOpenXuiImport={() => setActiveTab('xui-import')} />
        )}
        {activeTab === 'headend' && user.role === 'admin' && (
          <HeadendNodesPage onPreview={setPreviewItem} />
        )}
        {activeTab === 'flussonic-2312' && user.role === 'admin' && (
          <Flussonic2312Page onPreview={setPreviewItem} />
        )}
        {activeTab === 'channels247' && user.role === 'admin' && (
          <Channels247Page onPreview={setPreviewItem} />
        )}
        {activeTab === 'vod' && user.role === 'admin' && <VodPage onPreview={setPreviewItem} />}
        {activeTab === 'lines' && (
          <UsersDevicesPage
            user={user}
            onRefreshUser={refreshUser}
            onOpenXuiImport={user.role === 'admin' ? () => setActiveTab('xui-import') : null}
          />
        )}
        {activeTab === 'bouquets' && user.role === 'admin' && <BouquetsPage />}
        {activeTab === 'resellers' && user.role === 'admin' && <ResellersPage />}
        {activeTab === 'epg' && user.role === 'admin' && <EpgMessagesPage />}
        {activeTab === 'ingest-protocols' && user.role === 'admin' && <IngestProtocolsPage />}
        {activeTab === 'xui-import' && user.role === 'admin' && (
          <XuiImportPage setActiveTab={setActiveTab} />
        )}
        {activeTab === 'ffmpeg-engine' && user.role === 'admin' && <FfmpegEnginePage />}
        {activeTab === 'access-codes' && user.role === 'admin' && <AccessCodesPage />}
        {activeTab === 'system' && user.role === 'admin' && <ServersSecurityPage />}
        </PageBoundary>
      </Layout>

      {previewItem && <PageBoundary><VideoModal item={previewItem} onClose={() => setPreviewItem(null)} /></PageBoundary>}
    </>
  );
}
