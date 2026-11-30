// 拉坯工艺纯逻辑模拟层(无渲染依赖,可在 Node 中测试)
// 剖面由 N 个等高环带组成:r=外半径,in=内半径(0 表示实心),off=塌陷侧向偏移
// 泥料体积 Vm 守恒;壁厚指标 t = Vm / A(A 为外侧展开面积)

export const N_RINGS = 24;
export const STEP = 0.25; // 进度条最小刻度(0..100)

export const STAGES = [
  { name: '揉泥', start: 0, end: 12 },
  { name: '定心', start: 12, end: 32 },
  { name: '开孔', start: 32, end: 52 },
  { name: '拉高', start: 52, end: 80 },
  { name: '收口', start: 80, end: 100 },
];

const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const smooth = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---- 五个工艺关键帧:高度 H + 外轮廓 r(s) + 内腔 in(s),s 为归一化高度 ----
// 内腔从底面(s=0)即有半径,向上延伸;用于开孔/拉高/收口关键帧
const bottomRound = (s) => Math.sqrt(smooth(0, 0.1, s));

const KEYS = [
  {
    p: 0, H: 86,
    r: (s) => 55 * Math.sqrt(Math.max(0.04, 1 - 0.92 * s * s)),
    in: () => 0,
  },
  {
    p: 12, H: 78,
    r: (s) => 50 * (1 - 0.38 * Math.pow(s, 1.7)),
    in: () => 0,
  },
  {
    p: 32, H: 82,
    r: (s) => 47 * (1 - 0.3 * s * s),
    in: () => 0,
  },
  {
    p: 52, H: 84,
    r: (s) => 45 - 9 * s * s,
    in: (s) => 19 * bottomRound(s) * (1 - smooth(0.78, 0.86, s)),
  },
  {
    p: 80, H: 132,
    r: (s) => 36 + 5 * Math.exp(-Math.pow((1 - s) / 0.12, 2)) + 4 * Math.pow(1 - s, 3),
    in: (s) => 25 * bottomRound(s) * (1 - smooth(0.88, 0.95, s)),
  },
  {
    p: 100, H: 136,
    r: (s) => 34 + 4 * (1 - s) ** 3 - 7 * smooth(0.8, 1, s),
    in: (s) => {
      const rad = 23 - 6 * smooth(0.75, 1, s);
      return rad * bottomRound(s) * (1 - smooth(0.88, 0.95, s));
    },
  },
];

function keyframeAt(p) {
  if (p <= KEYS[0].p) return { H: KEYS[0].H, r: KEYS[0].r, in: KEYS[0].in };
  for (let k = 1; k < KEYS.length; k++) {
    if (p <= KEYS[k].p) {
      const A = KEYS[k - 1], B = KEYS[k];
      const f = smooth(0, 1, (p - A.p) / (B.p - A.p));
      return {
        H: A.H + (B.H - A.H) * f,
        r: (s) => A.r(s) + (B.r(s) - A.r(s)) * f,
        in: (s) => A.in(s) + (B.in(s) - A.in(s)) * f,
      };
    }
  }
  const last = KEYS[KEYS.length - 1];
  return { H: last.H, r: last.r, in: last.in };
}

// ---- 几何量 ----
function ringArea(r, inn) {
  return Math.PI * (r * r - inn * inn);
}

export function profileVolume(rings, H) {
  const dy = H / (N_RINGS - 1);
  let v = 0;
  for (let i = 0; i < N_RINGS - 1; i++) {
    const a = ringArea(rings[i].r, rings[i].in);
    const b = ringArea(rings[i + 1].r, rings[i + 1].in);
    v += 0.5 * (a + b) * dy;
  }
  return v;
}

export function lateralArea(rings, H) {
  const dy = H / (N_RINGS - 1);
  let a = 0;
  for (let i = 0; i < N_RINGS - 1; i++) {
    const dr = rings[i + 1].r - rings[i].r;
    const slant = Math.sqrt(dy * dy + dr * dr);
    a += Math.PI * (rings[i].r + rings[i + 1].r) * slant;
  }
  return a;
}

function makeRings(profile) {
  const rings = [];
  for (let i = 0; i < N_RINGS; i++) {
    const s = i / (N_RINGS - 1);
    rings.push({ r: profile.r(s), in: profile.in(s), off: 0 });
  }
  return rings;
}

export function createState(seed = Math.floor(Math.random() * 1e9)) {
  const kf = keyframeAt(0);
  const rings = makeRings(kf);
  const rng = mulberry32(seed);
  const jitter = Array.from({ length: N_RINGS }, () => rng() * 1.2 - 0.6);
  const state = {
    p: 0,
    H: kf.H,
    rings,
    cracks: [],
    collapsed: false,
    collapseT: 0,
    collapseSide: 0,
    splats: [],
    seed,
    jitter,
    weakSide: rng() * Math.PI * 2,
    preCollapse: null,
    finalCollapse: null,
    collapseIdx: 0,
  };
  state.volume = profileVolume(rings, state.H);
  return state;
}

export function metrics(state) {
  const Vout = profileVolume(state.rings, state.H);
  const Vin = profileVolume(
    state.rings.map((g) => ({ r: g.in, in: 0 })), state.H
  );
  const V = Vout - Vin; // 泥料实际体积(扣除内腔)
  const A = lateralArea(state.rings, state.H);
  const t = V / A;
  let maxR = 0, topR = state.rings[N_RINGS - 1].r;
  for (const g of state.rings) maxR = Math.max(maxR, g.r);
  return { volume: V, area: A, thickness: t, maxR, topR, height: state.H };
}

// 每个环带的应力(无量纲):转速平方 × 半径 × 高度系数 / 局部厚度
function ringStress(state, rpmNorm, i) {
  const s = i / (N_RINGS - 1);
  const g = state.rings[i];
  const tl = g.r - g.in;
  return rpmNorm * rpmNorm * g.r * (0.4 + 0.85 * s) / Math.max(tl, 0.5);
}

export function stressMap(state, rpm) {
  const n = rpm / 100;
  const arr = [];
  for (let i = 0; i < N_RINGS; i++) arr.push(ringStress(state, n, i));
  return arr;
}

// 含水率 m:0 干硬 → 1 稀软;stress 量级 ≈ K·n²(Kmax≈1.25)
const crackThreshold = (m) => 0.3 + 0.42 * m;    // 干泥低:易拉裂;湿泥裂纹难发起
const yieldThreshold = (m) => 1.25 - 0.7 * m;   // 湿泥低:易屈服塌落

export function criticalRpm(state, moisture) {
  const m = moisture / 100;
  const sigK = yieldThreshold(m);
  let K = 0;
  for (let i = 0; i < N_RINGS; i++) {
    const s = i / (N_RINGS - 1);
    const g = state.rings[i];
    const tl = g.r - g.in;
    K = Math.max(K, (g.r * (0.4 + 0.85 * s)) / Math.max(tl, 0.5));
  }
  if (K <= 0) return 100;
  return clamp(100 * Math.sqrt(sigK / K), 0, 100);
}

function buildCollapse(state, side) {  const pre = {
    H: state.H,
    rings: state.rings.map((g) => ({ ...g })),
  };
  const finals = state.rings.map((g, i) => {
    const s = i / (N_RINGS - 1);
    const bulge = Math.sin(Math.PI * clamp(s * 1.08, 0, 1));
    return {
      r: g.r * (1 + 0.32 * bulge) + (i === N_RINGS - 1 ? g.r * 0.22 : 0),
      in: g.in * 0.45,
      off: g.r * 0.6 * bulge,
    };
  });
  state.preCollapse = pre;
  state.finalCollapse = { H: state.H * 0.62, rings: finals };
  state.collapseSide = side;
  state.collapsed = true;
  state.collapseT = 0;
  const rng = mulberry32(state.seed + 77);
  const topR = state.rings[N_RINGS - 1].r;
  state.splats = Array.from({ length: 7 }, () => {
    const a = side + (rng() * 0.9 - 0.45);
    const d = topR + 10 + rng() * 38;
    return { x: d * Math.cos(a), r: 2 + rng() * 4.5 };
  });
}

function applyCollapseAt(state, u) {
  const pre = state.preCollapse, fin = state.finalCollapse;
  state.H = pre.H + (fin.H - pre.H) * u;
  for (let i = 0; i < N_RINGS; i++) {
    state.rings[i].r = pre.rings[i].r + (fin.rings[i].r - pre.rings[i].r) * u;
    state.rings[i].in = pre.rings[i].in + (fin.rings[i].in - pre.rings[i].in) * u;
    state.rings[i].off = pre.rings[i].off + (fin.rings[i].off - pre.rings[i].off) * u;
  }
}

// 塌陷动画按真实时间推进(与进度条解耦)
export function tickCollapse(state, realDt) {
  if (!state.collapsed || state.collapseT >= 1) return;
  state.collapseT = clamp(state.collapseT + realDt / 1.15, 0, 1);
  const u = state.collapseT * state.collapseT * (3 - 2 * state.collapseT);
  applyCollapseAt(state, u);
}

// 单步推进(dp 为进度增量),rpm:0..100,moisture:0..100
export function step(state, dp, rpm, moisture) {
  if (state.collapsed || state.p >= 100) return;
  dp = Math.min(dp, 100 - state.p);
  if (dp <= 0) return;
  state.p = +(state.p + dp).toFixed(4);

  const m = moisture / 100;
  const nRpm = rpm / 100;
  const kf = keyframeAt(state.p);
  const k = 1 - Math.exp(-0.12 * dp);

  // 1. 向当前工艺关键帧的目标轮廓松弛(内腔先按关键帧腔形松弛,稍后精确守恒)
  const cavityKey = state.p > 30;
  for (let i = 0; i < N_RINGS; i++) {
    const s = i / (N_RINGS - 1);
    const g = state.rings[i];
    g.r += (kf.r(s) - g.r) * k;
    if (cavityKey) {
      const targetIn = Math.min(kf.in(s), g.r - 1.2);
      g.in += (targetIn - g.in) * k;
      if (g.in < 0.02) g.in = 0;
    }
  }
  state.H += (kf.H - state.H) * k;

  // 2. 离心蠕变:转速越高外扩越快;湿软泥更明显,口沿约束最弱
  const softness = 0.35 + 1.05 * m;
  const spin = nRpm * nRpm * softness;
  for (let i = 0; i < N_RINGS; i++) {
    const s = i / (N_RINGS - 1);
    const g = state.rings[i];
    g.r += dp * 0.016 * spin * (0.35 + 0.9 * s) * g.r;
  }

  // 3. 体积守恒(单步闭式修正,避免反馈滞后)
  //    实心阶段:调高度;开孔后:把超出泥料体积的部分灌进内腔 → 壁变薄
  if (!cavityKey) {
    const Vout = profileVolume(state.rings, state.H);
    state.H = clamp(state.H * state.volume / Math.max(Vout, 1e-6), 40, 200);
  } else {
    // 开孔首帧播种:按关键帧腔形给出非零内腔
    if (!state.rings.some((g) => g.in > 0.05)) {
      state.rings.forEach((g, i) => {
        g.in = Math.min(kf.in(i / (N_RINGS - 1)), g.r - 1.2);
      });
    }
    const Vout = profileVolume(state.rings, state.H);
    const targetInner = Math.max(0, Vout - state.volume);
    const Vin = profileVolume(
      state.rings.map((g) => ({ r: g.in, in: 0 })), state.H
    );
    if (Vin > 1e-5) {
      const q = Math.sqrt(Math.max(targetInner, 0.002) / Vin);
      for (const g of state.rings) g.in = clamp(g.in * q, 0, g.r - 1.2);
    }
    // 物理可行性兜底:内腔已贴到外壁仍装不下材料时,放外轮廓
    let Vclay = profileVolume(state.rings, state.H) - profileVolume(
      state.rings.map((g) => ({ r: g.in, in: 0 })), state.H
    );
    if (Vclay < state.volume * 0.999) {
      const q = Math.sqrt(state.volume / Math.max(Vclay, 1e-6));
      for (const g of state.rings) {
        g.r *= q;
        g.in = clamp(g.in, 0, g.r - 1.2);
      }
    }
  }

  // 4. 应力 → 裂纹 / 塌陷(开孔之后才有意义)
  if (state.p > 30 && rpm > 0) {
    const sigC = crackThreshold(m);
    const sigK = yieldThreshold(m);
    let maxSig = 0, maxI = 0;
    for (let i = 0; i < N_RINGS; i++) {
      const sig = ringStress(state, nRpm, i);
      if (sig > maxSig) { maxSig = sig; maxI = i; }
      if (sig > sigC) {
        const angle = state.weakSide + state.jitter[i];
        let crack = state.cracks.find((c) => c.ring === i);
        if (!crack && state.cracks.length < 24) {
          crack = { ring: i, angle, severity: 0 };
          state.cracks.push(crack);
        }
        if (crack) {
          crack.severity = clamp(
            crack.severity + 0.045 * dp * (sig / sigC - 1), 0, 1
          );
          const tl = state.rings[i].r - state.rings[i].in;
          crack.len = crack.severity * 0.9 * tl;
        }
      }
    }
    const worstCrack = state.cracks.reduce(
      (a, c) => (c.severity > (a?.severity ?? -1) ? c : a), null
    );
    if (maxSig > sigK) {
      const side = state.weakSide + state.jitter[maxI];
      buildCollapse(state, side);
    } else if (worstCrack && worstCrack.severity > 0.98 && maxSig > 1.25 * sigC) {
      buildCollapse(state, worstCrack.angle);
    }
  }
}

// ---- 时间轴:量化快照,支持回拖精确复原 ----
const idxOf = (p) => Math.round(p / STEP);

export class Timeline {
  constructor(seed) {
    this.snapshots = new Map();
    this.branchIdx = 0;
    this.controlDirty = false;
    this.reset(seed);
  }

  snapshot(state) {
    return {
      p: state.p,
      H: state.H,
      rings: state.rings.map((g) => ({ ...g })),
      cracks: state.cracks.map((c) => ({ ...c })),
      collapsed: state.collapsed,
      collapseT: state.collapseT,
      collapseSide: state.collapseSide,
      splats: state.splats.map((s) => ({ ...s })),
      preCollapse: state.preCollapse
        ? { H: state.preCollapse.H, rings: state.preCollapse.rings.map((g) => ({ ...g })) }
        : null,
      finalCollapse: state.finalCollapse
        ? { H: state.finalCollapse.H, rings: state.finalCollapse.rings.map((g) => ({ ...g })) }
        : null,
      collapseIdx: state.collapseIdx,
      volume: state.volume,
      seed: state.seed,
      jitter: state.jitter.slice(),
      weakSide: state.weakSide,
    };
  }

  restore(snap, state) {
    state.p = snap.p;
    state.H = snap.H;
    state.rings = snap.rings.map((g) => ({ ...g }));
    state.cracks = snap.cracks.map((c) => ({ ...c }));
    state.collapsed = snap.collapsed;
    state.collapseT = snap.collapseT;
    state.collapseSide = snap.collapseSide;
    state.splats = snap.splats.map((s) => ({ ...s }));
    state.preCollapse = snap.preCollapse
      ? { H: snap.preCollapse.H, rings: snap.preCollapse.rings.map((g) => ({ ...g })) }
      : null;
    state.finalCollapse = snap.finalCollapse
      ? { H: snap.finalCollapse.H, rings: snap.finalCollapse.rings.map((g) => ({ ...g })) }
      : null;
    state.collapseIdx = snap.collapseIdx ?? 0;
    state.volume = snap.volume;
    state.seed = snap.seed;
    state.jitter = snap.jitter.slice();
    state.weakSide = snap.weakSide;
  }

  reset(seed) {
    const fresh = createState(seed);
    this.snapshots.clear();
    this.snapshots.set(0, this.snapshot(fresh));
    this.branchIdx = 0;
    this.controlDirty = false;
    return fresh;
  }

  // 改动转速/含水率后标记:下一次向前推进将从当前位置分叉重算
  markControlChange(state) {
    this.controlDirty = true;
    this.branchIdx = idxOf(state.p);
  }

  // 把 state 推进/回退到 targetP;返回 state 本身
  seek(state, targetP, rpm, moisture) {
    targetP = clamp(Math.round(targetP / STEP) * STEP, 0, 100);
    const targetIdx = idxOf(targetP);

    if (targetIdx <= this.branchIdx || (!this.controlDirty && targetIdx <= this.maxIdx())) {
      const snap = this.snapshots.get(targetIdx);
      if (snap) {
        this.restore(snap, state);
        return state;
      }
    }

    // 分叉:丢弃分叉点之后的旧历史
    if (this.controlDirty) {
      const base = this.snapshots.get(this.branchIdx);
      if (base) this.restore(base, state);
      for (const k of [...this.snapshots.keys()]) {
        if (k > this.branchIdx) this.snapshots.delete(k);
      }
      this.controlDirty = false;
    }

    let cur = idxOf(state.p);
    while (cur < targetIdx) {
      // 已处于塌陷态:按进度刻度展开中间形变,使回拖能看到塌陷过程
      if (state.collapsed) {
        if (!state.collapseIdx) state.collapseIdx = cur;
        cur++;
        state.p = cur * STEP;
        const u = clamp((cur - state.collapseIdx) / 12, 0, 1);
        state.collapseT = u;
        applyCollapseAt(state, u);
        this.snapshots.set(cur, this.snapshot(state));
        continue;
      }
      step(state, STEP, rpm, moisture);
      cur = idxOf(state.p);
      if (state.collapsed) state.collapseIdx = cur; // 该刻度保存的是塌前一帧(u=0)
      this.snapshots.set(cur, this.snapshot(state));
    }
    return state;
  }

  maxIdx() {
    let m = 0;
    for (const k of this.snapshots.keys()) m = Math.max(m, k);
    return m;
  }
}
