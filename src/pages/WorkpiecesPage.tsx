import { useEffect, useRef, useState } from 'react';
import type { PageKey, Workpiece } from '../core/types';
import { useApp } from '../state/AppStore';
import { Viewport } from '../components/Viewport';
import { Badge, Button, Panel, Stat } from '../components/ui';
import type { HydroViewport } from '../render/HydroViewport';
import { parseModelFile } from '../core/meshImport';
import { createWorkpiece, createDefaultParams } from '../core/library';
import { toast } from '../core/toast';

export function WorkpiecesPage({ navigate }: { navigate: (p: PageKey) => void }) {
  const { workpieces, upsertWorkpiece, removeWorkpiece, films, draft, setDraft } = useApp();
  const [selectedId, setSelectedId] = useState(draft?.workpieceId ?? workpieces[0]?.id);
  const [importing, setImporting] = useState(false);
  const [showAppearance, setShowAppearance] = useState(true);
  const [autoFit, setAutoFit] = useState(true);
  const vpRef = useRef<HydroViewport | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const selected = workpieces.find((w) => w.id === selectedId) ?? workpieces[0];

  useEffect(() => {
    setSelectedId(draft?.workpieceId ?? workpieces[0]?.id);
  }, [draft?.workpieceId, workpieces]);

  useEffect(() => {
    if (selected && vpRef.current) {
      vpRef.current.setWorkpiece(selected);
      vpRef.current.setAppearanceOverlayVisible(showAppearance);
      vpRef.current.setWaterVisible(false);
      vpRef.current.resize();
    }
  }, [selected?.id, showAppearance]);

  async function onFile(file: File) {
    setImporting(true);
    try {
      const mesh = parseModelFile(file.name, await file.arrayBuffer(), { autoFit });
      const wp = createWorkpiece(crypto.randomUUID(), file.name.replace(/\.(obj|stl)$/i, ''), mesh, 'import', mesh.sourceFormat === 'stl' ? 'stl' : 'obj', Date.now(), mesh.notes);
      await upsertWorkpiece(wp);
      setSelectedId(wp.id);
      toast('success', '工件已导入并完成外观面识别', `${wp.stats.triangleCount.toLocaleString()} 三角面，外观面 ${(wp.stats.appearanceAreaRatio * 100).toFixed(1)}%`);
    } catch (e) {
      console.error(e);
      toast('error', '导入失败', e instanceof Error ? e.message : String(e));
    } finally {
      setImporting(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  }

  function useInProcess(wp: Workpiece) {
    const filmId = draft?.filmId ?? films[0]?.id ?? 'film-carbon-3k';
    const next = createDefaultParams(wp, filmId);
    setDraft(next);
    navigate('process');
  }

  return (
    <div className="page-grid">
      <Panel
        title="工件库 / 外观面自动识别"
        subtitle="内置门把手与带凹槽中控面板；支持 OBJ、二进制/ASCII STL。导入后自动居中、归一尺寸，并用外向可见性射线识别外观面。"
        right={
          <>
            <input ref={fileRef} type="file" accept=".obj,.stl" hidden onChange={(e) => e.target.files?.[0] && onFile(e.target.files[0])} />
            <Button variant="primary" disabled={importing} onClick={() => fileRef.current?.click()}>
              {importing ? '解析中…' : '导入 OBJ / STL'}
            </Button>
          </>
        }
      >
        <div className="toolbar" style={{ marginBottom: 12 }}>
          <label className="check-row" style={{ margin: 0 }}>
            <input type="checkbox" checked={autoFit} onChange={(e) => setAutoFit(e.target.checked)} />
            自动居中并将最长边归一到 420 mm
          </label>
          <span className="spacer" />
          <Badge tone="blue">{workpieces.length} 个工件</Badge>
        </div>

        <div className="grid-auto">
          {workpieces.map((wp) => (
            <article key={wp.id} className={`library-card ${selected?.id === wp.id ? 'selected' : ''}`} onClick={() => setSelectedId(wp.id)}>
              <div className="card-thumb" style={{ display: 'grid', placeItems: 'center', background: 'radial-gradient(circle at 50% 25%, #1e3a5f, #0b1220 70%)' }}>
                <div style={{ textAlign: 'center' }}>
                  <div style={{ fontSize: 42 }}>{wp.id.includes('panel') || wp.name.includes('面板') ? '▭' : '⌒'}</div>
                  <Badge tone={wp.source === 'builtin' ? 'violet' : 'green'}>{wp.source === 'builtin' ? '测试工件' : '已导入'}</Badge>
                </div>
              </div>
              <div className="card-body">
                <div className="card-title">
                  <h3>{wp.name}</h3>
                </div>
                <p>{wp.stats.triangleCount.toLocaleString()} 面 · {wp.stats.vertexCount.toLocaleString()} 顶点</p>
                <div className="meta-row">
                  <Badge tone="green">外观 {(wp.stats.appearanceAreaRatio * 100).toFixed(0)}%</Badge>
                  <Badge tone="amber">凹边 {wp.stats.concaveEdgeCount}</Badge>
                  {!wp.stats.closed && <Badge tone="red">非闭合</Badge>}
                </div>
                <div className="card-actions">
                  <Button size="sm" variant="primary" onClick={(e) => { e.stopPropagation(); useInProcess(wp); }}>浸入推演</Button>
                  {wp.source === 'import' && (
                    <Button size="sm" variant="danger" onClick={(e) => { e.stopPropagation(); void removeWorkpiece(wp.id); }}>删除</Button>
                  )}
                </div>
              </div>
            </article>
          ))}
        </div>
      </Panel>

      {selected && (
        <div className="grid-2">
          <Panel title={selected.name} subtitle="绿色半透明区域为自动识别出的外观面；可旋转检查凹槽、安装背侧与孔位。"
            right={<Button size="sm" onClick={() => setShowAppearance((v) => !v)}>{showAppearance ? '隐藏外观面' : '显示外观面'}</Button>}>
            <Viewport ref={vpRef} />
          </Panel>
          <Panel title="网格与可制造性摘要">
            <div className="stat-grid">
              <Stat label="三角面" value={selected.stats.triangleCount.toLocaleString()} />
              <Stat label="顶点" value={selected.stats.vertexCount.toLocaleString()} />
              <Stat label="外观面积" value={Math.round(selected.stats.appearanceAreaMm2 / 100)} unit="cm²" tone="good" />
              <Stat label="外观占比" value={(selected.stats.appearanceAreaRatio * 100).toFixed(1)} unit="%" tone="info" />
              <Stat label="检测凹边" value={selected.stats.concaveEdgeCount} tone="warn" />
              <Stat label="水密性" value={selected.stats.closed ? '闭合' : '开放边'} tone={selected.stats.closed ? 'good' : 'warn'} />
            </div>
            <div className="kv-list" style={{ marginTop: 16 }}>
              <div className="kv"><span>外形尺寸 X×Y×Z</span><b className="mono">{selected.mesh.bounds.size.map((v) => v.toFixed(1)).join(' × ')} mm</b></div>
              <div className="kv"><span>来源格式</span><b>{selected.format.toUpperCase()}</b></div>
              <div className="kv"><span>碰撞结构</span><b>Median-split BVH</b></div>
            </div>
            {selected.importNotes?.length ? (
              <div style={{ marginTop: 14 }}>
                {selected.importNotes.map((n) => <p key={n} style={{ color: 'var(--muted)', fontSize: 12, lineHeight: 1.6 }}>• {n}</p>)}
              </div>
            ) : (
              <p style={{ marginTop: 14, color: 'var(--muted)', fontSize: 12.5, lineHeight: 1.7 }}>
                示例件已包含真实凹槽与曲面边界。中控面板的长凹槽会产生凹角压缩、架空气泡和纹路剪切，是检验工艺角度的主要样件。
              </p>
            )}
            <div style={{ display: 'flex', gap: 10, marginTop: 18 }}>
              <Button variant="primary" onClick={() => useInProcess(selected)}>使用此工件配置工艺</Button>
              <Button onClick={() => navigate('simulation')}>前往推演</Button>
            </div>
          </Panel>
        </div>
      )}
    </div>
  );
}
