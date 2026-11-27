import { useEffect, useRef, useState } from 'react';
import type { FilmSpec, ProcessParams, SimResult, Workpiece } from '../core/types';
import { runSimulation } from '../core/simulation/simulator';
import { defaultKeyframes } from '../core/pose';
import { Viewport } from '../components/Viewport';
import { Badge, Button } from '../components/ui';
import type { HydroViewport } from '../render/HydroViewport';
import { toast } from '../core/toast';

interface Candidate {
  angle: number;
  result?: SimResult;
  error?: string;
  progress: number;
}

export function ComparePanel({ workpiece, film, params, onOpenResult }: {
  workpiece: Workpiece;
  film: FilmSpec;
  params: ProcessParams;
  onOpenResult: (r: SimResult) => void;
}) {
  const [anglesText, setAnglesText] = useState('0, 25, 45');
  const [candidates, setCandidates] = useState<Candidate[]>([]);
  const [running, setRunning] = useState(false);

  async function runAll() {
    const angles = anglesText.split(/[,，\s]+/).map(Number).filter((n) => Number.isFinite(n)).slice(0, 4);
    if (!angles.length) {
      toast('error', '请输入至少一个角度');
      return;
    }
    setRunning(true);
    const next: Candidate[] = angles.map((angle) => ({ angle, progress: 0 }));
    setCandidates(next);

    for (let i = 0; i < angles.length; i++) {
      try {
        const angle = angles[i];
        const angleParams: ProcessParams = {
          ...structuredClone(params),
          angleDeg: angle,
          keyframes: defaultKeyframes(workpiece.mesh, angle, params.azimuthDeg)
        };
        const result = await runSimulation({
          workpiece,
          film,
          params: angleParams,
          cols: 48,
          rows: 32,
          backend: 'auto',
          onProgress: (p) => {
            setCandidates((prev) => prev.map((c, idx) => idx === i ? { ...c, progress: p.percent } : c));
          }
        });
        setCandidates((prev) => prev.map((c, idx) => idx === i ? { ...c, result, progress: 100 } : c));
      } catch (e) {
        setCandidates((prev) => prev.map((c, idx) => idx === i ? { ...c, error: e instanceof Error ? e.message : String(e) } : c));
      }
    }
    setRunning(false);
    toast('success', '多角度对比完成', '已按覆盖率、应变、气泡和凹角风险综合评分。');
  }

  const bestHash = candidates.filter((c) => c.result).sort((a, b) => (b.result?.metrics.qualityScore ?? 0) - (a.result?.metrics.qualityScore ?? 0))[0]?.angle;

  return (
    <div className="page-grid">
      <div className="panel">
        <div className="panel-header">
          <div>
            <h2>浸入角度并排对比</h2>
            <p>使用同一工件、膜、速度和喷量，仅改变倾角；对比档固定 48×32 网格，保证角度方案快速排序。</p>
          </div>
          <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
            <input className="search" style={{ minWidth: 180 }} value={anglesText} onChange={(e) => setAnglesText(e.target.value)} aria-label="角度列表" />
            <Button variant="primary" disabled={running} onClick={runAll}>{running ? '推演中…' : '并行队列推演'}</Button>
          </div>
        </div>
      </div>

      <div className="grid-3">
        {candidates.map((c) => (
          <article key={c.angle} className={`compare-card ${bestHash === c.angle && c.result ? 'best' : ''}`}>
            <div className="compare-head">
              <h3>{c.angle}° 浸入角</h3>
              {bestHash === c.angle && c.result ? <Badge tone="green">推荐</Badge> : c.result ? <Badge tone="blue">{c.result.metrics.grade} 级</Badge> : <Badge tone="slate">等待</Badge>}
            </div>
            {c.result ? (
              <CompareViewport result={c.result} film={film} workpiece={workpiece} />
            ) : (
              <div className="viewport-shell viewport-sm" style={{ borderRadius: 0, border: 0 }}>
                <div className="empty-state" style={{ margin: 18 }}>
                  {c.error ? <><h3>失败</h3><p>{c.error}</p></> : <><span className="loading-dot" /> <p style={{ marginTop: 10 }}>{c.progress}%</p></>}
                </div>
              </div>
            )}
            <div className="compare-body">
              {c.result && (
                <>
                  <div className="mini-stats">
                    <div className="mini-stat"><span>综合评分</span><b>{c.result.metrics.qualityScore}</b></div>
                    <div className="mini-stat"><span>外观覆盖</span><b>{(c.result.metrics.appearanceCoverage * 100).toFixed(1)}%</b></div>
                    <div className="mini-stat"><span>撕裂/畸变</span><b>{(c.result.metrics.tearAreaRatio * 100 + c.result.metrics.distortionAreaRatio * 100).toFixed(1)}%</b></div>
                    <div className="mini-stat"><span>褶/泡</span><b>{(c.result.metrics.wrinkleAreaRatio * 100 + c.result.metrics.bubbleAreaRatio * 100).toFixed(1)}%</b></div>
                  </div>
                  <Button size="sm" variant="primary" onClick={() => onOpenResult(c.result!)}>在主推演中打开</Button>
                </>
              )}
            </div>
          </article>
        ))}
      </div>
    </div>
  );
}

function CompareViewport({ result, film, workpiece }: { result: SimResult; film: FilmSpec; workpiece: Workpiece }) {
  const ref = useRef<HydroViewport | null>(null);
  useEffect(() => {
    const vp = ref.current;
    if (!vp) return;
    vp.setWorkpiece(workpiece, { appearanceOverlay: false });
    vp.setFilm(result, film, false);
    vp.setResultPose(result);
    vp.setWaterVisible(false);
    vp.frameCamera(workpiece.mesh.bounds.radius * 0.9);
  }, [result.id]);
  return <Viewport ref={ref} compact />;
}
