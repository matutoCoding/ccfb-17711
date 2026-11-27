import { useEffect, useRef, useState } from 'react';
import type { FilmSpec, PageKey, PatternKind } from '../core/types';
import { useApp } from '../state/AppStore';
import { Badge, Button, Panel, Slider } from '../components/ui';
import { createPatternCanvas } from '../render/filmTextures';
import { toast } from '../core/toast';

const patternNames: Record<PatternKind, string> = {
  carbon: '碳纤维',
  wood: '木纹',
  camo: '迷彩',
  marble: '大理石'
};

function FilmThumb({ film }: { film: FilmSpec }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const source = createPatternCanvas(film, 384);
    canvas.width = 384;
    canvas.height = 220;
    const ctx = canvas.getContext('2d')!;
    ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
  }, [film]);
  return <canvas ref={ref} className="pattern-thumb" />;
}

export function FilmsPage({ navigate }: { navigate: (p: PageKey) => void }) {
  const { films, upsertFilm, draft, setDraft } = useApp();
  const [selectedId, setSelectedId] = useState(draft?.filmId ?? films[0]?.id);
  const selected = films.find((f) => f.id === selectedId) ?? films[0];
  const [edit, setEdit] = useState<FilmSpec | undefined>(selected ? structuredClone(selected) : undefined);

  useEffect(() => {
    const f = films.find((x) => x.id === selectedId) ?? films[0];
    setSelectedId(f?.id);
    setEdit(f ? structuredClone(f) : undefined);
  }, [selectedId, films]);

  if (!selected || !edit) return null;

  function update(patch: Partial<FilmSpec>) {
    setEdit((e) => (e ? { ...e, ...patch } : e));
  }

  async function save() {
    await upsertFilm(edit!);
    toast('success', '花纹膜参数已保存', `${edit!.name} · ${edit!.thicknessUm}μm · 延展 ${edit!.elongationPercent}%`);
  }

  async function duplicate() {
    const copy: FilmSpec = { ...structuredClone(edit!), id: crypto.randomUUID(), name: `${edit!.name} 自定义`, custom: true, createdAt: Date.now() };
    await upsertFilm(copy);
    setSelectedId(copy.id);
    toast('success', '已复制为自定义膜');
  }

  function useFilm() {
    if (!draft) return;
    setDraft({ ...draft, filmId: selected.id });
    navigate('process');
  }

  return (
    <div className="page-grid">
      <Panel title="花纹膜库" subtitle="四类花纹均由浏览器端程序化生成；膜厚影响弹簧刚度，断裂延展率决定撕裂阈值。木纹带清漆层，碳纤维使用各向异性高光。">
        <div className="grid-auto">
          {films.map((film) => (
            <article key={film.id} className={`library-card ${selectedId === film.id ? 'selected' : ''}`} onClick={() => setSelectedId(film.id)}>
              <div className="card-thumb"><FilmThumb film={film} /></div>
              <div className="card-body">
                <div className="card-title"><h3>{film.name}</h3></div>
                <p>{patternNames[film.pattern]} · {film.thicknessUm}μm · 延展 {film.elongationPercent}%</p>
                <div className="meta-row">
                  <Badge tone="blue">粗糙度 {film.roughness.toFixed(2)}</Badge>
                  {film.anisotropy > 0.5 && <Badge tone="violet">各向异性</Badge>}
                  {film.clearcoat > 0.8 && <Badge tone="green">清漆</Badge>}
                </div>
                <div className="card-actions">
                  <Button size="sm" variant="primary" onClick={(e) => { e.stopPropagation(); setSelectedId(film.id); }}>调整</Button>
                  <Button size="sm" onClick={(e) => { e.stopPropagation(); setDraft({ ...(draft!), filmId: film.id }); navigate('simulation'); }}>推演</Button>
                </div>
              </div>
            </article>
          ))}
        </div>
      </Panel>

      <div className="grid-2">
        <Panel title={`膜参数 / ${selected.name}`} subtitle="参数会写入工艺记录，并参与 GPU 弹簧刚度、应变着色和撕裂判定。"
          right={<Badge tone={edit.custom ? 'violet' : 'slate'}>{edit.custom ? '自定义' : '标准膜'}</Badge>}>
          <div className="field-row">
            <label className="field"><span className="field-label">名称</span>
              <input type="text" value={edit.name} onChange={(e) => update({ name: e.target.value })} />
            </label>
            <label className="field"><span className="field-label">花纹类型</span>
              <select value={edit.pattern} onChange={(e) => update({ pattern: e.target.value as PatternKind })}>
                {Object.entries(patternNames).map(([v, label]) => <option key={v} value={v}>{label}</option>)}
              </select>
            </label>
          </div>
          <Slider label="膜厚" value={edit.thicknessUm} min={18} max={90} step={1} unit=" μm" onChange={(thicknessUm) => update({ thicknessUm })} />
          <Slider label="断裂延展率" value={edit.elongationPercent} min={80} max={360} step={5} unit="%" onChange={(elongationPercent) => update({ elongationPercent })} />
          <Slider label="花纹密度" value={edit.patternScale} min={0.65} max={1.8} step={0.05} format={(v) => v.toFixed(2) + '×'} onChange={(patternScale) => update({ patternScale })} />
          <Slider label="表面粗糙度" value={edit.roughness} min={0.12} max={0.7} step={0.01} format={(v) => v.toFixed(2)} onChange={(roughness) => update({ roughness })} />
          <Slider label="清漆厚度表现" value={edit.clearcoat} min={0} max={1} step={0.05} format={(v) => v.toFixed(2)} onChange={(clearcoat) => update({ clearcoat })} />
          <Slider label="各向异性高光" value={edit.anisotropy} min={0} max={1} step={0.02} format={(v) => v.toFixed(2)} onChange={(anisotropy) => update({ anisotropy })} />
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            <Button variant="primary" onClick={save}>保存膜参数</Button>
            <Button onClick={duplicate}>复制为自定义</Button>
            <Button variant="soft" onClick={useFilm}>用于当前工艺</Button>
          </div>
        </Panel>

        <Panel title="渲染预览" subtitle="程序化纹理实际颜色与表面层。">
          <div className="viewport-shell" style={{ height: 330 }}>
            <canvas ref={(el) => {
              if (!el) return;
              const source = createPatternCanvas(edit, 640);
              el.width = 640; el.height = 420;
              const ctx = el.getContext('2d');
              ctx?.drawImage(source, 0, 0, 640, 420);
            }} style={{ width: '100%', height: '100%', objectFit: 'cover', borderRadius: 14 }} />
          </div>
          <div className="kv-list" style={{ marginTop: 14 }}>
            <div className="kv"><span>碳纤维</span><b>斜纹编织 + anisotropic GGX 高光</b></div>
            <div className="kv"><span>木纹</span><b>导管纹理 + 1.0 clearcoat 清漆反射</b></div>
            <div className="kv"><span>迷彩 / 大理石</span><b>多层确定性程序噪声</b></div>
          </div>
        </Panel>
      </div>
    </div>
  );
}
