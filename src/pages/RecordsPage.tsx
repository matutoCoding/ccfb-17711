import { useMemo, useState } from 'react';
import type { PageKey, ProcessRecord } from '../core/types';
import { useApp } from '../state/AppStore';
import { AlertItem } from '../components/AlertItem';
import { Badge, Button, EmptyState, Panel, Stat } from '../components/ui';
import { toast } from '../core/toast';

export function RecordsPage({ navigate }: { navigate: (p: PageKey) => void }) {
  const { records, removeRecord, setLatestResult, setDraft } = useApp();
  const [query, setQuery] = useState('');
  const [detail, setDetail] = useState<ProcessRecord>();

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return records;
    return records.filter((r) => [r.name, r.workpieceName, r.filmName, r.notes, ...r.tags].join(' ').toLowerCase().includes(q));
  }, [records, query]);

  function openInInspection(r: ProcessRecord) {
    setLatestResult(r.result);
    setDraft(structuredClone(r.params));
    navigate('inspection');
  }

  function openInSimulation(r: ProcessRecord) {
    setLatestResult(r.result);
    setDraft(structuredClone(r.params));
    navigate('simulation');
  }

  function exportRecord(r: ProcessRecord) {
    const payload = JSON.stringify(r, typedArrayReplacer, 2);
    const url = URL.createObjectURL(new Blob([payload], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `${r.name.replace(/[\\/:*?"<>|\s]+/g, '_')}.json`;
    a.click();
    URL.revokeObjectURL(url);
    toast('success', '记录已导出 JSON');
  }

  return (
    <Panel title="工艺记录" subtitle="所有参数、应变场、报警、评分和确定性哈希均保存在浏览器 IndexedDB；不会上传到服务器。"
      right={<Badge tone="blue">{records.length} 条记录</Badge>}>
      <div className="toolbar">
        <input className="search" type="text" placeholder="搜索工件、膜、角度、标签或备注…" value={query} onChange={(e) => setQuery(e.target.value)} />
        <span className="spacer" />
        <Button onClick={() => navigate('simulation')}>新建推演</Button>
      </div>

      {filtered.length === 0 ? (
        <EmptyState icon="▤" title={records.length ? '没有匹配记录' : '还没有工艺记录'} description="运行包覆推演后会自动归档；也可以在推演页手动重复保存。" action={<Button variant="primary" onClick={() => navigate('simulation')}>前往推演</Button>} />
      ) : (
        <div className="record-list">
          {filtered.map((r) => (
            <article key={r.id} className="record-card">
              {r.result.thumbnail
                ? <img className="record-thumb" src={r.result.thumbnail} alt={r.name} />
                : <div className="record-thumb" style={{ display: 'grid', placeItems: 'center', color: 'var(--muted)' }}>No Preview</div>}
              <div>
                <h3>{r.name}</h3>
                <p>{new Date(r.createdAt).toLocaleString('zh-CN')} · {r.workpieceName} · {r.filmName}</p>
                <div className="meta-row" style={{ marginTop: 8 }}>
                  <Badge tone={r.result.metrics.qualityScore >= 85 ? 'green' : r.result.metrics.qualityScore >= 70 ? 'amber' : 'red'}>{r.result.metrics.grade} · {r.result.metrics.qualityScore}分</Badge>
                  <Badge tone="blue">{r.params.angleDeg}°</Badge>
                  <Badge tone="violet">{r.result.metrics.backend}</Badge>
                  <Badge tone="slate">覆盖 {(r.result.metrics.appearanceCoverage * 100).toFixed(1)}%</Badge>
                  <Badge tone={r.result.metrics.maxPenetrationMm === 0 ? 'green' : 'red'}>穿透 {r.result.metrics.maxPenetrationMm.toFixed(2)}mm</Badge>
                </div>
              </div>
              <div className="record-actions">
                <Button size="sm" variant="primary" onClick={() => setDetail(r)}>详情</Button>
                <Button size="sm" onClick={() => openInInspection(r)}>检查</Button>
                <Button size="sm" onClick={() => exportRecord(r)}>导出</Button>
                <Button size="sm" variant="danger" onClick={() => void removeRecord(r.id)}>删除</Button>
              </div>
            </article>
          ))}
        </div>
      )}

      {detail && (
        <div className="modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) setDetail(undefined); }}>
          <div className="modal">
            <div className="modal-header">
              <div>
                <h2>{detail.name}</h2>
                <p>{new Date(detail.createdAt).toLocaleString('zh-CN')} · 哈希 {detail.result.metrics.determinismHash}</p>
              </div>
              <button className="icon-btn" onClick={() => setDetail(undefined)}>×</button>
            </div>
            <div className="modal-body page-grid">
              {detail.result.thumbnail && <img src={detail.result.thumbnail} style={{ width: '100%', maxHeight: 360, objectFit: 'cover', borderRadius: 16, border: '1px solid var(--line)' }} />}
              <div className="stat-grid">
                <Stat label="质量评分" value={detail.result.metrics.qualityScore} tone="good" />
                <Stat label="外观覆盖" value={(detail.result.metrics.appearanceCoverage * 100).toFixed(1)} unit="%" tone="info" />
                <Stat label="推演耗时" value={(detail.result.metrics.durationMs / 1000).toFixed(1)} unit="s" />
                <Stat label="最大拉伸" value={detail.result.metrics.maxPrincipalStretch.toFixed(2)} unit="×" />
                <Stat label="撕裂" value={(detail.result.metrics.tearAreaRatio * 100).toFixed(1)} unit="%" tone="bad" />
                <Stat label="气泡" value={(detail.result.metrics.bubbleAreaRatio * 100).toFixed(1)} unit="%" tone="warn" />
              </div>
              <div className="grid-2">
                <Panel title="工艺参数">
                  <div className="kv-list">
                    <KV k="工件" v={detail.workpieceName} />
                    <KV k="花纹膜" v={detail.filmName} />
                    <KV k="浸入角 / 方位" v={`${detail.params.angleDeg}° / ${detail.params.azimuthDeg}°`} />
                    <KV k="速度" v={`${detail.params.speedMmS} mm/s`} />
                    <KV k="活化剂喷量" v={`${detail.params.activatorMlMin} mL/min`} />
                    <KV k="水温" v={`${detail.params.waterTempC} ℃`} />
                    <KV k="膜边余量" v={`${detail.params.membraneMarginMm} mm`} />
                    <KV k="网格" v={`${detail.result.cols}×${detail.result.rows}`} />
                    <KV k="固定子步" v={detail.result.metrics.steps} />
                    <KV k="关键帧" v={detail.params.keyframes.length} />
                  </div>
                </Panel>
                <Panel title={`报警（${detail.result.alerts.length}）`}>
                  <div className="alert-list" style={{ maxHeight: 330 }}>
                    {detail.result.alerts.length ? detail.result.alerts.map((a) => <AlertItem key={a.id} alert={a} />) : <EmptyState icon="✓" title="无报警" />}
                  </div>
                </Panel>
              </div>
              {detail.notes && <Panel title="备注"><p style={{ margin: 0, color: 'var(--muted)', lineHeight: 1.8 }}>{detail.notes}</p></Panel>}
              <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                <Button variant="primary" onClick={() => openInSimulation(detail)}>载入到推演页</Button>
                <Button onClick={() => openInInspection(detail)}>载入纹理检查</Button>
                <Button onClick={() => exportRecord(detail)}>导出 JSON</Button>
              </div>
            </div>
          </div>
        </div>
      )}
    </Panel>
  );
}

function KV({ k, v }: { k: string; v: React.ReactNode }) {
  return <div className="kv"><span>{k}</span><b>{v}</b></div>;
}

function typedArrayReplacer(_key: string, value: unknown) {
  if (ArrayBuffer.isView(value) && !(value instanceof DataView)) {
    return Array.from(value as unknown as ArrayLike<number>);
  }
  return value;
}
