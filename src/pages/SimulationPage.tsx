import { useEffect, useRef, useState } from 'react';
import type { PageKey, SimResult } from '../core/types';
import { useApp } from '../state/AppStore';
import { Viewport } from '../components/Viewport';
import { AlertItem } from '../components/AlertItem';
import { Badge, Button, EmptyState, Panel, Stat, gradeTone } from '../components/ui';
import type { HydroViewport } from '../render/HydroViewport';
import { resolutionGrid } from '../core/library';
import { runSimulation, type SimulationProgress } from '../core/simulation/simulator';
import { toast } from '../core/toast';
import { ComparePanel } from './ComparePanel';

export function SimulationPage({ navigate }: { navigate: (p: PageKey) => void }) {
  const { workpieces, films, draft, setDraft, latestResult, setLatestResult, archiveResult } = useApp();
  const [params, setParams] = useState(draft ? structuredClone(draft) : undefined);
  const [tab, setTab] = useState<'run' | 'compare'>('run');
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState<SimulationProgress>();
  const [heatmap, setHeatmap] = useState(true);
  const [det, setDet] = useState<{ ok: boolean; a: string; b: string; ms: number }>();
  const [checking, setChecking] = useState(false);
  const cancelRef = useRef(false);
  const vpRef = useRef<HydroViewport | null>(null);

  const workpiece = workpieces.find((w) => w.id === params?.workpieceId);
  const film = films.find((f) => f.id === params?.filmId);
  const result = latestResult;

  useEffect(() => {
    if (draft && (!params || draft.workpieceId !== params.workpieceId || draft.filmId !== params.filmId)) {
      setParams(structuredClone(draft));
    }
  }, [draft]);

  useEffect(() => {
    if (!result || !vpRef.current) return;
    const wp = workpieces.find((w) => w.id === result.params.workpieceId);
    const fm = films.find((f) => f.id === result.params.filmId);
    if (!wp || !fm) return;
    vpRef.current.setWorkpiece(wp, { appearanceOverlay: false });
    vpRef.current.setFilm(result, fm, heatmap);
    vpRef.current.setResultPose(result);
    vpRef.current.setWaterVisible(false);
    vpRef.current.frameCamera(wp.mesh.bounds.radius);
  }, [result?.id, workpieces, films]);

  useEffect(() => {
    vpRef.current?.setHeatmapVisible(heatmap);
  }, [heatmap]);

  if (!params || !workpiece || !film) {
    return <EmptyState title="请先选择工件和花纹膜" description="在工件库或浸入工艺页完成基础选择。" action={<Button variant="primary" onClick={() => navigate('workpieces')}>前往工件库</Button>} />;
  }

  async function run() {
    if (!params || !workpiece || !film) return;
    setDraft(params);
    setRunning(true);
    cancelRef.current = false;
    setProgress({ step: 0, totalSteps: 1, percent: 1, backend: 'webgl2-gpu', phase: '准备 WebGL2 GPU 求解器' });
    const started = performance.now();
    try {
      const grid = resolutionGrid(params.resolution);
      const r = await runSimulation({
        workpiece,
        film,
        params,
        cols: grid.cols,
        rows: grid.rows,
        backend: 'auto',
        shouldCancel: () => cancelRef.current,
        onProgress: setProgress
      });
      setLatestResult(r);
      await new Promise((resolve) => window.setTimeout(resolve, 260));
      const thumb = vpRef.current?.captureThumbnail();
      if (thumb) r.thumbnail = thumb;
      await archiveResult(r);
      toast('success', '推演完成并已写入工艺记录', `${r.metrics.backend} · ${(r.metrics.durationMs / 1000).toFixed(1)}s · 哈希 ${r.metrics.determinismHash}`);
    } catch (e) {
      if (e instanceof Error && e.message === 'SIMULATION_CANCELLED') toast('info', '已取消推演');
      else {
        console.error(e);
        toast('error', '推演失败', e instanceof Error ? e.message : String(e));
      }
    } finally {
      setRunning(false);
      setProgress(undefined);
      console.info('run wall time', performance.now() - started);
    }
  }

  async function determinismCheck() {
    if (!params || !workpiece || !film) return;
    setChecking(true);
    try {
      const checkParams = { ...structuredClone(params), speedMmS: 95 };
      const t0 = performance.now();
      const [a, b] = await Promise.all([
        runSimulation({ workpiece, film, params: checkParams, cols: 24, rows: 16, backend: 'cpu-reference' }),
        runSimulation({ workpiece, film, params: checkParams, cols: 24, rows: 16, backend: 'cpu-reference' })
      ]);
      setDet({ ok: a.metrics.determinismHash === b.metrics.determinismHash, a: a.metrics.determinismHash, b: b.metrics.determinismHash, ms: performance.now() - t0 });
    } finally {
      setChecking(false);
    }
  }

  function openCompareResult(r: SimResult) {
    setLatestResult(r);
    setTab('run');
    toast('success', '已在主视口打开对比方案', `${r.metrics.angleDeg}° · 评分 ${r.metrics.qualityScore}`);
  }

  return (
    <div className="page-grid">
      <div className="toolbar">
        <div className="tabs">
          <button className={tab === 'run' ? 'active' : ''} onClick={() => setTab('run')}>包覆推演</button>
          <button className={tab === 'compare' ? 'active' : ''} onClick={() => setTab('compare')}>多角度并排对比</button>
        </div>
        <span className="spacer" />
        <Badge tone="blue">{workpiece.name}</Badge>
        <Badge tone="violet">{film.pattern}</Badge>
      </div>

      {tab === 'compare' ? (
        <ComparePanel workpiece={workpiece} film={film} params={params} onOpenResult={openCompareResult} />
      ) : (
        <div className="grid-2">
          <Panel
            title="水转印包覆推演"
            subtitle="GPU 质点弹簧积分 → BVH 连续碰撞投影 → 应变/褶泡诊断。固定时间步，无随机数。"
            right={<div style={{ display: 'flex', gap: 8 }}>
              <Button size="sm" onClick={() => setHeatmap((v) => !v)}>{heatmap ? '隐藏应变层' : '显示应变层'}</Button>
              <Button size="sm" onClick={determinismCheck} disabled={checking || running}>{checking ? '校验中' : '确定性自检'}</Button>
            </div>}
          >
            <Viewport ref={vpRef} />
            <div style={{ marginTop: 14, display: 'flex', gap: 10, flexWrap: 'wrap' }}>
              <Button variant="primary" onClick={run} disabled={running}>{running ? '推演进行中…' : '开始推演'}</Button>
              <Button variant="danger" disabled={!running} onClick={() => { cancelRef.current = true; }}>取消</Button>
              <Button onClick={() => navigate('inspection')} disabled={!result}>纹理检查</Button>
              <Button onClick={() => navigate('records')} disabled={!result}>工艺记录</Button>
            </div>
            {progress && (
              <div style={{ marginTop: 14 }}>
                <div className="progress"><i style={{ width: `${progress.percent}%` }} /></div>
                <div className="progress-meta"><span>{progress.phase}</span><span>{progress.percent}% · {progress.backend}</span></div>
              </div>
            )}
            {det && (
              <div style={{ marginTop: 12 }}>
                <Badge tone={det.ok ? 'green' : 'red'}>{det.ok ? '两次计算哈希一致' : '哈希不一致'}</Badge>
                <span className="mono" style={{ marginLeft: 10, color: 'var(--muted)' }}>{det.a} / {det.b} · {(det.ms / 1000).toFixed(2)}s</span>
              </div>
            )}
          </Panel>

          <div className="page-grid">
            {result ? (
              <>
                <Panel title="推演结果" subtitle={`${result.cols}×${result.rows} 质点 · ${result.metrics.steps} 固定子步 · 哈希 ${result.metrics.determinismHash}`}
                  right={<Badge tone={gradeTone(result.metrics.grade) === 'good' ? 'green' : gradeTone(result.metrics.grade) === 'info' ? 'blue' : gradeTone(result.metrics.grade) === 'warn' ? 'amber' : 'red'}>{result.metrics.grade} · {result.metrics.qualityScore}分</Badge>}>
                  <div className="stat-grid">
                    <Stat label="外观覆盖" value={(result.metrics.appearanceCoverage * 100).toFixed(1)} unit="%" tone={result.metrics.appearanceCoverage > .75 ? 'good' : 'warn'} />
                    <Stat label="耗时" value={(result.metrics.durationMs / 1000).toFixed(1)} unit="s" tone={result.metrics.durationMs < 20 ? 'good' : 'bad'} />
                    <Stat label="最大拉伸" value={result.metrics.maxPrincipalStretch.toFixed(2)} unit="×" tone={result.metrics.maxStrain > film.elongationPercent / 100 ? 'bad' : 'info'} />
                    <Stat label="P95 应变" value={(result.metrics.p95Strain * 100).toFixed(1)} unit="%" />
                    <Stat label="撕裂区域" value={(result.metrics.tearAreaRatio * 100).toFixed(1)} unit="%" tone={result.metrics.tearAreaRatio < .02 ? 'good' : 'bad'} />
                    <Stat label="畸变区域" value={(result.metrics.distortionAreaRatio * 100).toFixed(1)} unit="%" tone="warn" />
                    <Stat label="起褶区域" value={(result.metrics.wrinkleAreaRatio * 100).toFixed(1)} unit="%" tone="warn" />
                    <Stat label="气泡区域" value={(result.metrics.bubbleAreaRatio * 100).toFixed(1)} unit="%" tone="bad" />
                    <Stat label="最大穿透" value={result.metrics.maxPenetrationMm.toFixed(3)} unit="mm" tone={result.metrics.maxPenetrationMm === 0 ? 'good' : 'bad'} />
                    <Stat label="求解后端" value={result.metrics.backend === 'webgl2-gpu' ? 'GPU2' : 'CPU'} tone="info" />
                  </div>
                </Panel>
                <Panel title={`风险与报警（${result.alerts.length}）`} subtitle="按严重度排序；凹角、气泡和撕裂会同步到纹理检查页。">
                  <div className="alert-list">
                    {result.alerts.length ? result.alerts.map((a) => <AlertItem key={a.id} alert={a} />) : <EmptyState icon="✓" title="未发现显著缺陷" description="应变、凹角和架空间隙均在设定阈值内。" />}
                  </div>
                </Panel>
              </>
            ) : (
              <Panel title="尚未运行推演">
                <EmptyState icon="🌊" title="膜已在水面待命" description="点击“开始推演”。标准中控面板通常在 20 秒内完成；同参数固定步长计算两次会得到相同哈希。" />
                <div className="kv-list">
                  <div className="kv"><span>工件</span><b>{workpiece.name}</b></div>
                  <div className="kv"><span>花纹膜</span><b>{film.name}</b></div>
                  <div className="kv"><span>倾角 / 速度</span><b>{params.angleDeg}° / {params.speedMmS} mm/s</b></div>
                  <div className="kv"><span>活化剂</span><b>{params.activatorMlMin} mL/min</b></div>
                </div>
              </Panel>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
