import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BabylonViewer, type InteractionMode } from './babylon/BabylonViewer';
import { ControlPanel } from './components/ControlPanel';
import { InkReadout } from './components/InkReadout';
import { ProofView } from './components/ProofView';
import { BlockEngine } from './engine/compositor';
import { buildProofCanvas, generateLinePattern } from './engine/proof';
import { seedFromString } from './engine/rng';
import { deleteDoc, exportDoc, importDoc, listDocs, loadDoc, saveDoc } from './engine/store';
import type { EngineOutput, ManualStroke, PlateDocument, PlateParams, RectMM } from './engine/types';

const DEFAULT_PARAMS: PlateParams = {
  length: 180,
  width: 120,
  thickness: 14,
  species: 'camphor',
  seed: 20261201,
  grooveDensity: 0.35,
  wear: 0.3,
  ink: 0.55,
};

let strokeSeq = 0;

export default function App() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const viewerRef = useRef<BabylonViewer | null>(null);
  const engineRef = useRef(new BlockEngine());
  const renderToken = useRef(0);

  const [docName, setDocName] = useState('樟木版-01');
  const [params, setParams] = useState<PlateParams>(DEFAULT_PARAMS);
  const [strokes, setStrokes] = useState<ManualStroke[]>([]);
  const [mode, setMode] = useState<InteractionMode>('orbit');
  const [brushSizeMm, setBrushSizeMm] = useState(8);
  const [brushStrength, setBrushStrength] = useState(0.7);
  const [activeRect, setActiveRect] = useState<RectMM | null>(null);
  const [hoverMM, setHoverMM] = useState<{ x: number; y: number } | null>(null);
  const [hoverInk, setHoverInk] = useState<number | null>(null);
  const [progress, setProgress] = useState(100);
  const [savedDocs, setSavedDocs] = useState(listDocs());
  const [proofOpen, setProofOpen] = useState(false);
  const [proofCanvas, setProofCanvas] = useState<HTMLCanvasElement | null>(null);
  const [lineOpacity, setLineOpacity] = useState(0.85);
  const [inkOpacity, setInkOpacity] = useState(0.9);
  const [notice, setNotice] = useState<string | null>(null);
  const [renderTick, setRenderTick] = useState(0);

  const paramsRef = useRef(params);
  paramsRef.current = params;
  const strokesRef = useRef(strokes);
  strokesRef.current = strokes;
  const modeRef = useRef(mode);
  modeRef.current = mode;
  const rectRef = useRef(activeRect);
  rectRef.current = activeRect;
  const brushRef = useRef({ size: brushSizeMm, strength: brushStrength });
  brushRef.current = { size: brushSizeMm, strength: brushStrength };

  const flash = useCallback((msg: string) => {
    setNotice(msg);
    window.setTimeout(() => setNotice((n) => (n === msg ? null : n)), 2200);
  }, []);

  // ---- 初始化 Babylon 视图 ----
  useEffect(() => {
    if (!canvasRef.current) return;
    const viewer = new BabylonViewer(canvasRef.current);
    viewerRef.current = viewer;
    viewer.setCallbacks({
      onHover: (mm) => {
        setHoverMM(mm);
        setHoverInk(mm ? engineRef.current.sampleInkAt(mm.x, mm.y) : null);
      },
      onSelectRect: (rect) => {
        setActiveRect(rect);
        viewer.setActiveRect(rect);
      },
      onStrokeEnd: (points) => {
        if (modeRef.current === 'orbit' || modeRef.current === 'select') return;
        const rect = rectRef.current;
        const clipped = rect ? points.filter((pt) => pt.x >= rect.x0 && pt.x <= rect.x1 && pt.y >= rect.y0 && pt.y <= rect.y1) : points;
        if (clipped.length === 0) {
          flash('笔刷落在选区之外，未记录');
          return;
        }
        const stroke: ManualStroke = {
          id: `s${Date.now()}-${strokeSeq++}`,
          tool: modeRef.current,
          points: clipped,
          sizeMm: brushRef.current.size,
          strength: brushRef.current.strength,
          createdAt: Date.now(),
        };
        setStrokes((prev) => [...prev, stroke]);
      },
    });
    return () => viewer.dispose();
  }, [flash]);

  // 保存最近一次引擎输出，供试印使用
  const lastOutputRef = useRef<EngineOutput | null>(null);

  // ---- 引擎调度：参数/手调变化后重渲染（带 token 防止过期结果覆盖） ----
  useEffect(() => {
    const token = ++renderToken.current;
    setProgress(0);
    engineRef.current
      .render(params, strokes, (pct) => {
        if (token === renderToken.current) setProgress(pct);
      })
      .then((out: EngineOutput) => {
        if (token !== renderToken.current) return;
        lastOutputRef.current = out;
        setRenderTick((t) => t + 1); // 触发选区墨色统计重算
        const viewer = viewerRef.current;
        if (!viewer) return;
        viewer.setDimensions(params.length, params.width, params.thickness);
        viewer.updateTopTexture(out.colorCanvas);
      })
      .catch((e) => console.error('渲染失败', e));
  }, [params, strokes]);

  // ---- 模式 / 笔刷同步到视图 ----
  useEffect(() => {
    viewerRef.current?.setMode(mode);
  }, [mode]);
  useEffect(() => {
    viewerRef.current?.setBrushSize(brushSizeMm);
  }, [brushSizeMm]);
  useEffect(() => {
    viewerRef.current?.setActiveRect(activeRect);
    if (!activeRect) return;
  }, [activeRect]);

  // 选区墨色统计（每次渲染完成后随 renderTick 重算，笔刷落下即更新）
  const rectStats = useMemo(() => {
    void renderTick;
    if (!activeRect) return { mean: null, std: null };
    return {
      mean: engineRef.current.averageInkInRect(activeRect),
      std: engineRef.current.inkStdInRect(activeRect),
    };
  }, [activeRect, params, strokes, renderTick]);

  const patchParams = useCallback((patch: Partial<PlateParams>) => {
    setParams((prev) => ({ ...prev, ...patch }));
  }, []);

  const currentDoc = useCallback((): PlateDocument => {
    return {
      name: docName || '未命名版',
      params: paramsRef.current,
      strokes: strokesRef.current,
      updatedAt: Date.now(),
    };
  }, [docName]);

  // 自动保存：每 2 分钟把当前档案静默落盘，防止刷新丢失手调
  const lastSavedAtRef = useRef(0);
  const handleSave = useCallback(() => {
    const doc = currentDoc();
    saveDoc(doc);
    setSavedDocs(listDocs());
    lastSavedAtRef.current = Date.now();
    flash(`已存档「${doc.name}」，含 ${doc.strokes.length} 条手调记录`);
  }, [currentDoc, flash]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      const doc = currentDoc();
      saveDoc(doc);
      lastSavedAtRef.current = Date.now();
      setSavedDocs(listDocs());
    }, 120000);
    return () => window.clearInterval(timer);
  }, [currentDoc]);

  const handleLoad = useCallback(
    (name: string) => {
      const doc = loadDoc(name);
      if (!doc) return;
      setDocName(doc.name);
      setParams(doc.params);
      setStrokes(doc.strokes);
      setActiveRect(null);
      flash(`已读取「${name}」，手调记录 ${doc.strokes.length} 条`);
    },
    [flash],
  );

  const handleDelete = useCallback(
    (name: string) => {
      deleteDoc(name);
      setSavedDocs(listDocs());
      flash(`已删除存档「${name}」`);
    },
    [flash],
  );

  const handleExport = useCallback(() => {
    exportDoc(currentDoc());
  }, [currentDoc]);

  const handleImport = useCallback(
    async (file: File) => {
      try {
        const doc = await importDoc(file);
        setDocName(doc.name);
        setParams(doc.params);
        setStrokes(doc.strokes);
        setActiveRect(null);
        setSavedDocs(listDocs());
        flash(`已导入「${doc.name}」`);
      } catch (e) {
        flash(`导入失败：${(e as Error).message}`);
      }
    },
    [flash],
  );

  const undoStroke = useCallback(() => {
    setStrokes((prev) => prev.slice(0, -1));
  }, []);

  const clearStrokes = useCallback(() => {
    setStrokes([]);
    flash('已清空全部手调记录');
  }, [flash]);

  const openProof = useCallback(() => {
    const last = lastOutputRef.current;
    if (!last) {
      flash('贴图尚未生成完成');
      return;
    }
    const line = generateLinePattern(last.resX, last.resY, paramsRef.current.seed);
    const proof = buildProofCanvas(last.resX, last.resY, last.inkCanvas, line, {
      inkOpacity,
      lineOpacity,
    });
    setProofCanvas(proof);
    setProofOpen(true);
  }, [flash, inkOpacity, lineOpacity]);

  // 试印弹窗打开时，透明度调整后重新合成（纯 Canvas 合成，不重跑引擎）
  useEffect(() => {
    if (!proofOpen) return;
    const last = lastOutputRef.current;
    if (!last) return;
    const line = generateLinePattern(last.resX, last.resY, paramsRef.current.seed);
    setProofCanvas(
      buildProofCanvas(last.resX, last.resY, last.inkCanvas, line, { inkOpacity, lineOpacity }),
    );
  }, [proofOpen, inkOpacity, lineOpacity]);

  const rectLabel = activeRect
    ? `选区 ${(activeRect.x1 - activeRect.x0).toFixed(0)}×${(activeRect.y1 - activeRect.y0).toFixed(0)} mm`
    : null;

  return (
    <div className="app">
      <header className="app-header">
        <h1>雕版木纹刀痕工作台</h1>
        <div className="header-actions">
          <span className="dim-badge">
            {params.length} × {params.width} × {params.thickness} mm
          </span>
          <button className="btn primary" onClick={openProof}>试印叠合预览</button>
        </div>
      </header>
      <div className="layout">
        <ControlPanel
          docName={docName}
          params={params}
          mode={mode}
          brushSizeMm={brushSizeMm}
          brushStrength={brushStrength}
          activeRectLabel={rectLabel}
          savedDocs={savedDocs}
          onDocName={setDocName}
          onParams={patchParams}
          onRandomSeed={() => patchParams({ seed: seedFromString(`${Date.now()}-${docName}`) })}
          onMode={setMode}
          onBrushSize={setBrushSizeMm}
          onBrushStrength={setBrushStrength}
          onClearRect={() => setActiveRect(null)}
          onUndoStroke={undoStroke}
          onClearStrokes={clearStrokes}
          onSave={handleSave}
          onLoad={handleLoad}
          onDelete={handleDelete}
          onExport={handleExport}
          onImport={handleImport}
        />
        <main className="viewport">
          <canvas ref={canvasRef} className="babylon-canvas" />
          <div className="progress-mask" hidden={progress >= 100}>
            <div className="progress-bar" style={{ width: `${progress}%` }} />
            <span>生成中 {progress}%</span>
          </div>
          <InkReadout
            hoverInk={hoverInk}
            hoverMM={hoverMM}
            rectInk={rectStats.mean}
            rectStd={rectStats.std}
          />
          {notice && <div className="toast">{notice}</div>}
          <div className="hint-bar">
            {mode === 'orbit' && '左键旋转 · 右键/中键平移 · 滚轮缩放'}
            {mode === 'select' && '左键拖出工作区域；工具笔刷只在选区内生效'}
            {mode === 'carve' && '左键拖动刻刀痕；右键仍可旋转视角'}
            {mode === 'wearBrighten' && '左键拖动叠加磨损亮痕；右键仍可旋转视角'}
            {mode === 'wearErase' && '左键拖动擦除局部磨损；右键仍可旋转视角'}
          </div>
        </main>
      </div>
      {proofOpen && (
        <ProofView
          proofCanvas={proofCanvas}
          lineOpacity={lineOpacity}
          inkOpacity={inkOpacity}
          onLineOpacity={setLineOpacity}
          onInkOpacity={setInkOpacity}
          onClose={() => setProofOpen(false)}
        />
      )}
    </div>
  );
}
