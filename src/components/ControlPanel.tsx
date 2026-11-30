import { WOOD_LIST } from '../engine/presets';
import type { ManualTool, PlateParams, PlateDocument } from '../engine/types';
import { Slider } from './Slider';

export type InteractionMode = 'orbit' | 'select' | ManualTool;

interface ControlPanelProps {
  docName: string;
  params: PlateParams;
  mode: InteractionMode;
  brushSizeMm: number;
  brushStrength: number;
  activeRectLabel: string | null;
  savedDocs: { name: string; updatedAt: number }[];
  onDocName: (name: string) => void;
  onParams: (patch: Partial<PlateParams>) => void;
  onRandomSeed: () => void;
  onMode: (mode: InteractionMode) => void;
  onBrushSize: (v: number) => void;
  onBrushStrength: (v: number) => void;
  onClearRect: () => void;
  onUndoStroke: () => void;
  onClearStrokes: () => void;
  onSave: () => void;
  onLoad: (name: string) => void;
  onDelete: (name: string) => void;
  onExport: () => void;
  onImport: (file: File) => void;
}

const TOOLS: { id: InteractionMode; label: string; hint: string }[] = [
  { id: 'orbit', label: '环视', hint: '旋转/平移/缩放视角' },
  { id: 'select', label: '框选', hint: '在版面上拖出一块工作区域' },
  { id: 'carve', label: '刷刀痕', hint: '在版面上刻出凹槽' },
  { id: 'wearBrighten', label: '加磨痕', hint: '手动叠加磨圆的亮痕（增磨损）' },
  { id: 'wearErase', label: '擦磨损', hint: '擦除局部磨损，让该区域恢复刃口' },
];

export function ControlPanel(p: ControlPanelProps) {
  const { params } = p;
  return (
    <div className="panel">
      <section>
        <h3>版块档案</h3>
        <div className="name-row">
          <input value={p.docName} onChange={(e) => p.onDocName(e.target.value)} placeholder="给这块版起个名" />
          <button className="btn primary" onClick={p.onSave}>存档</button>
        </div>
        <div className="doc-list">
          {p.savedDocs.map((d) => (
            <div key={d.name} className="doc-item">
              <button className="doc-load" title="读取这块版" onClick={() => p.onLoad(d.name)}>
                {d.name}
                <small>{new Date(d.updatedAt).toLocaleString()}</small>
              </button>
              <button className="btn tiny danger" onClick={() => p.onDelete(d.name)}>删</button>
            </div>
          ))}
          {p.savedDocs.length === 0 && <p className="muted">暂无存档，调好后点「存档」</p>}
        </div>
        <div className="io-row">
          <button className="btn" onClick={p.onExport}>导出 JSON</button>
          <label className="btn file-btn">
            导入 JSON
            <input
              type="file"
              accept="application/json"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) p.onImport(f);
                e.target.value = '';
              }}
            />
          </label>
        </div>
      </section>

      <section>
        <h3>版块参数</h3>
        <Slider label="长（纹理走向）" value={params.length} min={40} max={400} step={1} unit=" mm" onChange={(v) => p.onParams({ length: v })} />
        <Slider label="宽" value={params.width} min={30} max={300} step={1} unit=" mm" onChange={(v) => p.onParams({ width: v })} />
        <Slider label="厚" value={params.thickness} min={4} max={40} step={1} unit=" mm" onChange={(v) => p.onParams({ thickness: v })} />
        <label className="slider-row">
          <span className="slider-label">木种</span>
          <select value={params.species} onChange={(e) => p.onParams({ species: e.target.value as PlateParams['species'] })}>
            {WOOD_LIST.map((w) => (
              <option key={w.id} value={w.id}>{w.label}</option>
            ))}
          </select>
        </label>
        <div className="seed-row">
          <label className="slider-label">种子</label>
          <input
            type="number"
            value={params.seed}
            onChange={(e) => p.onParams({ seed: Number(e.target.value) >>> 0 })}
          />
          <button className="btn tiny" onClick={p.onRandomSeed}>换一粒</button>
        </div>
        <p className="muted small">同一种子下，木纹与自动刀痕位置完全一致。</p>
      </section>

      <section>
        <h3>效果调节</h3>
        <Slider label="刀痕密度" value={params.grooveDensity} min={0} max={1} step={0.01} format={(v) => `${Math.round(v * 100)}%`} onChange={(v) => p.onParams({ grooveDensity: v })} />
        <Slider label="磨损程度" value={params.wear} min={0} max={1} step={0.01} format={(v) => `${Math.round(v * 100)}%`} onChange={(v) => p.onParams({ wear: v })} />
        <Slider label="墨色沉积" value={params.ink} min={0} max={1} step={0.01} format={(v) => `${Math.round(v * 100)}%`} onChange={(v) => p.onParams({ ink: v })} />
      </section>

      <section>
        <h3>局部工具</h3>
        <div className="tool-grid">
          {TOOLS.map((t) => (
            <button
              key={t.id}
              className={`btn tool ${p.mode === t.id ? 'active' : ''}`}
              title={t.hint}
              onClick={() => p.onMode(t.id)}
            >
              {t.label}
            </button>
          ))}
        </div>
        {p.mode !== 'orbit' && p.mode !== 'select' && (
          <>
            <Slider label="笔刷直径" value={p.brushSizeMm} min={2} max={30} step={0.5} unit=" mm" onChange={p.onBrushSize} />
            <Slider label="笔刷强度" value={p.brushStrength} min={0.1} max={1} step={0.05} format={(v) => `${Math.round(v * 100)}%`} onChange={p.onBrushStrength} />
          </>
        )}
        <div className="rect-row">
          <span className="muted small">{p.activeRectLabel ?? '未框选工作区域'}</span>
          {p.activeRectLabel && <button className="btn tiny" onClick={p.onClearRect}>清除选区</button>}
        </div>
        <div className="io-row">
          <button className="btn" onClick={p.onUndoStroke}>撤销上一笔</button>
          <button className="btn danger" onClick={p.onClearStrokes}>清空手调</button>
        </div>
      </section>
    </div>
  );
}

export type { PlateDocument };
