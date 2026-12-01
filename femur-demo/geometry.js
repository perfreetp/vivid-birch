// Manifold-3d 几何核心：骨段构建、楔形截骨刀、布尔差集、闭合变换
import Module from './vendor/manifold/manifold.js';

let M; // manifold module, initialized once

export async function initManifold() {
  if (M) return M;
  const mod = await Module({
    locateFile: (p) => new URL(`./vendor/manifold/${p}`, import.meta.url).href,
  });
  // embind 工厂先 resolve，高级 API（cube/boundingBox/decompose 等）在 setup() 中挂载
  mod.setup();
  M = mod;
  return M;
}

export function getModule() {
  if (!M) throw new Error('Manifold not initialized');
  return M;
}

// ---------- 常量（单位 mm） ----------
// 切面1（水平面，过铰链）位于 y=0。楔形在切面下方（远侧）张开：
//   骨干止于切面、生长板从切面向远侧延伸厚度 t、骨骺接在生长板远侧。
// 各段仅在界面 y 处邻接，不重叠，保证闭合旋转后无穿插。
export const C = {
  seg: 28, // 圆周分段数（允许表面简化）
  cutY: 0, // 切面1 / 铰链所在高度
  // 干骺端/骨干（diaphysis + metaphysis）
  diaTop: 80,
  diaBottom: 0,
  rShaft: 8.2,
  rMeta: 10.8,
  // 生长板（physis）：y ∈ [-t, 0]，从切面向远侧（下）延伸
  rPhy: 11.2,
  // 骨骺（epiphysis，含髁）：上缘 = 生长板下缘（buildSegments 中按 t 计算）
  epiBottom: -25,
  rEpiTop: 11.6,
  rEpiBot: 15.5,
  // 楔形刀：铰链在外侧皮质，向内侧延伸超过两个骨径，
  // 保证外翻旋转后的骨截面仍被完全贯穿
  wedgeReach: 90,
  wedgeZ: 22,
  // 预置膝外翻
  valgusDeg: 12,
};

// 铰链点：外侧皮质、切面1 层面（生长板近侧面）
export function hingePoint(t) {
  return { x: -C.rPhy - 0.2, y: C.cutY, z: 0 };
}

// ---------- 基础工具 ----------

// 旋转体（绕 Y 轴）。profile: [[y, radius], ...]，y 升序；返回闭合 Manifold
export function latheManifold(profile, seg = C.seg) {
  const verts = [];
  const idx = [];
  const rings = profile.length;
  // 环顶点（不含中心）
  for (let j = 0; j < rings; j++) {
    const [y, r] = profile[j];
    for (let i = 0; i < seg; i++) {
      const a = (i / seg) * Math.PI * 2;
      verts.push([r * Math.cos(a), y, r * Math.sin(a)]);
    }
  }
  const bottomCenter = verts.length;
  verts.push([0, profile[0][0], 0]);
  const topCenter = verts.length;
  verts.push([0, profile[rings - 1][0], 0]);
  const ring = (j, i) => j * seg + ((i + seg) % seg);
  // 侧面（外向绕向，右手系 y-up：视线沿环向 i 增大方向）
  for (let j = 0; j < rings - 1; j++) {
    for (let i = 0; i < seg; i++) {
      const a = ring(j, i), b = ring(j, i + 1);
      const c = ring(j + 1, i), d = ring(j + 1, i + 1);
      idx.push([a, c, b], [b, c, d]);
    }
  }
  // 底盖（法线 -Y）
  for (let i = 0; i < seg; i++) {
    idx.push([bottomCenter, ring(0, i), ring(0, i + 1)]);
  }
  // 顶盖（法线 +Y）
  const top = rings - 1;
  for (let i = 0; i < seg; i++) {
    idx.push([topCenter, ring(top, i + 1), ring(top, i)]);
  }
  // 用有符号体积校正绕向：闭合网格必须为正体积（外向法线）
  return orientedManifold(verts, idx);
}

function cylProfile(y0, y1, r) {
  return [
    [y0, r],
    [y1, r],
  ];
}

// 构造三段骨（局部坐标，直立）；各段仅在界面 y 处邻接，不重叠
export function buildSegments(t) {
  const phyBottom = -t;
  const diaphysis = latheManifold([
    [C.diaBottom, C.rMeta],
    [C.diaBottom + 6, C.rMeta - 0.6],
    [20, C.rShaft + 0.6],
    [C.diaTop - 12, C.rShaft],
    [C.diaTop, C.rShaft + 0.9],
  ]);
  const physis = latheManifold(cylProfile(phyBottom, 0, C.rPhy), 32);
  const epiphysis = latheManifold([
    [C.epiBottom, C.rEpiBot],
    [C.epiBottom + 8, C.rEpiBot - 1.2],
    [phyBottom - 4, C.rEpiTop + 0.8],
    [phyBottom, C.rEpiTop],
  ]);
  return { diaphysis, physis, epiphysis };
}

// ---------- 矩阵（列主序，与 THREE.Matrix4 一致） ----------
export function rotZMat(degRad, tx = 0, ty = 0) {
  const c = Math.cos(degRad), s = Math.sin(degRad);
  // R * p + (t - R*t)：绕点 (tx,ty) 旋转
  const m = [
    c, s, 0, 0,
    -s, c, 0, 0,
    0, 0, 1, 0,
    tx - c * tx + s * ty, ty - s * tx - c * ty, 0, 1,
  ];
  return m;
}

// ---------- 楔形截骨刀（三角棱柱，世界坐标） ----------
// 切面 1 过铰链、水平；切面 2 绕铰链（z 轴）转 thetaDeg，
// 楔形位于两平面之间、内侧（+x）。棱柱沿 z 贯通。
export function buildWedge(thetaDeg, hinge, reach = C.wedgeReach) {
  const th = (thetaDeg * Math.PI) / 180;
  const L = reach;
  const H = hinge;
  // 三角形顶点（xy 平面）。楔形向远侧（-y）张开，与生长板/骨骺同侧
  const p0 = [H.x, H.y, 0]; // 铰链（尖端）
  const p1 = [H.x + L, H.y, 0]; // 切面1 内侧端
  const p2 = [H.x + L * Math.cos(th), H.y - L * Math.sin(th), 0]; // 切面2 内侧端（向 -y）
  const z0 = C.wedgeZ;
  // 底三角 0,1,2（z=-z0），顶三角 3,4,5（z=+z0）
  const verts = [
    [p0[0], p0[1], -z0], [p1[0], p1[1], -z0], [p2[0], p2[1], -z0],
    [p0[0], p0[1], z0], [p1[0], p1[1], z0], [p2[0], p2[1], z0],
  ];
  const idx = [
    [0, 1, 2], // 底
    [3, 5, 4], // 顶
    [0, 4, 1], [0, 3, 4], // 侧面 0-1
    [1, 5, 2], [1, 4, 5], // 侧面 1-2
    [2, 3, 0], [2, 5, 3], // 侧面 2-0
  ];
  return orientedManifold(verts, idx);
}

// 有符号体积校正后构造闭合 Manifold
function orientedManifold(verts, idx) {
  let signedVol = 0;
  for (const [a, b, c] of idx) {
    const va = verts[a], vb = verts[b], vc = verts[c];
    signedVol += va[0] * (vb[1] * vc[2] - vb[2] * vc[1])
      - va[1] * (vb[0] * vc[2] - vb[2] * vc[0])
      + va[2] * (vb[0] * vc[1] - vb[1] * vc[0]);
  }
  const finalIdx = signedVol < 0 ? idx.map(([a, b, c]) => [a, c, b]) : idx;
  const mesh = {
    numProp: 3,
    vertProperties: new Float32Array(verts.flat()),
    triVerts: Uint32Array.from(finalIdx.flat()),
  };
  return new M.Manifold(mesh);
}

// ---------- 截骨 + 闭合 ----------
// 先在直立骨上做楔形差集（保证截骨面/生长板交线正确），
// 远端碎块的外翻/闭合旋转交给渲染层组矩阵处理。
export function performOsteotomy(t, thetaDeg) {
  const H = hingePoint(t);
  const wedge = buildWedge(thetaDeg, H);
  const segs = buildSegments(t);

  // 切面1（过铰链、水平面）上方 = 近端；楔形本身位于该平面下方
  const result = {};
  for (const [name, man] of Object.entries(segs)) {
    const proximal = [], distal = [];
    if (thetaDeg < 0.05) {
      // θ≈0：楔形退化，不做切除，整段按切面归类
      const box = man.boundingBox();
      const cy = (box.min[1] + box.max[1]) / 2;
      (cy >= H.y ? proximal : distal).push(man);
    } else {
      let cut;
      try {
        cut = man.subtract(wedge);
      } catch (e) {
        console.warn('boolean failed for', name, e);
        cut = man;
      }
      if (cut.numVert() > 0 && cut.volume() > 1e-6) {
        for (const comp of cut.decompose()) {
          if (comp.volume() < 1e-6) continue;
          // 用碎块全部顶点相对切面1的有符号距离均值分类（斜切面下仍稳健）
          const mesh = comp.getMesh();
          let sum = 0;
          for (let i = 0; i < mesh.numVert; i++) sum += mesh.vertProperties[i * 3 + 1] - H.y;
          (sum / mesh.numVert >= 0 ? proximal : distal).push(comp);
        }
      }
    }
    result[name] = { proximal, distal };
  }
  return { result, wedge, hinge: H, valgusDeg: C.valgusDeg };
}

// 远端碎块姿态矩阵：术前 = 外翻 -valgus；闭合 = 外翻后再内旋 +theta
export function distalMatrix(hinge, valgusDeg, thetaDeg, closed) {
  const total = closed ? -valgusDeg + thetaDeg : -valgusDeg;
  return rotZMat((total * Math.PI) / 180, hinge.x, hinge.y);
}

// 闭合：远端碎块绕铰链旋转 +theta（向内）
export function closureMatrix(hinge, thetaDeg) {
  return rotZMat((thetaDeg * Math.PI) / 180, hinge.x, hinge.y);
}

// Manifold -> three.js BufferGeometry 数据
export function manifoldToGeometryData(man) {
  const mesh = man.getMesh();
  return {
    positions: mesh.vertProperties.slice(0, mesh.numVert * 3),
    indices: mesh.triVerts.slice(),
  };
}

export function safeDelete(...mans) {
  for (const m of mans) {
    try { m && m.delete && m.delete(); } catch { /* noop */ }
  }
}
