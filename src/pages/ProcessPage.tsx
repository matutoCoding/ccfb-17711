import { useEffect, useMemo, useRef, useState } from 'react';
import type { PageKey, Pose, PoseKeyframe, ProcessParams } from '../core/types';
import { useApp } from '../state/AppStore';
import { Viewport } from '../components/Viewport';
import { Badge, Button, Panel, Select, Slider } from '../components/ui';
import type { HydroViewport } from '../render/HydroViewport';
import { defaultKeyframes } from '../core/pose';
import { toast } from '../core/toast';

export function ProcessPage({ navigate }: { navigate: (p: PageKey) => void }) {
  const { workpieces, films, draft, setDraft } = useApp();
  const [params, setParams] = useState<ProcessParams | undefined>(draft);
  const [frame, setFrame] = useState(0);
  const vpRef = useRef<HydroViewport | null>(null);

  const workpiece = useMemo(() => workpieces.find((w) => w.id === params?.workpieceId) ?? workpieces[0], [workpieces, params?.workpieceId]);
  const film = useMemo(() => films.find((f) => f.id === params?.filmId) ?? films[0], [films, params?.filmId]);

  useEffect(() => {
    if (!params && draft) setParams(structuredClone(draft));
  }, [draft, params]);

  useEffect(() => {
    if (params) setDraft(params);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params]);

  const pose = useMemo<Pose>(() => {
    if (!params) return { x: 0, y: 100, z: 0, rx: 28, ry: 0, rz: 0 };
    const sorted = [...params.keyframes].sort((a, b) => a.frame - b.frame);
    const f = Math.max(sorted[0]?.frame ?? 0, Math.min(sorted[sorted.length - 1]?.frame ?? 100, frame));
    if (f <= (sorted[0]?.frame ?? 0)) return { ...sorted[0] };
    if (f >= (sorted[sorted.length - 1]?.frame ?? 100)) return { ...sorted[sorted.length - 1] };
    let i = 0;
    while (i < sorted.length - 1 && sorted[i + 1].frame < f) i++;
    const a = sorted[i];
    const b = sorted[Math.min(i + 1, sorted.length - 1)];
    const t = (f - a.frame) / Math.max(1, b.frame - a.frame);
    const e = t * t * (3 - 2 * t);
    return {
      x: lerp(a.x, b.x, e), y: lerp(a.y, b.y, e), z: lerp(a.z, b.z, e),
      rx: lerp(a.rx, b.rx, e), ry: lerp(a.ry, b.ry, e), rz: lerp(a.rz, b.rz, e)
    };
  }, [params?.keyframes, frame]);

  useEffect(() => {
    if (workpiece && vpRef.current) {
      vpRef.current.setWorkpiece(workpiece, { appearanceOverlay: false });
      vpRef.current.setWaterVisible(true);
      vpRef.current.resize();
    }
  }, [workpiece?.id]);

  useEffect(() => {
    vpRef.current?.setPose(pose);
  }, [pose]);

  if (!params || !workpiece || !film) return <div className="empty-state"><h3>正在加载工艺数据…</h3></div>;
  const safeParams: ProcessParams = params;

  function update(patch: Partial<ProcessParams>) {
    setParams((p) => (p ? { ...p, ...patch } : p));
  }

  function regenerateTrajectory() {
    update({ keyframes: defaultKeyframes(workpiece.mesh, safeParams.angleDeg, safeParams.azimuthDeg) });
    setFrame(0);
    toast('success', '已按倾角生成入水轨迹', '可拖动时间轴并在任意帧修正位置和姿态。');
  }

  function upsertKeyframe(nextPose: Pose) {
    const roundedFrame = Math.round(frame);
    const kf: PoseKeyframe = { frame: roundedFrame, ...nextPose };
    const exists = safeParams.keyframes.some((k) => k.frame === roundedFrame);
    const keyframes = exists
      ? safeParams.keyframes.map((k) => (k.frame === roundedFrame ? kf : k))
      : [...safeParams.keyframes, kf].sort((a, b) => a.frame - b.frame);
    update({ keyframes });
  }

  function updatePose(patch: Partial<Pose>) {
    const next = { ...pose, ...patch };
    upsertKeyframe(next);
  }

  function deleteKeyframe() {
    const f = Math.round(frame);
    if (safeParams.keyframes.length <= 2) {
      toast('error', '至少保留两个关键帧');
      return;
    }
    update({ keyframes: safeParams.keyframes.filter((k) => k.frame !== f) });
  }

  return (
    <div className="page-grid grid-2">
      <Panel
        title="浸入工艺与逐帧姿态"
        subtitle="设置入水角、方向、速度和活化剂喷量；拖动帧轴后修改坐标/角度，会在当前帧写入关键帧。"
        right={<Badge tone="blue">{params.keyframes.length} 个关键帧</Badge>}
      >
        <Viewport ref={vpRef} />
        <div style={{ marginTop: 14 }}>
          <input className="frame-scrub" type="range" min={0} max={100} value={frame} onChange={(e) => setFrame(Number(e.target.value))} />
          <div className="keyframe-track">
            {params.keyframes.map((k) => (
              <button
                key={k.frame}
                className="keyframe-dot"
                style={{ left: `${k.frame}%` }}
                title={`第 ${k.frame} 帧 · Y ${k.y.toFixed(0)} · RX ${k.rx.toFixed(1)}`}
                onClick={() => setFrame(k.frame)}
              >
                {k.frame}
              </button>
            ))}
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <Button size="sm" variant="primary" onClick={() => upsertKeyframe(pose)}>在第 {Math.round(frame)} 帧写入关键帧</Button>
            <Button size="sm" onClick={deleteKeyframe}>删除当前帧</Button>
            <Button size="sm" onClick={regenerateTrajectory}>按角度重生成轨迹</Button>
          </div>
        </div>
      </Panel>

      <div className="page-grid">
        <Panel title="工艺参数">
          <div className="field-row">
            <Select label="工件" value={params.workpieceId} options={workpieces.map((w) => ({ value: w.id, label: w.name }))}
              onChange={(workpieceId) => {
                const wp = workpieces.find((w) => w.id === workpieceId)!;
                setParams((p) => p ? { ...p, workpieceId, keyframes: defaultKeyframes(wp.mesh, p.angleDeg, p.azimuthDeg) } : p);
              }} />
            <Select label="花纹膜" value={params.filmId} options={films.map((f) => ({ value: f.id, label: f.name }))} onChange={(filmId) => update({ filmId })} />
          </div>

          <Slider label="主浸入角" value={params.angleDeg} min={0} max={60} unit="°" onChange={(angleDeg) => update({ angleDeg })} />
          <Slider label="水平方位角" value={params.azimuthDeg} min={-180} max={180} unit="°" onChange={(azimuthDeg) => update({ azimuthDeg })} />
          <Slider label="浸入速度" value={params.speedMmS} min={18} max={120} unit=" mm/s" onChange={(speedMmS) => update({ speedMmS })} />
          <Slider label="活化剂喷量" value={params.activatorMlMin} min={10} max={120} unit=" mL/min" onChange={(activatorMlMin) => update({ activatorMlMin })} />
          <div className="field-row">
            <Slider label="水温" value={params.waterTempC} min={20} max={35} step={0.5} unit="℃" onChange={(waterTempC) => update({ waterTempC })} />
            <Slider label="膜边余量" value={params.membraneMarginMm} min={70} max={170} unit=" mm" onChange={(membraneMarginMm) => update({ membraneMarginMm })} />
          </div>
          <Select label="推演网格 / 性能档位" value={params.resolution}
            options={[
              { value: 'draft', label: '草稿 36×24（最快，适合多角度对比）' },
              { value: 'standard', label: '标准 48×32（推荐，中控面板 ≤20s）' },
              { value: 'high', label: '高精度 72×46（更细凹角，较慢）' }
            ]}
            onChange={(resolution) => update({ resolution: resolution as ProcessParams['resolution'] })} />
        </Panel>

        <Panel title={`第 ${Math.round(frame)} 帧姿态`} subtitle="单位：mm / 度；插值使用确定性 smoothstep。">
          <div className="field-row-3">
            <NumberPose label="X" value={pose.x} onChange={(x) => updatePose({ x })} />
            <NumberPose label="Y 升降" value={pose.y} onChange={(y) => updatePose({ y })} />
            <NumberPose label="Z" value={pose.z} onChange={(z) => updatePose({ z })} />
          </div>
          <div className="field-row-3">
            <NumberPose label="RX 倾角" value={pose.rx} onChange={(rx) => updatePose({ rx })} />
            <NumberPose label="RY 转向" value={pose.ry} onChange={(ry) => updatePose({ ry })} />
            <NumberPose label="RZ 侧摆" value={pose.rz} onChange={(rz) => updatePose({ rz })} />
          </div>
          <label className="field"><span className="field-label">工艺备注</span>
            <textarea rows={3} value={params.notes ?? ''} onChange={(e) => update({ notes: e.target.value })} placeholder="例如：凹槽边速度放慢，活化剂分两次喷涂" />
          </label>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            <Button variant="primary" onClick={() => { setDraft(params); navigate('simulation'); }}>开始包覆推演 →</Button>
            <Button onClick={() => navigate('workpieces')}>返回工件库</Button>
          </div>
        </Panel>
      </div>
    </div>
  );
}

function NumberPose({ label, value, onChange }: { label: string; value: number; onChange: (v: number) => void }) {
  return (
    <label className="field">
      <span className="field-label">{label}</span>
      <input type="number" value={Number(value.toFixed(2))} step={1} onChange={(e) => onChange(Number(e.target.value))} />
    </label>
  );
}

function lerp(a: number, b: number, t: number) {
  return a + (b - a) * t;
}
