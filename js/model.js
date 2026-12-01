/* 提花龙头示意：常量、预置纹板与纯数据映射 */
(function () {
  'use strict';

  const J = window.Jacquard = window.Jacquard || {};

  J.W = 1260;
  J.H = 780;

  J.ROWS = 16;          // 预置纹板行数：一次送板 / 一根纬纱对应一行
  J.CHANNELS = 12;      // 孔位列数 = 横针数 = 竖钩数 = 经纱数
  J.GROUP_SIZE = 3;     // 每 3 根经纱组成一个组织组
  J.GROUPS = J.CHANNELS / J.GROUP_SIZE;

  // 统一的通道纵向坐标：孔位、横针、竖钩、综丝眼、经纱共用同一 y 序。
  J.Y0 = 220;
  J.Y_PITCH = 35;
  J.yOf = function (c) { return J.Y0 + c * J.Y_PITCH; };

  // 左侧展开纹板：送板行沿 x 方向排列，当前探针列固定在 PROBE_X。
  J.PROBE_X = 270;
  J.CARD_COL_PITCH = 14;
  J.CARD_VISIBLE_LEFT = 158;
  J.CARD_VISIBLE_RIGHT = 304;

  // 中间传动区 x 坐标。
  J.NEEDLE_X0 = 322;
  J.NEEDLE_W = 154;
  J.NEEDLE_X1 = J.NEEDLE_X0 + J.NEEDLE_W;
  J.HOOK_X = 522;
  J.HEDDLE_X = 704;
  J.FELL_X = 806;       // 织口 / 当前纬纱交错列

  // 右侧组织图：x 方向是 16 个纹板行（纬行），y 方向是 12 根经纱。
  J.FAB_X0 = 862;
  J.FAB_COL_PITCH = 20;
  J.FAB_X_OF_ROW = function (r) { return J.FAB_X0 + r * J.FAB_COL_PITCH; };

  J.LIFT_WARP_PX = 30;
  J.LIFT_HOOK_PX = 38;
  J.LIFT_NEEDLE_PX = 10;

  J.WARP_COLORS = ['#2563eb', '#0d9488', '#7c3aed', '#db2777'];
  J.WEFT_COLOR = '#b45309';
  J.WEFT_HOT = '#dc2626';
  J.ACCENT = '#f59e0b';

  function mulberry32(seed) {
    return function () {
      let t = seed += 0x6D2B79F5;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // 规整纹板：4 个经纱组按对称孔组序列循环，孔序有明确行列规律。
  // 每个数字是一个 4 位组掩码，bit g 表示第 g 组的 3 根经纱全部有孔。
  const REGULAR_GROUP_MASKS = [
    0b0001, // 仅组 0：3 针
    0b0011, // 组 0+1：6 针
    0b0111, // 组 0+1+2：9 针
    0b1110, // 组 1+2+3：9 针
    0b1100, // 组 2+3：6 针
    0b1000, // 仅组 3：3 针
    0b1100, // 组 2+3
    0b0110, // 组 1+2
    0b0011, // 组 0+1
    0b0001, // 组 0
    0b0011,
    0b0111,
    0b1111, // 四组全开：12 针
    0b1110,
    0b1100,
    0b1000
  ];

  function createRegularCard() {
    const card = [];
    for (let r = 0; r < J.ROWS; r += 1) {
      const mask = REGULAR_GROUP_MASKS[r % REGULAR_GROUP_MASKS.length];
      const row = [];
      for (let c = 0; c < J.CHANNELS; c += 1) {
        const g = Math.floor(c / J.GROUP_SIZE);
        row.push((mask & (1 << g)) ? 1 : 0);
      }
      card.push(row);
    }
    return card;
  }

  // 打乱纹板：固定种子的随机 16×12 孔位，避免每次刷新变化，便于课堂复现。
  function createShuffledCard() {
    const rand = mulberry32(20261202);
    const card = [];
    for (let r = 0; r < J.ROWS; r += 1) {
      const row = [];
      let holes = 0;
      for (let c = 0; c < J.CHANNELS; c += 1) {
        // 约 48% 有孔；再用随机数制造成组/散孔混合。
        const v = rand() < 0.48 ? 1 : 0;
        row.push(v);
        holes += v;
      }
      // 保证每行至少 3 个、至多 10 个孔，读数和画面都不会极端。
      while (holes < 3) {
        const c = Math.floor(rand() * J.CHANNELS);
        if (!row[c]) { row[c] = 1; holes += 1; }
      }
      while (holes > 10) {
        const c = Math.floor(rand() * J.CHANNELS);
        if (row[c]) { row[c] = 0; holes -= 1; }
      }
      card.push(row);
    }
    return card;
  }

  J.CARDS = {
    regular: {
      id: 'regular',
      name: '规整孔序',
      short: '规整板',
      data: createRegularCard()
    },
    shuffled: {
      id: 'shuffled',
      name: '打乱孔序',
      short: '打乱板',
      data: createShuffledCard()
    }
  };

  J.countRowHoles = function (row) {
    let n = 0;
    for (let i = 0; i < row.length; i += 1) n += row[i];
    return n;
  };

  J.activeGroups = function (row) {
    const groups = new Set();
    row.forEach((hole, c) => {
      if (hole) groups.add(Math.floor(c / J.GROUP_SIZE));
    });
    return groups.size;
  };

  J.clamp = function (v, min, max) { return Math.max(min, Math.min(max, v)); };
  J.mod = function (n, m) { return ((n % m) + m) % m; };
  J.pad2 = function (n) { return String(n).padStart(2, '0'); };
})();
