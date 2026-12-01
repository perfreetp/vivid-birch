/* Fabric.js 场景构建与逐帧状态更新 */
(function () {
  'use strict';

  const J = window.Jacquard;
  const F = window.fabric;
  const FONT = '"Segoe UI", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", system-ui, sans-serif';

  J.createScene = function (canvasEl) {
    const canvas = new F.Canvas(canvasEl, {
      width: J.W,
      height: J.H,
      backgroundColor: '#f7f3ea',
      selection: false,
      preserveObjectStacking: true,
      enableRetina: true
    });
    canvas.setDimensions({ width: J.W, height: J.H });
    canvas.hoverCursor = 'default';

    const state = {
      cardKey: 'regular',
      card: J.CARDS.regular.data,
      scroll: 0,
      scrollGoal: 0,
      dragging: false,
      selected: -1,
      row: 0,
      lift: new Array(J.CHANNELS).fill(0)
    };

    const refs = {
      channels: [],
      cardSlots: [],
      cardHoles: [],
      cells: [],
      shedWarp: [],
      shedWeft: [],
      guideLines: [],
      guideDots: []
    };

    function text(str, x, y, options) {
      return new F.Text(str, Object.assign({
        left: x,
        top: y,
        fontFamily: FONT,
        fontSize: 16,
        fontWeight: '600',
        fill: '#1e293b',
        selectable: false,
        evented: false
      }, options || {}));
    }

    function line(points, options) {
      return new F.Line(points, Object.assign({
        stroke: '#334155',
        strokeWidth: 3,
        strokeLineCap: 'round',
        selectable: false,
        evented: false
      }, options || {}));
    }

    function rect(options) {
      return new F.Rect(Object.assign({
        selectable: false,
        evented: false
      }, options || {}));
    }

    function setLineCoords(obj, x1, y1, x2, y2) {
      obj.set({ x1: x1, y1: y1, x2: x2, y2: y2 });
    }

    function buildBackground() {
      canvas.add(rect({
        left: 22, top: 72, width: 286, height: 688, rx: 22,
        fill: '#eaf1f8', stroke: '#d3deec', strokeWidth: 1.5
      }));
      canvas.add(rect({
        left: 322, top: 72, width: 360, height: 688, rx: 22,
        fill: '#f3f0e8', stroke: '#e0d8c8', strokeWidth: 1.5
      }));
      canvas.add(rect({
        left: 690, top: 72, width: 548, height: 688, rx: 22,
        fill: '#f8efe1', stroke: '#e7d6b8', strokeWidth: 1.5
      }));

      canvas.add(text('① 纹板绕在滚筒上', 44, 92, { originY: 'center', fontSize: 19, fontWeight: '800', fill: '#172033' }));
      canvas.add(text('② 横针 → 竖钩 → 综丝', 344, 92, { originY: 'center', fontSize: 19, fontWeight: '800', fill: '#172033' }));
      canvas.add(text('③ 经纱开口与显花组织', 712, 92, { originY: 'center', fontSize: 19, fontWeight: '800', fill: '#172033' }));

      canvas.add(text('展开孔列：每列=一个纹板行', 154, 128, { fontSize: 13, fontWeight: '700', fill: '#8a6d3b' }));
      canvas.add(text('同色通道同序', 350, 128, { fontSize: 13, fontWeight: '700', fill: '#6b7280' }));
      canvas.add(text('16 纬行 × 12 经纱', 930, 128, { fontSize: 13, fontWeight: '700', fill: '#8a5a18' }));
    }

    function buildDrumAndCard() {
      // 滚筒：左侧圆形端面 + 随送板转动的辐条。
      canvas.add(new F.Circle({
        radius: 104, left: 88 - 104, top: 405 - 104,
        fill: '#c7d2e0', stroke: '#64748b', strokeWidth: 5,
        selectable: false, evented: false
      }));
      canvas.add(new F.Circle({
        radius: 88, left: 88 - 88, top: 405 - 88,
        fill: '#e2e8f0', stroke: '#94a3b8', strokeWidth: 2,
        selectable: false, evented: false
      }));

      const spokeObjects = [];
      for (let i = 0; i < 8; i += 1) {
        const a = (i * Math.PI) / 4;
        spokeObjects.push(line([0, 0, Math.cos(a) * 82, Math.sin(a) * 82], {
          stroke: '#7c8da3', strokeWidth: 5
        }));
      }
      spokeObjects.push(new F.Circle({
        radius: 25, left: -25, top: -25, fill: '#64748b', stroke: '#475569', strokeWidth: 3
      }));
      refs.drumSpin = new F.Group(spokeObjects, {
        left: 88, top: 405, originX: 'center', originY: 'center',
        selectable: false, evented: false
      });
      canvas.add(refs.drumSpin);
      canvas.add(text('滚筒', 88, 405, {
        originX: 'center', originY: 'center', fontSize: 15, fontWeight: '800', fill: '#ffffff'
      }));

      // 纹板基底（右侧长孔列区域压在滚筒右缘，表示板绕在筒上）。
      canvas.add(rect({
        left: 146, top: 116, width: 170, height: 596, rx: 16,
        fill: '#fff7e6', stroke: '#c8a45d', strokeWidth: 3,
        shadow: new F.Shadow({ color: 'rgba(120,83,20,.20)', blur: 18, offsetX: 0, offsetY: 8 })
      }));
      canvas.add(rect({
        left: 158, top: 156, width: 146, height: 456, rx: 10,
        fill: 'rgba(255,255,255,.34)', stroke: 'rgba(194,162,103,.35)', strokeWidth: 1
      }));

      refs.activeBand = rect({
        left: J.PROBE_X - 8, top: 156, width: 16, height: 456, rx: 8,
        fill: 'rgba(225,29,72,.10)', stroke: 'rgba(225,29,72,.35)', strokeWidth: 1
      });
      canvas.add(refs.activeBand);

      // 固定探针线：当前对齐的孔列必须落在这条线上。
      canvas.add(line([J.PROBE_X, 164, J.PROBE_X, 612], {
        stroke: '#e11d48', strokeWidth: 2.5, strokeDashArray: [7, 6], opacity: .78
      }));
      canvas.add(new F.Polygon([
        { x: J.PROBE_X - 9, y: 150 },
        { x: J.PROBE_X + 9, y: 150 },
        { x: J.PROBE_X, y: 166 }
      ], {
        fill: '#e11d48', stroke: '#be123c', strokeWidth: 1,
        selectable: false, evented: false
      }));

      // 固定数量的孔位槽位，随 scroll 连续重绑到无限循环的行索引。
      const offsets = [];
      for (let j = -8; j <= 3; j += 1) offsets.push(j);
      offsets.forEach(function (offset) {
        const slot = { offset: offset, holes: [] };
        for (let c = 0; c < J.CHANNELS; c += 1) {
          const hole = new F.Circle({
            radius: 6.1,
            left: J.PROBE_X - 6,
            top: J.yOf(c) - 6,
            fill: '#f6ead0',
            stroke: '#c2a267',
            strokeWidth: 1.2,
            selectable: false,
            evented: false
          });
          slot.holes.push(hole);
          refs.cardHoles.push(hole);
          canvas.add(hole);
        }
        refs.cardSlots.push(slot);
      });

      refs.rowPill = rect({
        left: J.PROBE_X - 48, top: 724, width: 96, height: 28, rx: 14,
        fill: '#e11d48', stroke: '#be123c', strokeWidth: 1
      });
      canvas.add(refs.rowPill);
      refs.rowTag = text('第 01 行', J.PROBE_X, 738, {
        originX: 'center', originY: 'center', fontSize: 14, fontWeight: '800', fill: '#ffffff'
      });
      canvas.add(refs.rowTag);
    }

    function buildMechanism() {
      canvas.add(rect({
        left: 632, top: 150, width: 142, height: 492, rx: 14,
        fill: 'rgba(148,163,184,.10)', stroke: '#94a3b8', strokeWidth: 4
      }));
      canvas.add(text('综框 · 综丝眼', 703, 132, {
        originX: 'center', originY: 'center', fontSize: 15, fontWeight: '800', fill: '#475569'
      }));

      for (let c = 0; c < J.CHANNELS; c += 1) {
        const y = J.yOf(c);
        const g = Math.floor(c / J.GROUP_SIZE);
        const color = J.WARP_COLORS[g];

        canvas.add(rect({
          left: 330, top: y - 18, width: 486, height: 36, rx: 12,
          fill: g % 2 ? 'rgba(124,58,237,.045)' : 'rgba(37,99,235,.045)'
        }));

        const needle = rect({
          left: J.NEEDLE_X0, top: y - 4, width: J.NEEDLE_W, height: 8, rx: 4,
          fill: '#64748b', stroke: '#334155', strokeWidth: 1
        });
        canvas.add(needle);

        canvas.add(rect({
          left: J.NEEDLE_X1 - 6, top: y - 11, width: 17, height: 22, rx: 4,
          fill: '#e2e8f0', stroke: '#94a3b8', strokeWidth: 1.5
        }));
        canvas.add(new F.Polyline([
          J.NEEDLE_X1 + 4, y - 8,
          J.NEEDLE_X1 + 12, y + 8,
          J.NEEDLE_X1 + 20, y - 8,
          J.NEEDLE_X1 + 28, y + 8,
          J.NEEDLE_X1 + 36, y - 8
        ], {
          stroke: '#94a3b8', strokeWidth: 2, fill: 'none',
          strokeLineCap: 'round', strokeLineJoin: 'round',
          selectable: false, evented: false
        }));

        const crank = line([J.NEEDLE_X1, y, J.HOOK_X, y + 8], {
          stroke: '#94a3b8', strokeWidth: 3
        });
        canvas.add(crank);

        const hookShank = rect({
          left: J.HOOK_X - 3, top: y - 46, width: 6, height: 74, rx: 3, fill: '#334155'
        });
        const hookHead = rect({
          left: J.HOOK_X, top: y - 52, width: 24, height: 7, rx: 3.5, fill: '#334155'
        });
        const hookTip = rect({
          left: J.HOOK_X + 18, top: y - 52, width: 7, height: 20, rx: 3.5, fill: '#334155'
        });
        canvas.add(hookShank);
        canvas.add(hookHead);
        canvas.add(hookTip);

        const cord = line([J.HOOK_X + 3, y + 28, J.HEDDLE_X, y], {
          stroke: '#9a3412', strokeWidth: 2.5, opacity: .86
        });
        canvas.add(cord);

        const warpLeft = line([620, y, J.HEDDLE_X, y], {
          stroke: color, strokeWidth: 4
        });
        const warpRight = line([J.HEDDLE_X, y, J.FELL_X, y], {
          stroke: color, strokeWidth: 4
        });
        canvas.add(warpLeft);
        canvas.add(warpRight);

        const eye = new F.Circle({
          radius: 6, left: J.HEDDLE_X - 6, top: y - 6,
          fill: '#ffffff', stroke: color, strokeWidth: 3,
          selectable: false, evented: false
        });
        canvas.add(eye);

        canvas.add(text(String(c + 1), 822, y, {
          originX: 'center', originY: 'center', fontSize: 10, fontWeight: '800', fill: '#94a3b8'
        }));

        // 透明命中区：只让横针阵列可点，不影响其余对象。
        const hit = rect({
          left: J.NEEDLE_X0 - 10, top: y - 20, width: J.NEEDLE_W + 44, height: 40, rx: 10,
          fill: 'rgba(0,0,0,0.001)',
          evented: true,
          hoverCursor: 'pointer'
        });
        hit.channelIndex = c;
        canvas.add(hit);

        refs.channels.push({
          c: c, y: y, g: g, color: color,
          needle: needle, crank: crank,
          hookParts: [hookShank, hookHead, hookTip],
          hookBaseTops: [y - 46, y - 52, y - 52],
          cord: cord, warpLeft: warpLeft, warpRight: warpRight, eye: eye, hit: hit
        });
      }
    }

    function buildWeave() {
      canvas.add(rect({
        left: 832, top: 150, width: 404, height: 492, rx: 16,
        fill: '#fffdf7', stroke: '#d8c49a', strokeWidth: 2
      }));

      // 4 个经纱组：每组 3 根通道，用交替色带与右侧括号标识。
      for (let g = 0; g < J.GROUPS; g += 1) {
        const startC = g * J.GROUP_SIZE;
        const yStart = J.yOf(startC);
        const yEnd = J.yOf(startC + J.GROUP_SIZE - 1);
        const bandTop = yStart - 20;
        const bandHeight = (yEnd - yStart) + 40;
        const color = J.WARP_COLORS[g];

        canvas.add(rect({
          left: 846, top: bandTop, width: 330, height: bandHeight, rx: 10,
          fill: g % 2 ? 'rgba(124,58,237,.055)' : 'rgba(37,99,235,.055)'
        }));
        canvas.add(line([1178, bandTop + 6, 1178, bandTop + bandHeight - 6], {
          stroke: color, strokeWidth: 3
        }));
        canvas.add(line([1170, bandTop + 6, 1178, bandTop + 6], { stroke: color, strokeWidth: 3 }));
        canvas.add(line([1170, bandTop + bandHeight - 6, 1178, bandTop + bandHeight - 6], {
          stroke: color, strokeWidth: 3
        }));
        canvas.add(text('组' + (g + 1), 1188, (yStart + yEnd) / 2, {
          originY: 'center', fontSize: 13, fontWeight: '850', fill: color
        }));
      }

      // 底层连续经纱/纬纱。
      for (let c = 0; c < J.CHANNELS; c += 1) {
        canvas.add(line([846, J.yOf(c), 1176, J.yOf(c)], {
          stroke: J.WARP_COLORS[Math.floor(c / J.GROUP_SIZE)],
          strokeWidth: 5, opacity: .22
        }));
      }
      for (let r = 0; r < J.ROWS; r += 1) {
        const x = J.FAB_X_OF_ROW(r);
        canvas.add(line([x, 176, x, 612], {
          stroke: J.WEFT_COLOR, strokeWidth: 5, opacity: .20
        }));
      }

      refs.currentBand = rect({
        left: J.FAB_X_OF_ROW(0) - 11, top: 180, width: 22, height: 444, rx: 8,
        fill: 'rgba(225,29,72,.10)', stroke: '#e11d48', strokeWidth: 1.5,
        strokeDashArray: [5, 4]
      });
      canvas.add(refs.currentBand);
      refs.weftPill = rect({
        left: J.FAB_X_OF_ROW(0) - 12, top: 158, width: 24, height: 20, rx: 10,
        fill: '#e11d48', stroke: '#be123c', strokeWidth: 1
      });
      canvas.add(refs.weftPill);
      refs.weftTag = text('1', J.FAB_X_OF_ROW(0), 168, {
        originX: 'center', originY: 'center', fontSize: 13, fontWeight: '850', fill: '#ffffff'
      });
      canvas.add(refs.weftTag);

      // 16×12 交织单元：有孔=经纱在上；无孔=纬纱在上。
      for (let r = 0; r < J.ROWS; r += 1) {
        const rowCells = [];
        for (let c = 0; c < J.CHANNELS; c += 1) {
          const x = J.FAB_X_OF_ROW(r);
          const y = J.yOf(c);
          const color = J.WARP_COLORS[Math.floor(c / J.GROUP_SIZE)];
          const warpTop = rect({
            left: x - 12.5, top: y - 5, width: 25, height: 10, rx: 5, fill: color
          });
          const weftTop = rect({
            left: x - 5, top: y - 21, width: 10, height: 42, rx: 5, fill: J.WEFT_COLOR
          });
          canvas.add(warpTop);
          canvas.add(weftTop);
          rowCells.push({ warp: warpTop, weft: weftTop });
        }
        refs.cells[r] = rowCells;
      }

      // 织口处的当前纬纱与当前行交错，实时显示开口处的上下关系。
      refs.shedWeftLine = line([J.FELL_X, 176, J.FELL_X, 612], {
        stroke: J.WEFT_HOT, strokeWidth: 6, opacity: .92
      });
      canvas.add(refs.shedWeftLine);
      canvas.add(text('当前纬交错', J.FELL_X, 142, {
        originX: 'center', originY: 'center', fontSize: 13, fontWeight: '850', fill: '#dc2626'
      }));
      for (let c = 0; c < J.CHANNELS; c += 1) {
        const y = J.yOf(c);
        const color = J.WARP_COLORS[Math.floor(c / J.GROUP_SIZE)];
        const shedWarp = rect({
          left: J.FELL_X - 13, top: y - 5, width: 26, height: 10, rx: 5, fill: color
        });
        const shedWeft = rect({
          left: J.FELL_X - 5, top: y - 21, width: 10, height: 42, rx: 5, fill: J.WEFT_HOT
        });
        canvas.add(shedWarp);
        canvas.add(shedWeft);
        refs.shedWarp.push(shedWarp);
        refs.shedWeft.push(shedWeft);
      }

      canvas.add(text('组织循环展开：横向每列 = 一个纹板行（纬行），纵向每行 = 一根经纱；亮色覆盖处即交织在上的纱线。',
        1034, 676, { originX: 'center', fontSize: 13, fontWeight: '700', fill: '#8a5a18' }));

      refs.selBand = rect({
        left: 846, top: 0, width: 330, height: 36, rx: 10,
        fill: 'rgba(245,158,11,.16)', stroke: '#f59e0b', strokeWidth: 2, visible: false
      });
      canvas.add(refs.selBand);

      applyWeavePattern();
      updateShed(0);
      updateCurrentColumn(0);
      refs.lastColumnRow = 0;
    }

    function buildGuides() {
      for (let i = 0; i < 4; i += 1) {
        const g = line([0, 0, 1, 0], {
          stroke: J.ACCENT, strokeWidth: 4,
          strokeDashArray: [9, 6], opacity: .96, visible: false
        });
        canvas.add(g);
        refs.guideLines.push(g);
      }
      for (let i = 0; i < 3; i += 1) {
        const d = new F.Circle({
          radius: 7, left: -7, top: -7, fill: J.ACCENT,
          stroke: '#ffffff', strokeWidth: 2, visible: false,
          selectable: false, evented: false
        });
        canvas.add(d);
        refs.guideDots.push(d);
      }
    }

    function applyWeavePattern() {
      for (let r = 0; r < J.ROWS; r += 1) {
        for (let c = 0; c < J.CHANNELS; c += 1) {
          const cell = refs.cells[r][c];
          const hole = state.card[r][c] === 1;
          cell.warp.visible = hole;
          cell.weft.visible = !hole;
        }
      }
    }

    function updateShed(row) {
      for (let c = 0; c < J.CHANNELS; c += 1) {
        const hole = state.card[row][c] === 1;
        refs.shedWarp[c].visible = hole;
        refs.shedWeft[c].visible = !hole;
      }
    }

    function updateCurrentColumn(row) {
      const x = J.FAB_X_OF_ROW(row);
      refs.currentBand.set({ left: x - 11 });
      refs.weftPill.set({ left: x - 12 });
      refs.weftTag.set({ left: x, text: String(row + 1) });
    }

    function setCard(key) {
      state.cardKey = key;
      state.card = J.CARDS[key].data;
      state.scroll = 0;
      state.scrollGoal = 0;
      state.dragging = false;
      state.selected = -1;
      state.row = 0;
      state.lift = new Array(J.CHANNELS).fill(0);
      refs.selBand.visible = false;
      refs.guideLines.forEach(function (g) { g.visible = false; });
      refs.guideDots.forEach(function (d) { d.visible = false; });
      refs.lastColumnRow = -1;
      applyWeavePattern();
      updateShed(0);
      updateCurrentColumn(0);
      refs.rowTag.set('text', '第 01 行');
      refs.lastColumnRow = 0;
    }

    function selectChannel(c) {
      state.selected = c;
      const on = c >= 0;
      refs.selBand.visible = on;
      refs.guideLines.forEach(function (g) { g.visible = on; });
      refs.guideDots.forEach(function (d) { d.visible = on; });
    }

    function clearSelection() {
      selectChannel(-1);
    }

    function getReadout() {
      const row = state.row;
      const rowData = state.card[row];
      const holes = J.countRowHoles(rowData);
      let selected = null;
      if (state.selected >= 0) {
        const c = state.selected;
        selected = {
          c: c + 1,
          group: Math.floor(c / J.GROUP_SIZE) + 1,
          hole: rowData[c] === 1,
          lift: state.lift[c]
        };
      }
      return {
        row: row + 1,
        rowIndex: row,
        rows: J.ROWS,
        cardKey: state.cardKey,
        cardName: J.CARDS[state.cardKey].name,
        needles: holes,
        hooks: holes,
        warps: holes,
        groups: J.activeGroups(rowData),
        selected: selected,
        scroll: state.scroll
      };
    }

    function updateCardSlots() {
      const baseK = Math.round(state.scroll);
      refs.cardSlots.forEach(function (slot) {
        const k = baseK + slot.offset;
        const x = J.PROBE_X + (k - state.scroll) * J.CARD_COL_PITCH;
        const r = J.mod(k, J.ROWS);
        const inView = x >= J.CARD_VISIBLE_LEFT - 10 && x <= J.CARD_VISIBLE_RIGHT + 10;
        const holePattern = state.card[r];
        slot.holes.forEach(function (circle, c) {
          const isHole = holePattern[c] === 1;
          const radius = isHole ? 5.2 : 2.8;
          circle.set('radius', radius);
          circle.left = x - radius;
          circle.top = J.yOf(c) - radius;
          circle.visible = inView;
          circle.fill = isHole ? '#111827' : 'rgba(214,188,132,.24)';
          circle.stroke = isHole ? '#020617' : 'rgba(160,128,70,.30)';
          circle.strokeWidth = isHole ? 1.4 : 1;
        });
      });
      const nearestX = J.PROBE_X + (baseK - state.scroll) * J.CARD_COL_PITCH;
      refs.activeBand.set({ left: nearestX - 8 });
    }

    function updateMechanism() {
      const selected = state.selected;
      refs.channels.forEach(function (ch) {
        const l = J.clamp(state.lift[ch.c], 0, 1);
        const y = ch.y;
        const needleShift = -J.LIFT_NEEDLE_PX * l;
        const needleLeft = J.NEEDLE_X0 + needleShift;
        const needleRight = J.NEEDLE_X1 + needleShift;
        const hookY = y + 8 - J.LIFT_HOOK_PX * l;
        const hookBottomY = y + 28 - J.LIFT_HOOK_PX * l;
        const eyeY = y - J.LIFT_WARP_PX * l;
        const isSelected = selected === ch.c;
        const active = l > 0.45;

        ch.needle.set({
          left: needleLeft,
          fill: isSelected ? J.ACCENT : (active ? '#0284c7' : '#64748b'),
          stroke: isSelected ? '#92400e' : '#334155',
          strokeWidth: isSelected ? 3 : 1
        });

        ch.hookParts.forEach(function (part, i) {
          part.set({
            top: ch.hookBaseTops[i] - J.LIFT_HOOK_PX * l,
            fill: isSelected ? J.ACCENT : (active ? '#0284c7' : '#334155')
          });
        });

        setLineCoords(ch.crank, needleRight, y, J.HOOK_X, hookY);
        setLineCoords(ch.cord, J.HOOK_X + 3, hookBottomY, J.HEDDLE_X, eyeY);
        setLineCoords(ch.warpLeft, 620, y, J.HEDDLE_X, eyeY);
        setLineCoords(ch.warpRight, J.HEDDLE_X, eyeY, J.FELL_X, y);

        ch.eye.set({
          left: J.HEDDLE_X - 6,
          top: eyeY - 6,
          fill: isSelected ? J.ACCENT : '#ffffff',
          stroke: isSelected ? '#92400e' : ch.color,
          strokeWidth: isSelected ? 4 : 3
        });

        [ch.warpLeft, ch.warpRight].forEach(function (w) {
          w.set({
            stroke: isSelected ? J.ACCENT : ch.color,
            strokeWidth: isSelected ? 7 : 4
          });
        });
        ch.cord.set({
          stroke: isSelected ? J.ACCENT : '#9a3412',
          strokeWidth: isSelected ? 5 : 2.5
        });
      });

      if (selected >= 0) {
        const ch = refs.channels[selected];
        refs.selBand.set({ top: ch.y - 19 });
      }
    }

    function updateSelectionGuides(now) {
      if (state.selected < 0) return;
      const ch = refs.channels[state.selected];
      const c = ch.c;
      const l = J.clamp(state.lift[c], 0, 1);
      const y = ch.y;
      const needleShift = -J.LIFT_NEEDLE_PX * l;
      const needleLeft = J.NEEDLE_X0 + needleShift;
      const needleRight = J.NEEDLE_X1 + needleShift;
      const hookY = y + 8 - J.LIFT_HOOK_PX * l;
      const hookBottomY = y + 28 - J.LIFT_HOOK_PX * l;
      const eyeY = y - J.LIFT_WARP_PX * l;

      const points = [
        [J.PROBE_X, y, needleLeft, y],
        [needleRight, y, J.HOOK_X, hookY],
        [J.HOOK_X + 3, hookBottomY, J.HEDDLE_X, eyeY],
        [J.HEDDLE_X, eyeY, J.FELL_X, y]
      ];
      refs.guideLines.forEach(function (g, i) {
        setLineCoords(g, points[i][0], points[i][1], points[i][2], points[i][3]);
        g.set('strokeDashOffset', -((now || 0) / 26) % 18);
      });
      const dots = [
        [J.PROBE_X, y],
        [J.HOOK_X, hookY],
        [J.HEDDLE_X, eyeY]
      ];
      refs.guideDots.forEach(function (d, i) {
        d.set({ left: dots[i][0] - 7, top: dots[i][1] - 7 });
      });
    }

    function frame(dt, now) {
      dt = J.clamp(dt || 0.016, 0.001, 0.05);

      if (!state.dragging) {
        const scrollK = 1 - Math.pow(0.0015, dt);
        state.scroll += (state.scrollGoal - state.scroll) * scrollK;
        if (Math.abs(state.scrollGoal - state.scroll) < 0.0004) {
          state.scroll = state.scrollGoal;
        }
      }

      const rounded = Math.round(state.scroll);
      state.row = J.mod(rounded, J.ROWS);
      const frac = state.scroll - Math.floor(state.scroll);
      const rowA = J.mod(Math.floor(state.scroll), J.ROWS);
      const rowB = J.mod(Math.ceil(state.scroll), J.ROWS);
      const blend = frac * frac * (3 - 2 * frac);
      const liftK = 1 - Math.pow(0.00002, dt);

      for (let c = 0; c < J.CHANNELS; c += 1) {
        const target = state.card[rowA][c] * (1 - blend) + state.card[rowB][c] * blend;
        state.lift[c] += (target - state.lift[c]) * liftK;
        if (Math.abs(target - state.lift[c]) < 0.002) state.lift[c] = target;
      }

      refs.drumSpin.set('angle', state.scroll * 14);
      updateCardSlots();

      if (state.row !== refs.lastColumnRow) {
        updateShed(state.row);
        updateCurrentColumn(state.row);
        refs.rowTag.set('text', '第 ' + J.pad2(state.row + 1) + ' 行');
        refs.lastColumnRow = state.row;
      }

      updateMechanism();
      updateSelectionGuides(now);
      canvas.renderAll();
    }

    buildBackground();
    buildDrumAndCard();
    buildMechanism();
    buildWeave();
    buildGuides();

    return {
      canvas: canvas,
      state: state,
      refs: refs,
      setCard: setCard,
      selectChannel: selectChannel,
      clearSelection: clearSelection,
      frame: frame,
      toLogicalPoint: toLogicalPoint,
      getReadout: getReadout
    };

    function toLogicalPoint(e) {
      const evt = (e && (e.touches && e.touches[0]) || (e && e.changedTouches && e.changedTouches[0])) || e;
      const rect = canvas.upperCanvasEl.getBoundingClientRect();
      return {
        x: ((evt.clientX || 0) - rect.left) * J.W / rect.width,
        y: ((evt.clientY || 0) - rect.top) * J.H / rect.height
      };
    }
  };
})();
