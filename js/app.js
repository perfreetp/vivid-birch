/* 页面控件、拖动手势、读数与主循环 */
(function () {
  'use strict';

  const J = window.Jacquard;
  const scene = J.createScene(document.getElementById('stage'));
  const canvas = scene.canvas;
  const state = scene.state;
  window.__jacquard = { J: J, scene: scene, state: state };

  const $ = function (id) { return document.getElementById(id); };
  const els = {
    row: $('stat-row'),
    rows: $('stat-rows'),
    cardName: $('stat-card-name'),
    needles: $('stat-needles'),
    hooks: $('stat-hooks'),
    warps: $('stat-warps'),
    groups: $('stat-groups'),
    barNeedles: $('bar-needles'),
    barHooks: $('bar-hooks'),
    barWarps: $('bar-warps'),
    barGroups: $('bar-groups'),
    cardBadge: $('card-badge'),
    selection: $('selection-box'),
    autoplay: $('autoplay'),
    toast: $('toast')
  };
  els.rows.textContent = String(J.ROWS);

  const defaultSelectionHTML = '<div class="empty">尚未选中横针。<br>点击中间任意一根横针，画面会高亮它对应的竖钩、综丝眼和经纱；平时不显示辅助连线。</div>';
  els.selection.innerHTML = defaultSelectionHTML;

  let autoplayTimer = null;
  let lastReadoutKey = '';
  let toastTimer = null;
  const dragStart = { x: 0, y: 0, scroll: 0 };

  function toast(message) {
    els.toast.textContent = message;
    els.toast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { els.toast.classList.remove('show'); }, 1900);
  }

  function step(direction) {
    state.scrollGoal = Math.round(state.scrollGoal) + direction;
  }

  function setAutoplay(on) {
    if (autoplayTimer) {
      clearInterval(autoplayTimer);
      autoplayTimer = null;
    }
    els.autoplay.classList.toggle('active', on);
    els.autoplay.setAttribute('aria-pressed', String(on));
    els.autoplay.textContent = on ? '暂停演示' : '自动演示';
    if (on) {
      autoplayTimer = setInterval(function () { step(1); }, 1050);
      toast('自动演示中：每 1.05 秒送一格纹板');
    }
  }

  function loadCard(key) {
    if (!J.CARDS[key]) return;
    scene.setCard(key);
    document.querySelectorAll('[data-card]').forEach(function (btn) {
      btn.classList.toggle('active', btn.dataset.card === key);
    });
    toast(key === 'regular' ? '已切换到规整孔序纹板' : '已切换到打乱孔序纹板');
  }

  document.querySelectorAll('[data-card]').forEach(function (btn) {
    btn.addEventListener('click', function () { loadCard(btn.dataset.card); });
  });
  $('next-row').addEventListener('click', function () { step(1); });
  $('prev-row').addEventListener('click', function () { step(-1); });
  els.autoplay.addEventListener('click', function () {
    setAutoplay(els.autoplay.getAttribute('aria-pressed') !== 'true');
  });
  $('reset-all').addEventListener('click', function () {
    setAutoplay(false);
    scene.setCard(state.cardKey);
    document.querySelectorAll('[data-card]').forEach(function (btn) {
      btn.classList.toggle('active', btn.dataset.card === state.cardKey);
    });
    toast('已复位到当前纹板第 1 行，并清除横针选择');
  });

  window.addEventListener('keydown', function (e) {
    const tag = (e.target && e.target.tagName || '').toLowerCase();
    if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      step(1);
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      step(-1);
    } else if (e.key === 'Escape') {
      scene.clearSelection();
    }
  });

  // Fabric 鼠标/触摸事件统一转换到 1260×780 的逻辑坐标。
  canvas.on('mouse:down', function (opt) {
    const p = scene.toLogicalPoint(opt.e);
    const target = opt.target;

    if (target && typeof target.channelIndex === 'number') {
      scene.selectChannel(target.channelIndex);
      return;
    }

    if (p.x <= 322 && p.y >= 72 && p.y <= 760) {
      state.dragging = true;
      dragStart.x = p.x;
      dragStart.y = p.y;
      dragStart.scroll = state.scroll;
      canvas.upperCanvasEl.style.cursor = 'grabbing';
      try {
        if (opt.e && opt.e.pointerId != null && canvas.upperCanvasEl.setPointerCapture) {
          canvas.upperCanvasEl.setPointerCapture(opt.e.pointerId);
        }
      } catch (err) { /* 某些触摸事件没有可捕获指针，忽略 */ }
    } else {
      scene.clearSelection();
    }
  });

  canvas.on('mouse:move', function (opt) {
    const p = scene.toLogicalPoint(opt.e);
    if (state.dragging) {
      const dx = dragStart.x - p.x; // 向左拖为前进
      const dy = dragStart.y - p.y; // 向上拖也映射为前进
      const delta = Math.abs(dx) >= Math.abs(dy)
        ? dx / J.CARD_COL_PITCH
        : dy / J.CARD_COL_PITCH;
      const raw = dragStart.scroll + delta;
      state.scroll = raw;
      state.scrollGoal = raw;
      return;
    }
    if (!(opt.target && typeof opt.target.channelIndex === 'number') && p.x <= 322 && p.y >= 72 && p.y <= 760) {
      canvas.upperCanvasEl.style.cursor = 'grab';
    }
  });

  function endCardDrag() {
    if (!state.dragging) return;
    state.dragging = false;
    state.scrollGoal = Math.round(state.scroll);
    canvas.upperCanvasEl.style.cursor = '';
  }
  canvas.on('mouse:up', endCardDrag);
  canvas.on('mouse:up:before', endCardDrag);
  window.addEventListener('pointerup', endCardDrag);
  window.addEventListener('pointercancel', endCardDrag);
  window.addEventListener('blur', endCardDrag);

  function updateSelectionPanel(r) {
    if (!r.selected) {
      if (els.selection.innerHTML !== defaultSelectionHTML) {
        els.selection.innerHTML = defaultSelectionHTML;
      }
      return;
    }
    const s = r.selected;
    const status = s.hole
      ? '当前孔位为<strong>有孔</strong>：横针被顶入并保持对位，对应竖钩随提刀升起，这根经纱上浮形成开口。'
      : '当前孔位为<strong>无孔</strong>：横针不顶入，对应竖钩落下，这根经纱保持下压。';
    els.selection.innerHTML =
      '<div class="chain">' +
        '<div class="chain-row">' +
          '<span class="node">纹板行 ' + r.row + ' · 通道 ' + s.c + '</span>' +
          '<span class="arrow">→</span>' +
          '<span class="node hot">横针 #' + s.c + '</span>' +
          '<span class="arrow">→</span>' +
          '<span class="node hot">竖钩 #' + s.c + '</span>' +
          '<span class="arrow">→</span>' +
          '<span class="node hot">经纱 ' + s.c + '（组' + s.group + '）</span>' +
        '</div>' +
        '<div class="sel-detail">' + status + '<br>琥珀虚线只在点选时出现；点击空白处或按 Esc 清除。</div>' +
      '</div>';
  }

  function updateReadout() {
    const r = scene.getReadout();
    const key = [
      r.row, r.needles, r.groups, r.cardKey,
      r.selected ? r.selected.c : '-',
      r.selected ? (r.selected.hole ? 1 : 0) : '-'
    ].join('|');
    if (key === lastReadoutKey) return;
    lastReadoutKey = key;

    els.row.textContent = J.pad2(r.row);
    els.cardName.textContent = r.cardName;
    els.cardBadge.textContent = '当前：' + r.cardName;
    els.needles.textContent = String(r.needles);
    els.hooks.textContent = String(r.hooks);
    els.warps.textContent = String(r.warps);
    els.groups.textContent = String(r.groups);
    els.barNeedles.style.width = (r.needles / J.CHANNELS * 100) + '%';
    els.barHooks.style.width = (r.hooks / J.CHANNELS * 100) + '%';
    els.barWarps.style.width = (r.warps / J.CHANNELS * 100) + '%';
    els.barGroups.style.width = (r.groups / J.GROUPS * 100) + '%';

    document.querySelectorAll('[data-card]').forEach(function (btn) {
      btn.classList.toggle('active', btn.dataset.card === r.cardKey);
    });
    updateSelectionPanel(r);
  }

  let lastTime = performance.now();
  function animate(now) {
    const dt = Math.min(0.05, (now - lastTime) / 1000 || 0.016);
    lastTime = now;
    scene.frame(dt, now);
    updateReadout();
    requestAnimationFrame(animate);
  }
  requestAnimationFrame(animate);

  // 首次进入给一个轻提示。
  setTimeout(function () { toast('可直接拖动左侧纹板，或点击“下一格”'); }, 500);
})();
