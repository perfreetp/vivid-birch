// 笔刷遮罩：alpha 表示"这块被手刷过、锁定不参与全局重撒"。
// 首次落笔时把当时的全局密度倍率存进 base，之后该单元的有效倍率
// = lerp(base, value, alpha)，完全在落笔时刻确定 —— 之后调坡度阈值、
// 调坡位分层都冲不掉手刷区；擦除把 alpha 降回 0，单元重新跟随全局。
export class BrushMask {
  constructor(world, res = 256) {
    this.world = world;
    this.res = res;
    this.alpha = new Float32Array(res * res);
    this.value = new Float32Array(res * res); // 手刷目标倍率（密林>1，疏林<1）
    this.base = new Float32Array(res * res);  // 落笔时的全局倍率快照
  }

  reset() {
    this.alpha.fill(0);
    this.value.fill(0);
    this.base.fill(0);
  }

  // mode: 'dense' | 'sparse' | 'erase'
  // sampleBaseMul(x, z) → 该点当前的全局密度倍率（坡位×坡度），dense/sparse 时必填
  paint(x, z, radius, target, strength, mode, sampleBaseMul) {
    const { res, world } = this;
    const half = world / 2;
    const cell = world / res;
    const i0 = Math.max(0, Math.floor((x - radius + half) / cell));
    const i1 = Math.min(res - 1, Math.ceil((x + radius + half) / cell));
    const j0 = Math.max(0, Math.floor((z - radius + half) / cell));
    const j1 = Math.min(res - 1, Math.ceil((z + radius + half) / cell));
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) {
        const cx = -half + (i + 0.5) * cell;
        const cz = -half + (j + 0.5) * cell;
        const d = Math.hypot(cx - x, cz - z);
        if (d > radius) continue;
        const fall = 0.5 + 0.5 * Math.cos(Math.PI * d / radius); // 中心 1 → 边缘 0
        const a = Math.min(1, fall * strength);
        const idx = j * res + i;
        if (mode === 'erase') {
          this.alpha[idx] = Math.max(0, this.alpha[idx] - a);
        } else {
          if (this.alpha[idx] <= 0) {
            this.base[idx] = sampleBaseMul(cx, cz);
            this.value[idx] = target;
          } else {
            this.value[idx] += (target - this.value[idx]) * a;
          }
          this.alpha[idx] = Math.min(1, this.alpha[idx] + a);
        }
      }
    }
  }

  // 返回 { alpha, mul }：mul 为该单元锁定的密度倍率（仅 alpha>0 时有意义）
  sample(x, z) {
    const { res, world } = this;
    const half = world / 2;
    const fx = Math.min(res - 1.001, Math.max(0, (x + half) / world * res));
    const fz = Math.min(res - 1.001, Math.max(0, (z + half) / world * res));
    const i = Math.floor(fx), j = Math.floor(fz);
    const u = fx - i, v = fz - j;
    const idx = (jj, ii) => jj * res + ii;
    const bil = (arr) => {
      const a = arr[idx(j, i)], b = arr[idx(j, i + 1)];
      const c = arr[idx(j + 1, i)], d = arr[idx(j + 1, i + 1)];
      return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
    };
    const alpha = bil(this.alpha);
    const mul = alpha > 0
      ? bil(this.base) + (bil(this.value) - bil(this.base)) * alpha
      : 0;
    return { alpha, mul };
  }

  // 手刷覆盖率（alpha > 0.5 的面积占比）
  coverage() {
    let n = 0;
    for (let k = 0; k < this.alpha.length; k++) if (this.alpha[k] > 0.5) n++;
    return n / this.alpha.length;
  }

  // 写入 RGBA 纹理数据：R=alpha，G=有效倍率/2（密林绿 / 疏林橙）
  fillTexture(out) {
    const n = this.res * this.res;
    for (let k = 0; k < n; k++) {
      const a = this.alpha[k];
      const mul = this.base[k] + (this.value[k] - this.base[k]) * a;
      out[k * 4] = Math.round(a * 255);
      out[k * 4 + 1] = Math.round(Math.max(0, Math.min(1, mul / 2)) * 255);
      out[k * 4 + 2] = 0;
      out[k * 4 + 3] = 255;
    }
  }
}
