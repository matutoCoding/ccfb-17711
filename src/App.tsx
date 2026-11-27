import { useState } from 'react';
import type { PageKey } from './core/types';
import { AppProvider, useApp } from './state/AppStore';
import { Toaster } from './components/Toaster';
import { WorkpiecesPage } from './pages/WorkpiecesPage';
import { FilmsPage } from './pages/FilmsPage';
import { ProcessPage } from './pages/ProcessPage';
import { SimulationPage } from './pages/SimulationPage';
import { InspectionPage } from './pages/InspectionPage';
import { RecordsPage } from './pages/RecordsPage';

const NAV: Array<{ key: PageKey; icon: string; title: string; sub: string }> = [
  { key: 'workpieces', icon: '▣', title: '工件库', sub: 'OBJ / STL · 外观面' },
  { key: 'films', icon: '◈', title: '花纹膜库', sub: '碳纤 / 木纹 / 迷彩' },
  { key: 'process', icon: '∿', title: '浸入工艺', sub: '角度 · 速度 · 关键帧' },
  { key: 'simulation', icon: '⚙', title: '包覆推演', sub: 'GPU 质点弹簧' },
  { key: 'inspection', icon: '◎', title: '纹理检查', sub: '应变 · 撕裂 · 褶泡' },
  { key: 'records', icon: '▤', title: '工艺记录', sub: 'IndexedDB 归档' }
];

function Shell() {
  const [page, setPage] = useState<PageKey>('workpieces');
  const { ready, bootError, records, latestResult } = useApp();
  const current = NAV.find((n) => n.key === page)!;

  if (!ready) {
    return <div className="empty-state" style={{ margin: 40 }}><span className="loading-dot" /> <h3 style={{ marginTop: 14 }}>正在初始化工件与 IndexedDB…</h3></div>;
  }

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-mark">水</div>
          <div>
            <h1>水转印包覆推演系统</h1>
            <p>Hydrographics Coverage Lab · WebGL2</p>
          </div>
        </div>
        <nav className="nav">
          {NAV.map((item) => (
            <button key={item.key} className={`nav-btn ${page === item.key ? 'active' : ''}`} onClick={() => setPage(item.key)}>
              <span className="nav-icon">{item.icon}</span>
              <span><b>{item.title}</b><small>{item.sub}</small></span>
              {page === item.key && <span className="nav-dot" />}
            </button>
          ))}
        </nav>
        <div className="sidebar-foot">
          <div className="backend-card">
            <span>计算后端</span>
            <strong>WebGL2 Transform Ping-Pong + CPU BVH 安全投影</strong>
          </div>
          <div className="backend-card">
            <span>本地记录</span>
            <strong>{records.length} 条{latestResult ? ' · 已有推演结果' : ''}</strong>
          </div>
          {bootError && <div className="backend-card" style={{ borderColor: 'rgba(239,68,68,.5)' }}><strong style={{ color: '#fca5a5' }}>IndexedDB 不可用：{bootError}</strong></div>}
        </div>
      </aside>

      <main className="main">
        <header className="topbar">
          <div>
            <h2>{current.title}</h2>
            <p>{pageDescription(page)}</p>
          </div>
          <div className="top-actions">
            <span className="badge badge-green"><span className="loading-dot" style={{ width: 7, height: 7 }} /> 确定性固定步长</span>
          </div>
        </header>
        <div className="content">
          {page === 'workpieces' && <WorkpiecesPage navigate={setPage} />}
          {page === 'films' && <FilmsPage navigate={setPage} />}
          {page === 'process' && <ProcessPage navigate={setPage} />}
          {page === 'simulation' && <SimulationPage navigate={setPage} />}
          {page === 'inspection' && <InspectionPage navigate={setPage} />}
          {page === 'records' && <RecordsPage navigate={setPage} />}
        </div>
      </main>
      <Toaster />
    </div>
  );
}

function pageDescription(page: PageKey) {
  switch (page) {
    case 'workpieces': return '管理测试件与导入件，自动识别外观面、凹边和网格统计。';
    case 'films': return '程序生成花纹，设置膜厚、延展率、清漆与各向异性高光。';
    case 'process': return '配置浸入角度、速度、活化剂，并逐帧调整工件入水姿态。';
    case 'simulation': return 'GPU 质点弹簧计算膜拉伸贴附，支持多倾角并排比较。';
    case 'inspection': return '把应变场映射回原始花纹，标出拉长、扭曲、撕裂、起褶和气泡。';
    case 'records': return '参数、结果、截图与报警全部持久化到 IndexedDB。';
  }
}

export default function App() {
  return <AppProvider><Shell /></AppProvider>;
}
