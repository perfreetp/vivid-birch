import React, { useEffect, useRef, useState, useCallback } from 'react';
import { buildTerrain, terrainFromHeights, BAND_NAMES } from './engine/terrain.js';
import { BrushMask } from './engine/mask.js';
import { computeTrees, DEFAULT_PARAMS, globalMul } from './engine/scatter.js';
import { DEFAULT_SPECIES, newSpecies } from './engine/species.js';
import { SceneManager } from './three/SceneManager.js';

const BRUSH_VALUE = { dense: 1.8, sparse: 0.12 };
const BAND_COLORS = ['#5da85f', '#8a9a5b', '#b08d57', '#9a9a9a'];

// 回放一笔（撤销重建 / 导入场景时用）
function paintStroke(mask, s, terrain, params) {
  for (const [x, z] of s.points) {
    mask.paint(x, z, s.radius, BRUSH_VALUE[s.mode] ?? 1, s.strength, s.mode,
      (px, pz) => globalMul(terrain, params, px, pz));
  }
}

function Slider({ label, value, min, max, step = 1, onChange, fmt }) {
  return (
    <label className="row">
      <span>{label}</span>
      <input type="range" min={min} max={max} step={step} value={value}
        onChange={e => onChange(+e.target.value)} />
      <em>{fmt ? fmt(value) : value}</em>
    </label>
  );
}

export default function App() {
  const viewportRef = useRef(null);
  const engRef = useRef(null);           // { terrain, mask, manager, strokes }
  const lastTreesRef = useRef([]);
  const strokeRef = useRef(null);
  const pendingRef = useRef(false);

  const [params, setParams] = useState({ ...DEFAULT_PARAMS });
  const [speciesList, setSpeciesList] = useState(DEFAULT_SPECIES);
  const [selSpecies, setSelSpecies] = useState(DEFAULT_SPECIES[0].id);
  const [tool, setTool] = useState('orbit'); // 'orbit' | 'brush'
  const [brush, setBrush] = useState({ mode: 'dense', radius: 30, strength: 0.6 });
  const [stats, setStats] = useState(null);
  const [shots, setShots] = useState([]);
  const [terrainSeed, setTerrainSeed] = useState(7);
  const [terrainVer, setTerrainVer] = useState(0);
  const [showContours, setShowContours] = useState(true);
  const [showMask, setShowMask] = useState(true);
  const [strokeCount, setStrokeCount] = useState(0);

  const toolRef = useRef(tool); toolRef.current = tool;
  const brushRef = useRef(brush); brushRef.current = brush;
  const paramsRef = useRef(params); paramsRef.current = params;

  // ---- 重撒（rAF 节流，笔刷拖动时每帧最多一次）----
  const recomputeRef = useRef(() => {});
  recomputeRef.current = () => {
    const eng = engRef.current;
    if (!eng || !eng.manager) return;
    const { trees, stats: st } = computeTrees(eng.terrain, params, speciesList, eng.mask);
    lastTreesRef.current = trees;
    eng.manager.updateTrees(trees, speciesList);
    setStats({ ...st, coverage: eng.mask.coverage() });
  };
  const scheduleRecompute = useCallback(() => {
    if (pendingRef.current) return;
    pendingRef.current = true;
    requestAnimationFrame(() => {
      pendingRef.current = false;
      recomputeRef.current();
    });
  }, []);

  // ---- 初始化：读入谷底/谷坡高程，建场景 ----
  useEffect(() => {
    const terrain = buildTerrain(terrainSeed);
    const mask = new BrushMask(terrain.world, 256);
    const manager = new SceneManager(viewportRef.current, {
      getTool: () => toolRef.current,
      getBrush: () => brushRef.current,
      onStrokeStart: () => {
        const b = brushRef.current;
        strokeRef.current = { mode: b.mode, radius: b.radius, strength: b.strength, points: [] };
      },
      onPaint: (x, z) => {
        const eng = engRef.current;
        const b = brushRef.current;
        eng.mask.paint(x, z, b.radius, BRUSH_VALUE[b.mode] ?? 1, b.strength, b.mode,
          (px, pz) => globalMul(eng.terrain, paramsRef.current, px, pz));
        if (strokeRef.current) strokeRef.current.points.push([+x.toFixed(1), +z.toFixed(1)]);
        eng.manager.updateMaskTexture();
        scheduleRecompute();
      },
      onStrokeEnd: () => {
        const eng = engRef.current;
        if (strokeRef.current && strokeRef.current.points.length) {
          eng.strokes.push(strokeRef.current);
          setStrokeCount(eng.strokes.length);
        }
        strokeRef.current = null;
      },
    });
    manager.buildTerrain(terrain, mask);
    engRef.current = { terrain, mask, manager, strokes: [] };
    scheduleRecompute();
    return () => manager.dispose();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 参数 / 树种变化 → 重撒（手刷区在 computeTrees 内部自动保住）
  useEffect(() => { scheduleRecompute(); }, [params, speciesList, terrainVer, scheduleRecompute]);

  useEffect(() => { engRef.current?.manager.setTool(tool); }, [tool, terrainVer]);
  useEffect(() => { engRef.current?.manager.setContours(showContours); }, [showContours]);
  useEffect(() => { engRef.current?.manager.setMaskOverlay(showMask); }, [showMask]);

  // ---- 地形 ----
  const rebuildTerrain = (terrain) => {
    const eng = engRef.current;
    eng.terrain = terrain;
    if (eng.mask.world !== terrain.world) eng.mask = new BrushMask(terrain.world, 256);
    else eng.mask.reset();
    eng.strokes = [];
    setStrokeCount(0);
    eng.manager.buildTerrain(eng.terrain, eng.mask);
    setTerrainVer(v => v + 1);
  };

  // ---- 笔刷 ----
  const undoStroke = () => {
    const eng = engRef.current;
    eng.strokes.pop();
    eng.mask.reset();
    for (const s of eng.strokes) paintStroke(eng.mask, s, eng.terrain, paramsRef.current);
    setStrokeCount(eng.strokes.length);
    eng.manager.updateMaskTexture();
    scheduleRecompute();
  };

  // ---- 镜头 ----
  const saveShot = () => {
    const eng = engRef.current;
    const cam = eng.manager.getCamera();
    setShots(ss => [...ss, {
      name: `镜头${ss.length + 1}`,
      ...cam,
      density: { ...params },
      treeCount: stats?.total ?? 0,
    }]);
  };

  // ---- 导出 / 导入 ----
  const exportScene = () => {
    const eng = engRef.current;
    const t = eng.terrain;
    const data = {
      app: 'valley-veg-scatter',
      version: 1,
      exportedAt: new Date().toISOString(),
      terrain: t.seed != null
        ? { seed: t.seed, size: t.size, world: t.world }
        : { size: t.size, world: t.world, heights: Array.from(t.heights, h => +h.toFixed(2)) },
      params,
      species: speciesList,
      brushStrokes: eng.strokes,
      brushCoverage: +(eng.mask.coverage()).toFixed(4),
      shots,
      stats,
      trees: lastTreesRef.current.map(tr => ({
        sp: tr.sp,
        x: +tr.x.toFixed(2), y: +tr.y.toFixed(2), z: +tr.z.toFixed(2),
        h: +tr.h.toFixed(2), rot: +tr.rot.toFixed(3),
      })),
    };
    const blob = new Blob([JSON.stringify(data)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `veg-scene-seed${params.seed}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const importScene = (file) => {
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const json = JSON.parse(reader.result);
        if (json.app === 'valley-veg-scatter') {
          // 完整场景：地形 + 参数 + 树种 + 笔画 + 镜头
          const tj = json.terrain;
          const terrain = tj.seed != null
            ? buildTerrain(tj.seed, tj.size, tj.world)
            : terrainFromHeights(tj.heights, tj.size, tj.world);
          rebuildTerrain(terrain);
          if (tj.seed != null) setTerrainSeed(tj.seed);
          setParams({ ...DEFAULT_PARAMS, ...json.params });
          setSpeciesList(json.species);
          setShots(json.shots || []);
          const eng = engRef.current;
          eng.strokes = json.brushStrokes || [];
          const restoredParams = { ...DEFAULT_PARAMS, ...json.params };
          for (const s of eng.strokes) paintStroke(eng.mask, s, eng.terrain, restoredParams);
          setStrokeCount(eng.strokes.length);
          eng.manager.updateMaskTexture();
          scheduleRecompute();
        } else if (json.heights && json.size && json.world) {
          rebuildTerrain(terrainFromHeights(json.heights, json.size, json.world));
        } else {
          alert('无法识别的文件：需要本工具导出的场景 JSON，或含 heights/size/world 的高程 JSON。');
        }
      } catch (err) {
        alert('导入失败：' + err.message);
      }
    };
    reader.readAsText(file);
  };

  // ---- 树种编辑 ----
  const sp = speciesList.find(s => s.id === selSpecies);
  const updateSpecies = (patch) => {
    setSpeciesList(list => list.map(s => s.id === selSpecies ? { ...s, ...patch } : s));
  };

  return (
    <div className="app">
      <aside className="panel">
        <h1>谷坡植被撒布</h1>

        <section>
          <h2>地形</h2>
          <label className="row check"><input type="checkbox" checked={showContours} onChange={e => setShowContours(e.target.checked)} /><span>显示等高线</span></label>
          <label className="row check"><input type="checkbox" checked={showMask} onChange={e => setShowMask(e.target.checked)} /><span>显示手刷遮罩</span></label>
          <div className="row btns">
            <button onClick={() => { const s = terrainSeed + 1; setTerrainSeed(s); rebuildTerrain(buildTerrain(s)); }}>换一块地形</button>
            <button onClick={exportScene}>导出场景</button>
          </div>
          <label className="row file">
            <span>导入场景/高程</span>
            <input type="file" accept=".json" onChange={e => e.target.files[0] && importScene(e.target.files[0])} />
          </label>
        </section>

        <section>
          <h2>撒布参数</h2>
          <label className="row">
            <span>种子</span>
            <input type="number" value={params.seed} onChange={e => setParams(p => ({ ...p, seed: +e.target.value || 0 }))} />
            <em />
          </label>
          <Slider label="基础密度" value={params.baseDensity} min={0.002} max={0.06} step={0.001}
            onChange={v => setParams(p => ({ ...p, baseDensity: v }))} fmt={v => v.toFixed(3)} />
          <Slider label="坡度阈值°" value={params.slopeThreshold} min={5} max={60}
            onChange={v => setParams(p => ({ ...p, slopeThreshold: v }))} />
          <Slider label="坡度衰减°" value={params.slopeFalloff} min={2} max={30}
            onChange={v => setParams(p => ({ ...p, slopeFalloff: v }))} />
          {BAND_NAMES.map((n, i) => (
            <Slider key={n} label={`${n}密度`} value={params.bandMul[i]} min={0} max={2.5} step={0.05}
              onChange={v => setParams(p => { const b = [...p.bandMul]; b[i] = v; return { ...p, bandMul: b }; })}
              fmt={v => v.toFixed(2)} />
          ))}
        </section>

        <section>
          <h2>树种参考</h2>
          <div className="spList">
            {speciesList.map(s => (
              <button key={s.id} className={s.id === selSpecies ? 'sp sel' : 'sp'} onClick={() => setSelSpecies(s.id)}>
                <i style={{ background: s.color }} />{s.name}
              </button>
            ))}
            <button className="sp add" onClick={() => { const s = newSpecies(); setSpeciesList(l => [...l, s]); setSelSpecies(s.id); }}>＋ 添加</button>
          </div>
          {sp && (
            <div className="spEdit">
              <label className="row"><span>名称</span>
                <input type="text" value={sp.name} onChange={e => updateSpecies({ name: e.target.value })} /><em /></label>
              <label className="row"><span>颜色</span>
                <input type="color" value={sp.color} onChange={e => updateSpecies({ color: e.target.value })} /><em /></label>
              <label className="row"><span>形态</span>
                <select value={sp.shape} onChange={e => updateSpecies({ shape: e.target.value })}>
                  <option value="cone">针叶（锥形）</option>
                  <option value="blob">阔叶（球形）</option>
                </select><em /></label>
              <Slider label="最矮 m" value={sp.hMin} min={0.5} max={30} step={0.5} onChange={v => updateSpecies({ hMin: Math.min(v, sp.hMax) })} fmt={v => v.toFixed(1)} />
              <Slider label="最高 m" value={sp.hMax} min={0.5} max={40} step={0.5} onChange={v => updateSpecies({ hMax: Math.max(v, sp.hMin) })} fmt={v => v.toFixed(1)} />
              <Slider label="坡度上限°" value={sp.maxSlope} min={5} max={70} onChange={v => updateSpecies({ maxSlope: v })} />
              <Slider label="权重" value={sp.weight} min={0} max={3} step={0.1} onChange={v => updateSpecies({ weight: v })} fmt={v => v.toFixed(1)} />
              <div className="sub">坡位偏好</div>
              {BAND_NAMES.map((n, i) => (
                <Slider key={n} label={n} value={sp.bandPref[i]} min={0} max={2} step={0.1}
                  onChange={v => updateSpecies({ bandPref: sp.bandPref.map((b, k) => k === i ? v : b) })}
                  fmt={v => v.toFixed(1)} />
              ))}
              <button className="danger" onClick={() => {
                setSpeciesList(l => l.filter(s => s.id !== sp.id));
                setSelSpecies(speciesList.find(s => s.id !== sp.id)?.id);
              }}>删除树种</button>
            </div>
          )}
        </section>

        <section>
          <h2>笔刷</h2>
          <div className="row btns">
            {[['dense', '密林'], ['sparse', '疏林'], ['erase', '擦除']].map(([m, n]) => (
              <button key={m} className={brush.mode === m ? 'sel' : ''}
                onClick={() => { setBrush(b => ({ ...b, mode: m })); setTool('brush'); }}>{n}</button>
            ))}
          </div>
          <Slider label="半径" value={brush.radius} min={5} max={80} onChange={v => setBrush(b => ({ ...b, radius: v }))} />
          <Slider label="强度" value={brush.strength} min={0.1} max={1} step={0.05} onChange={v => setBrush(b => ({ ...b, strength: v }))} fmt={v => v.toFixed(2)} />
          <button disabled={!strokeCount} onClick={undoStroke}>撤销上一笔（{strokeCount}）</button>
        </section>

        {stats && (
          <section>
            <h2>统计</h2>
            <div className="stat">总株数 <b>{stats.total}</b>　手刷覆盖 <b>{(stats.coverage * 100).toFixed(1)}%</b></div>
            <div className="stat bands">
              {BAND_NAMES.map((n, i) => (
                <span key={n}><i style={{ background: BAND_COLORS[i] }} />{n} {stats.perBand[i]}</span>
              ))}
            </div>
            <div className="stat sps">
              {speciesList.map(s => (
                <span key={s.id}><i style={{ background: s.color }} />{s.name} {stats.perSpecies[s.id] || 0}</span>
              ))}
            </div>
          </section>
        )}

        <section>
          <h2>镜头</h2>
          <button onClick={saveShot}>保存当前镜头</button>
          {shots.map((s, i) => (
            <div className="shot" key={i}>
              <span>{s.name}（{s.treeCount} 棵）</span>
              <button onClick={() => engRef.current.manager.setCamera(s)}>跳转</button>
              <button className="danger" onClick={() => setShots(ss => ss.filter((_, k) => k !== i))}>删</button>
            </div>
          ))}
        </section>
      </aside>

      <div className="viewport" ref={viewportRef}>
        <div className="toolbar">
          <button className={tool === 'orbit' ? 'sel' : ''} onClick={() => setTool('orbit')}>漫游</button>
          <button className={tool === 'brush' ? 'sel' : ''} onClick={() => setTool('brush')}>笔刷</button>
        </div>
        <div className="hint">
          {tool === 'orbit'
            ? '左键旋转 · 滚轮缩放 · 右键平移'
            : `笔刷：${{ dense: '密林', sparse: '疏林', erase: '擦除' }[brush.mode]} · 左键涂抹（圈过的区域锁定，调阈值不会冲掉）`}
        </div>
      </div>
    </div>
  );
}
