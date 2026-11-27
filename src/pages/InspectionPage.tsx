import { useEffect, useMemo, useRef, useState } from 'react';
import type { PageKey, SimResult } from '../core/types';
import { useApp } from '../state/AppStore';
import { Panel, Select, Badge, Button, EmptyState } from '../components/ui';
import { AlertItem } from '../components/AlertItem';
import { Viewport } from '../components/Viewport';
import type { HydroViewport } from '../render/HydroViewport';
import { createPatternCanvas, strainColor } from '../render/filmTextures';

export function InspectionPage({ navigate }: { navigate: (p: PageKey) => void }) {
  const { latestResult, records, films, workpieces, setLatestResult } = useApp();
  const [recordId, setRecordId] = useState('current');
  const result: SimResult | undefined = recordId === 'current'
    ? latestResult ?? records[0]?.result
    : records.find((r) => r.id === recordId)?.result;
  const film = films.find((f) => f.id === result?.params.filmId) ?? films[0];
  const [showPattern, setShowPattern] = useState(true);
  const [showHeat, setShowHeat] = useState(true);
  const [showGrid, setShowGrid] = useState(true);
  const [filter, setFilter] = useState<'all' | 'tear' | 'distortion' | 'wrinkle' | 'bubble' | 'concave'>('all');
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const vpRef = useRef<HydroViewport | null>(null);

  const alertTypes = useMemo(() => new Set(result?.alerts.map((a) => a.type)), [result]);
  const filteredAlerts = result?.alerts.filter((a) => filter === 'all' || a.type === filter) ?? [];

  useEffect(() => {
    if (!result || !film || !canvasRef.current) return;
    const canvas = canvasRef.current;
    const W = 1080;
    const H = Math.round(W * result.rows / result.cols);
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d')!;
    ctx.clearRect(0, 0, W, H);

    if (showPattern) {
      const pattern = createPatternCanvas(film, 1024);
      ctx.drawImage(pattern, 0, 0, W, H);
    } else {
      ctx.fillStyle = '#111827';
      ctx.fillRect(0, 0, W, H);
    }

    const cw = W / (result.cols - 1);
    const ch = H / (result.rows - 1);

    if (showHeat) {
      for (let y = 0; y < result.rows; y++) {
        for (let x = 0; x < result.cols; x++) {
          const i = y * result.cols + x;
          const strain = Math.max(0, result.strain.principalMax[i] - 1);
          let t = strain / 0.85;
          if (result.strain.flags[i] & 4) t = 1;
          else if (result.strain.flags[i] & 16) t = Math.max(t, .75);
          else if (result.strain.flags[i] & 8) t = Math.max(t, .52);
          const [r, g, b] = strainColor(Math.min(1, t));
          ctx.fillStyle = `rgba(${r},${g},${b},0.43)`;
          ctx.fillRect(x * cw - cw / 2, y * ch - ch / 2, cw + 1, ch + 1);
        }
      }
    }

    if (showGrid) {
      ctx.strokeStyle = 'rgba(255,255,255,0.16)';
      ctx.lineWidth = 1;
      for (let x = 0; x < result.cols; x += 4) {
        ctx.beginPath(); ctx.moveTo(x * cw, 0); ctx.lineTo(x * cw, H); ctx.stroke();
      }
      for (let y = 0; y < result.rows; y += 3) {
        ctx.beginPath(); ctx.moveTo(0, y * ch); ctx.lineTo(W, y * ch); ctx.stroke();
      }
    }

    // Locate alert world positions on the UV grid by nearest particle.
    for (const alert of result.alerts) {
      if (filter !== 'all' && alert.type !== filter) continue;
      let best = 0;
      let bd = Infinity;
      for (let i = 0; i < result.cols * result.rows; i++) {
        const dx = result.positions[i * 3] - alert.position[0];
        const dy = result.positions[i * 3 + 1] - alert.position[1];
        const dz = result.positions[i * 3 + 2] - alert.position[2];
        const d = dx * dx + dy * dy + dz * dz;
        if (d < bd) { bd = d; best = i; }
      }
      const x = best % result.cols;
      const y = Math.floor(best / result.cols);
      const px = x * cw;
      const py = y * ch;
      const color = alert.severity === 'high' ? '#ef4444' : alert.severity === 'medium' ? '#f59e0b' : '#3b82f6';
      ctx.beginPath();
      ctx.arc(px, py, 13, 0, Math.PI * 2);
      ctx.fillStyle = color;
      ctx.fill();
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 3;
      ctx.stroke();
      ctx.fillStyle = '#fff';
      ctx.font = 'bold 15px system-ui';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(alert.type === 'tear' ? '!' : '?', px, py + 1);
    }
  }, [result?.id, showPattern, showHeat, showGrid, filter, film]);

  const workpiece = workpieces.find((w) => w.id === result?.params.workpieceId);
  useEffect(() => {
    if (!result || !vpRef.current || !film || !workpiece) return;
    vpRef.current.setWorkpiece(workpiece, { appearanceOverlay: false });
    vpRef.current.setFilm(result, film, true);
    vpRef.current.setResultPose(result);
    vpRef.current.setWaterVisible(false);
  }, [result?.id, workpiece?.id]);

  if (!result || !film) {
    return <EmptyState icon="🔍" title="还没有可检查的推演结果" description="先运行一次包覆推演，或在工艺记录中选择历史结果。" action={<Button variant="primary" onClick={() => navigate('simulation')}>前往包覆推演</Button>} />;
  }

  return (
    <div className="page-grid grid-2">
      <Panel
        title="平面花纹应变映射"
        subtitle="按原始膜 UV 展开：颜色为主应变场，圆点为缺陷簇在膜面上的最近网格位置。"
        right={
          <Select value={recordId} onChange={setRecordId}
            options={[{ value: 'current', label: latestResult ? '当前推演结果' : '最新记录' }, ...records.slice(0, 30).map((r) => ({ value: r.id, label: r.name }))]} />
        }
      >
        <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', marginBottom: 12 }}>
          <label className="check-row"><input type="checkbox" checked={showPattern} onChange={(e) => setShowPattern(e.target.checked)} />显示花纹</label>
          <label className="check-row"><input type="checkbox" checked={showHeat} onChange={(e) => setShowHeat(e.target.checked)} />应变色斑</label>
          <label className="check-row"><input type="checkbox" checked={showGrid} onChange={(e) => setShowGrid(e.target.checked)} />网格</label>
          <span className="spacer" />
          <Button size="sm" onClick={() => setLatestResult(result)}>设为主结果</Button>
        </div>
        <canvas ref={canvasRef} className="inspection-canvas" />
        <div className="legend">
          <span><i style={{ background: '#2563eb' }} />安全</span>
          <span><i style={{ background: '#10b981' }} />轻拉</span>
          <span><i style={{ background: '#facc15' }} />明显拉长</span>
          <span><i style={{ background: '#f97316' }} />畸变/褶</span>
          <span><i style={{ background: '#dc2626' }} />撕裂/气泡</span>
        </div>
        <div className="flag-chips" style={{ marginTop: 14 }}>
          {(['all', 'tear', 'distortion', 'wrinkle', 'bubble', 'concave'] as const).map((t) => (
            <Button key={t} size="sm" variant={filter === t ? 'primary' : 'soft'} onClick={() => setFilter(t)}>
              {t === 'all' ? '全部' : ({ tear: '撕裂', distortion: '扭曲', wrinkle: '起褶', bubble: '气泡', concave: '凹角' } as const)[t]}
              {t !== 'all' && alertTypes.has(t as never) ? ' ●' : ''}
            </Button>
          ))}
        </div>
      </Panel>

      <div className="page-grid">
        <Panel title="贴附渲染检查" subtitle="应变热层叠加在变形膜上；碳纤维各向异性和木纹清漆在无热层时可见。">
          <Viewport ref={vpRef} />
          <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
            <Button size="sm" onClick={() => vpRef.current?.setHeatmapVisible(true)}>热层</Button>
            <Button size="sm" onClick={() => vpRef.current?.setHeatmapVisible(false)}>原花纹</Button>
          </div>
        </Panel>
        <Panel title={`定位报警（${filteredAlerts.length}）`}>
          <div className="alert-list">
            {filteredAlerts.length ? filteredAlerts.map((a) => <AlertItem key={a.id} alert={a} />) : <EmptyState icon="✓" title="该筛选下没有报警" />}
          </div>
        </Panel>
      </div>
    </div>
  );
}
