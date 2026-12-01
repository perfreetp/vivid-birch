/*!
 * weave-model.js — 小样织机织造模型（与渲染无关，可在 Node 中测试）
 *
 * 坐标约定（世界单位≈cm）：
 *   X : 幅宽方向，经纱沿 Z 向绷直，经纱 i 的 x 由经密算出的间距 dx 排布
 *   Z : 织造方向。第 p 纬（0 基，即第 p+1 梭）的 z 由纬密 + 打纬力决定的
 *       纬距逐纬累加，z 单调向 -Z 生长
 *   Y : 上下方向。交织点处经/纬中心按 lift 上下错开，做简化叠压
 *
 * 关键语义：每一纬打入时，把“当时组织循环”的整行交织关系快照存入 pick.row；
 * 之后修改组织循环只影响新打入的纬，已织纬的快照永不改变。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.WeaveModel = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /** 生成斜纹矩阵：true = 经纱在上（经组织点）。
   *  每往后一纬，经组织点沿 +X 方向平移 1 根，形成一纬一纬长出的斜线。 */
  function twillMatrix(overCount, n) {
    const m = [];
    for (let r = 0; r < n; r++) {
      const row = [];
      for (let c = 0; c < n; c++) {
        row.push(((c - r + n * 2) % n) < overCount);
      }
      m.push(row);
    }
    return m;
  }

  function cloneCycle(c) {
    return {
      id: c.id,
      name: c.name,
      rows: c.rows,
      cols: c.cols,
      matrix: c.matrix.map(function (r) { return r.slice(); }),
    };
  }

  const PRESETS = {
    plain: {
      id: 'plain', name: '平纹 1/1', rows: 2, cols: 2,
      matrix: [[true, false], [false, true]],
    },
    twill22: {
      id: 'twill22', name: '2/2 斜纹', rows: 4, cols: 4,
      matrix: twillMatrix(2, 4),
    },
    twill31: {
      id: 'twill31', name: '3/1 斜纹', rows: 4, cols: 4,
      matrix: twillMatrix(3, 4),
    },
  };

  function cycleSignature(c) {
    let s = c.rows + 'x' + c.cols + '|';
    for (let r = 0; r < c.rows; r++) {
      for (let c = 0; c < c.cols; c++) s += c.matrix[r][c] ? '1' : '0';
      s += '/';
    }
    return s;
  }

  class WeaveModel {
    constructor(opts) {
      opts = opts || {};
      this.widthCm = opts.widthCm != null ? opts.widthCm : 14;      // 经纱排布幅宽
      this.warpDensity = opts.warpDensity != null ? opts.warpDensity : 28; // 根 / 10cm
      this.weftDensity = opts.weftDensity != null ? opts.weftDensity : 24; // 纬 / 10cm（名义）
      this.beatForce = opts.beatForce != null ? opts.beatForce : 0.8;       // 0..1 打纬力
      this.yarnRadius = opts.yarnRadius != null ? opts.yarnRadius : 0.055;  // 纱线半径（世界单位）
      this.maxPicks = opts.maxPicks != null ? opts.maxPicks : 72;

      this.cycle = cloneCycle(PRESETS.plain); // 当前生效的组织循环（实时可改）
      this.picks = [];                        // 已打入的纬（按时间顺序，含快照）
      this.changes = [];                      // 组织变更操作日志
      this._seq = 0;
      this._lastCycleName = PRESETS.plain.name;
    }

    /* ---------- 密度 → 间距 ---------- */
    get warpCount() {
      // 幅宽内按经密排布，两端各留一个间距量级的边；+1 保证端点有经纱
      return Math.max(8, Math.round(this.widthCm * this.warpDensity / 10) + 1);
    }
    get warpSpacing() {
      const n = this.warpCount;
      return this.widthCm / (n - 1);
    }
    get nominalPickSpacing() {
      return 10 / this.weftDensity; // 名义纬距 cm
    }
    /** 打纬力决定实际纬距：力越大，纬被压得越实，间距越小。
     *  force=0.5 时恰好等于名义纬距；force=0 偏松，force=1 压紧。 */
    pitchForForce(force) {
      return this.nominalPickSpacing * (1.35 - 0.70 * force);
    }
    get currentPitch() { return this.pitchForForce(this.beatForce); }
    /** 交织处上下错开量（简化叠压）：约一个纱径，使上下纱刚好叠压；
     *  打纬越实，crimp 略深一点。 */
    liftForForce(force) { return this.yarnRadius * (1.02 + 0.42 * force); }

    warpX(i) {
      const dx = this.warpSpacing;
      return -(this.warpCount - 1) / 2 * dx + i * dx;
    }
    warpIndexAtX(x) {
      const dx = this.warpSpacing;
      const i = Math.round((x - (-(this.warpCount - 1) / 2 * dx)) / dx);
      return Math.max(0, Math.min(this.warpCount - 1, i));
    }
    pickIndexAtZ(z) {
      const p = this.picks;
      if (!p.length) return -1;
      let best = 0, bd = Infinity;
      for (let k = 0; k < p.length; k++) {
        const d = Math.abs(z - p[k].z);
        if (d < bd) { bd = d; best = k; }
      }
      return best;
    }

    /* ---------- 织造动作 ---------- */
    /** 打入一纬：按“当前”组织循环生成该行的经/纬上下关系快照 */
    addPick() {
      if (this.picks.length >= this.maxPicks) return null;
      const p = this.picks.length;
      const NW = this.warpCount;
      const cyc = this.cycle;
      const row = new Array(NW);
      for (let i = 0; i < NW; i++) {
        const r = p % cyc.rows;
        const c = i % cyc.cols;
        row[i] = !!(cyc.matrix[r] && cyc.matrix[r][c]); // true=经纱在上
      }
      const force = this.beatForce;
      const pitch = this.pitchForForce(force);
      const prevZ = p === 0 ? 0 : this.picks[p - 1].z;
      const pick = {
        index: p,
        z: prevZ - pitch,                 // 向 -Z 逐纬生长
        pitch: pitch,
        force: force,
        lift: this.liftForForce(force),
        row: row,                         // ★ 交织关系快照，永不随后续改循环变化
        cycleId: cyc.id,
        cycleName: cyc.name,
        rows: cyc.rows,
        cols: cyc.cols,
        cycleMatrix: cyc.matrix.map(function (r) { return r.slice(); }),
        cycleSig: cycleSignature(cyc),
      };
      this.picks.push(pick);
      return pick;
    }

    undoPick() { return this.picks.pop() || null; }

    clearWeave() {
      this.picks.length = 0;
      this.changes.length = 0;
    }

    /** 重置为平纹起步的初始演示状态（保留工艺参数），并预织 seed 纬平纹 */
    resetToPlain(seed) {
      this.picks.length = 0;
      this.changes.length = 0;
      this.cycle = cloneCycle(PRESETS.plain);
      this._lastCycleName = PRESETS.plain.name;
      for (let k = 0; k < (seed || 0); k++) this.addPick();
    }

    /* ---------- 组织循环修改（只影响后续纬） ---------- */
    selectPreset(id) {
      const p = PRESETS[id];
      if (!p) return false;
      if (this.cycle.id === id) return true; // 已是该预置
      this._applyCycle(cloneCycle(p));
      return true;
    }
    toggleCell(r, c) {
      if (!this.cycle.matrix[r]) return;
      this.cycle.matrix[r][c] = !this.cycle.matrix[r][c];
      this.cycle.id = 'custom';
      this.cycle.name = '自定义组织';
      this._applyCycle(this.cycle, true);
    }
    /** 调整循环阶数（保留重叠的格子） */
    resizeCycle(rows, cols) {
      rows = Math.max(1, Math.min(8, rows));
      cols = Math.max(1, Math.min(8, cols));
      const m = [];
      for (let r = 0; r < rows; r++) {
        const row = [];
        for (let c = 0; c < cols; c++) {
          row.push(this.cycle.matrix[r] && this.cycle.matrix[r][c] ? true : false);
        }
        m.push(row);
      }
      this.cycle.rows = rows;
      this.cycle.cols = cols;
      this.cycle.matrix = m;
      this.cycle.id = 'custom';
      this.cycle.name = '自定义组织';
      this._applyCycle(this.cycle, true);
    }
    _applyCycle(cycle, keepRef) {
      if (!keepRef) this.cycle = cycle;
      this.changes.push({
        id: ++this._seq,
        atPick: this.picks.length,                 // 该变更之后打入的第 atPick+1 纬起生效
        from: this._lastCycleName,
        to: this.cycle.name,
      });
      this._lastCycleName = this.cycle.name;
    }

    /* ---------- 统计 ---------- */
    get pickCount() { return this.picks.length; }
    get wovenLength() {
      return this.picks.length ? -this.picks[this.picks.length - 1].z : 0; // cm
    }
    get intersectionCount() { return this.picks.length * this.warpCount; }

    /** 布面组织变化边界：
     *  solid   —— 相邻已织纬的循环签名不同（变化已经织入，金线标注）
     *  pending —— 当前循环与最后一纬快照不同（尚未打入，虚线预测位置） */
    boundaries() {
      const out = [];
      const picks = this.picks;
      for (let p = 1; p < picks.length; p++) {
        if (picks[p].cycleSig !== picks[p - 1].cycleSig) {
          out.push({
            kind: 'solid',
            z: picks[p].z,
            pickIndex: p,
            from: picks[p - 1].cycleName,
            to: picks[p].cycleName,
            label: '纹样变更：' + picks[p - 1].cycleName + ' → ' + picks[p].cycleName +
                   '（第 ' + (p + 1) + ' 纬起）',
          });
        }
      }
      const last = picks[picks.length - 1];
      const sig = cycleSignature(this.cycle);
      if (!last || sig !== last.cycleSig) {
        const nextZ = last ? last.z - this.currentPitch : -this.currentPitch;
        out.push({
          kind: 'pending',
          z: nextZ,
          pickIndex: picks.length,
          label: '待生效：当前「' + this.cycle.name + '」将从第 ' + (picks.length + 1) + ' 纬起交织',
        });
      }
      return out;
    }

    /** 取某个交织点的完整信息（点击查询用） */
    crossing(p, i) {
      const pick = this.picks[p];
      if (!pick) return null;
      i = Math.max(0, Math.min(this.warpCount - 1, i));
      return {
        pickIndex: p,
        warpIndex: i,
        warpOver: !!pick.row[i],
        x: this.warpX(i),
        z: pick.z,
        lift: pick.lift,
        pick: pick,
        cycleRowInRepeat: p % pick.rows,
        cycleColInRepeat: i % pick.cols,
      };
    }

    /** 由世界坐标 (x,z) 找最近交织点 */
    hitTest(x, z) {
      if (!this.picks.length) return null;
      const i = this.warpIndexAtX(x);
      const p = this.pickIndexAtZ(z);
      return this.crossing(p, i);
    }
  }

  return { WeaveModel: WeaveModel, PRESETS: PRESETS, cycleSignature: cycleSignature };
});
