/**
 * 萬用教室分組座位生成器：主控互動、拖曳編輯、響應式抽屜與觸控操作邏輯
 */
(function (global, doc) {
  'use strict';

  var STORAGE_KEY = 'classroom_seating_profiles_v1';
  var SVG_NS = 'http://www.w3.org/2000/svg';

  var MODE_COPY = {
    orig: {
      label: '目前畫面：原始座位（認組別）',
      title: '步驟一：看顏色認自己的組別',
      desc: '每位同學對照座位座標（排-列）與顏色，確認自己是第幾組。點右側組別可單獨高亮該組座位！'
    },
    grouped: {
      label: '目前畫面：分組圍坐（移動中／已就位）',
      title: '步驟二：依導引線與朝向就近靠攏',
      desc: '系統已自動計算最短移動路徑，注意粗線端代表面向方向。開啟「微調桌位」可手動拖曳或旋轉個別桌椅。'
    },
    restore: {
      label: '目前畫面：回復原位（下課復原）',
      title: '下課復原：30 秒內退回原始座位',
      desc: '請轉身的同學轉回面向黑板，側邊同學微調退回原排原列，走道淨空、桌面歸位！'
    }
  };

  var state = {
    mode: 'edit', // 'edit' | 'orig' | 'grouped' | 'restore'
    seats: [],
    groups: [],
    groupMap: {},
    islandCenters: {},
    metrics: { deskW: 8.0, deskH: 10.0 },
    groupCount: 5,
    seed: 1,
    snapGrid: true,
    showGuides: true,
    fineTuneGrouped: false,
    drawerOpen: false,
    selectedSeatId: null,
    focusedGroup: 0,
    sidesFlipped: false,
    loopEnabled: false,
    loopTimerId: null,
    timerPreset: 60,
    timerRemaining: 60,
    timerRunning: false,
    timerIntervalId: null,
    profiles: [],
    activeProfileId: ''
  };

  var els = {};
  var seatNodes = {};
  var islandBadges = {};
  var dragCtx = null;
  var stageSyncRafId = null;
  var stageResizeObserver = null;

  function showError(msg) {
    try {
      console.error('[UniversalSeating]', msg);
      if (els.errorBanner) {
        els.errorBanner.textContent = msg;
        els.errorBanner.classList.remove('hidden');
        setTimeout(function () {
          if (els.errorBanner) {
            els.errorBanner.classList.add('hidden');
          }
        }, 4500);
      }
    } catch (e) {
      console.error(e);
    }
  }

  function clamp(val, min, max) {
    return Math.max(min, Math.min(max, val));
  }

  function snapCoord(val) {
    if (!state.snapGrid) {
      return Math.round(val * 10) / 10;
    }
    return Math.round(val / 2) * 2;
  }

  function formatClock(sec) {
    var s = Math.max(0, Math.floor(sec));
    var m = Math.floor(s / 60);
    var r = s % 60;
    return (m < 10 ? '0' + m : String(m)) + ':' + (r < 10 ? '0' + r : String(r));
  }

  function isCompactViewport() {
    return global.innerWidth < 1180;
  }

  /**
   * 依外層舞台可用空間計算教室地板尺寸（夾限長寬比 0.82 ~ 1.72），
   * 並依課桌實際像素大小動態寫入字體、圓角與內距 CSS 變數。
   */
  function syncStageScale() {
    if (!els.classroomStageWrap || !els.classroomFloor) {
      return;
    }
    var wrap = els.classroomStageWrap;
    var cs = global.getComputedStyle ? global.getComputedStyle(wrap) : null;
    var padX = cs ? (parseFloat(cs.paddingLeft) || 0) + (parseFloat(cs.paddingRight) || 0) : 0;
    var padY = cs ? (parseFloat(cs.paddingTop) || 0) + (parseFloat(cs.paddingBottom) || 0) : 0;
    var availW = wrap.clientWidth - padX;
    var availH = wrap.clientHeight - padY;

    if (availW <= 0 || availH <= 0) {
      return;
    }

    var MIN_RATIO = 0.82;
    var MAX_RATIO = 1.72;
    var rawRatio = availW / availH;
    var stageW = availW;
    var stageH = availH;

    if (rawRatio > MAX_RATIO) {
      stageH = availH;
      stageW = availH * MAX_RATIO;
    } else if (rawRatio < MIN_RATIO) {
      stageW = availW;
      stageH = availW / MIN_RATIO;
    }

    stageW = Math.max(120, Math.floor(stageW));
    stageH = Math.max(120, Math.floor(stageH));

    els.classroomFloor.style.width = stageW + 'px';
    els.classroomFloor.style.height = stageH + 'px';

    var deskPxW = stageW * ((state.metrics.deskW || 8.0) / 100);
    var deskPxH = stageH * ((state.metrics.deskH || 10.0) / 100);
    var minDim = Math.min(deskPxW, deskPxH);

    var floorStyle = els.classroomFloor.style;
    floorStyle.setProperty('--desk-tag-size', clamp(minDim * 0.185, 8, 14).toFixed(1) + 'px');
    floorStyle.setProperty('--desk-coord-size', clamp(minDim * 0.255, 9.5, 19).toFixed(1) + 'px');
    floorStyle.setProperty('--desk-radius', clamp(minDim * 0.18, 6, 14).toFixed(1) + 'px');
    floorStyle.setProperty('--desk-pad-v', clamp(minDim * 0.11, 3, 9).toFixed(1) + 'px');
    floorStyle.setProperty('--desk-pad-h', clamp(minDim * 0.07, 2, 6).toFixed(1) + 'px');
    floorStyle.setProperty('--desk-bar-h', clamp(minDim * 0.075, 2.5, 5.5).toFixed(1) + 'px');
    floorStyle.setProperty('--badge-font-size', clamp(stageW * 0.0155, 10, 16).toFixed(1) + 'px');

    els.classroomFloor.classList.toggle('compact-desks', minDim < 36);
  }

  function scheduleStageSync() {
    if (stageSyncRafId !== null) {
      return;
    }
    var raf = global.requestAnimationFrame || function (cb) { return setTimeout(cb, 16); };
    stageSyncRafId = raf(function () {
      stageSyncRafId = null;
      syncStageScale();
    });
  }

  function openDrawer() {
    state.drawerOpen = true;
    if (els.sideDrawer) {
      els.sideDrawer.classList.add('drawer-open');
    }
    if (els.drawerBackdrop) {
      els.drawerBackdrop.classList.add('open');
    }
    if (els.navTools) {
      els.navTools.classList.add('active');
    }
  }

  function closeDrawer() {
    state.drawerOpen = false;
    if (els.sideDrawer) {
      els.sideDrawer.classList.remove('drawer-open');
    }
    if (els.drawerBackdrop) {
      els.drawerBackdrop.classList.remove('open');
    }
    if (els.navTools) {
      els.navTools.classList.remove('active');
    }
  }

  function findSeatById(id) {
    for (var i = 0; i < state.seats.length; i += 1) {
      if (state.seats[i].id === id) {
        return state.seats[i];
      }
    }
    return null;
  }

  function rebuildGroupMap() {
    state.groupMap = {};
    for (var i = 0; i < state.groups.length; i += 1) {
      state.groupMap[state.groups[i].id] = state.groups[i];
    }
  }

  function applyMetricsCss() {
    var m = global.GroupingEngine.computeDeskMetrics(state.seats.length);
    state.metrics = m;
    doc.documentElement.style.setProperty('--desk-w', m.deskW + '%');
    doc.documentElement.style.setProperty('--desk-h', m.deskH + '%');
    syncStageScale();
  }

  function runGroupingEngine(keepMode) {
    if (state.seats.length < 2) {
      showError('至少需要 2 個座位才能自動分組。');
      return false;
    }
    var maxK = Math.min(12, state.seats.length);
    state.groupCount = clamp(state.groupCount, 2, Math.max(2, maxK));

    var res = global.GroupingEngine.autoGroupSeats(state.seats, state.groupCount, {
      seed: state.seed
    });
    state.seats = res.seats;
    state.groups = res.groups;
    state.islandCenters = res.islandCenters;
    state.metrics = res.metrics;
    rebuildGroupMap();
    state.focusedGroup = 0;

    rebuildFloorNodes();
    updateAllUI();

    if (!keepMode) {
      setMode('grouped', false);
      if (isCompactViewport()) {
        closeDrawer();
      }
    }
    return true;
  }

  /**
   * 當微調了分組後的座位位置、旋轉或所屬組別時，同步更新各組人數、島嶼標籤位置與口訣
   */
  function refreshGroupsMetadataFromSeats() {
    var engine = global.GroupingEngine;
    var k = state.groups.length;
    for (var i = 0; i < k; i += 1) {
      var g = state.groups[i];
      var members = state.seats.filter(function (s) { return s.group === g.id; });
      g.count = members.length;

      if (members.length > 0) {
        var sx = 0, sy = 0, minY = Infinity;
        for (var j = 0; j < members.length; j += 1) {
          sx += members[j].grouped.x;
          sy += members[j].grouped.y;
          if (members[j].grouped.y < minY) {
            minY = members[j].grouped.y;
          }
        }
        var avgX = sx / members.length;
        var avgY = sy / members.length;
        var badgeY = clamp(minY - state.metrics.deskH * 0.9, 5, 92);
        state.islandCenters[g.id] = {
          x: Math.round(avgX * 10) / 10,
          y: Math.round(avgY * 10) / 10,
          badgeY: Math.round(badgeY * 10) / 10
        };
        g.zone = engine.describeZone(avgX, avgY);
        var rules = engine.buildGroupRules(members, g.zone);
        g.rule = rules.rule;
        g.restoreRule = rules.restoreRule;
      } else {
        g.zone = '暫無成員';
        g.rule = '目前此組無成員，可開啟微調將其他桌椅調整至此組。';
        g.restoreRule = '無成員需復原。';
      }

      var badge = islandBadges[g.id];
      if (badge && state.islandCenters[g.id]) {
        badge.style.left = state.islandCenters[g.id].x + '%';
        badge.style.top = state.islandCenters[g.id].badgeY + '%';
        badge.textContent = g.name + '（' + g.zone + '）';
      }
    }
  }

  /**
   * 重建平面圖上的座位節點與島嶼標籤
   */
  function rebuildFloorNodes() {
    var id;
    for (id in seatNodes) {
      if (Object.prototype.hasOwnProperty.call(seatNodes, id) && seatNodes[id].parentNode) {
        seatNodes[id].parentNode.removeChild(seatNodes[id]);
      }
    }
    for (id in islandBadges) {
      if (Object.prototype.hasOwnProperty.call(islandBadges, id) && islandBadges[id].parentNode) {
        islandBadges[id].parentNode.removeChild(islandBadges[id]);
      }
    }
    seatNodes = {};
    islandBadges = {};

    applyMetricsCss();

    var i;
    for (i = 0; i < state.groups.length; i += 1) {
      var g = state.groups[i];
      var center = state.islandCenters[g.id] || { x: 50, y: 50, badgeY: 12 };
      var badge = doc.createElement('div');
      badge.className = 'island-badge';
      badge.style.backgroundColor = g.color;
      badge.style.left = center.x + '%';
      badge.style.top = center.badgeY + '%';
      badge.textContent = g.name + '（' + g.zone + '）';
      els.classroomFloor.appendChild(badge);
      islandBadges[g.id] = badge;
    }

    for (i = 0; i < state.seats.length; i += 1) {
      var seat = state.seats[i];
      var node = doc.createElement('div');
      node.className = 'seat-node';
      node.setAttribute('data-seat-id', seat.id);

      var body = doc.createElement('div');
      body.className = 'desk-body';

      var tag = doc.createElement('span');
      tag.className = 'seat-group-tag';

      var coord = doc.createElement('span');
      coord.className = 'seat-coord';
      coord.textContent = seat.label;

      body.appendChild(tag);
      body.appendChild(coord);
      node.appendChild(body);

      attachSeatPointerEvents(node, seat.id);
      els.classroomFloor.appendChild(node);
      seatNodes[seat.id] = node;
    }
  }

  function isDraggableNow() {
    return state.mode === 'edit' || (state.mode === 'grouped' && state.fineTuneGrouped);
  }

  function attachSeatPointerEvents(node, seatId) {
    node.addEventListener('pointerdown', function (ev) {
      if (ev.button !== 0 && ev.pointerType === 'mouse') {
        return;
      }
      var seat = findSeatById(seatId);
      if (!seat) {
        return;
      }

      if (!isDraggableNow()) {
        setFocusedGroup(state.focusedGroup === seat.group ? 0 : seat.group);
        return;
      }

      ev.stopPropagation();
      selectSeat(seatId);

      var rect = els.classroomFloor.getBoundingClientRect();
      var targetObj = state.mode === 'edit' ? seat.orig : seat.grouped;

      dragCtx = {
        seatId: seatId,
        node: node,
        startClientX: ev.clientX,
        startClientY: ev.clientY,
        startPctX: targetObj.x,
        startPctY: targetObj.y,
        floorRect: rect,
        moved: false
      };

      if (node.setPointerCapture) {
        try {
          node.setPointerCapture(ev.pointerId);
        } catch (e) {
          void e;
        }
      }
    });

    node.addEventListener('pointermove', function (ev) {
      if (!dragCtx || dragCtx.seatId !== seatId) {
        return;
      }
      var dxPx = ev.clientX - dragCtx.startClientX;
      var dyPx = ev.clientY - dragCtx.startClientY;
      if (!dragCtx.moved && Math.hypot(dxPx, dyPx) < 4) {
        return;
      }
      if (!dragCtx.moved) {
        dragCtx.moved = true;
        dragCtx.node.classList.add('dragging');
        if (els.floatingSeatBar) {
          els.floatingSeatBar.classList.add('hidden');
        }
      }

      var rect = dragCtx.floorRect;
      var newX = dragCtx.startPctX + (dxPx / rect.width) * 100;
      var newY = dragCtx.startPctY + (dyPx / rect.height) * 100;
      newX = clamp(snapCoord(newX), 6, 94);
      newY = clamp(snapCoord(newY), 7, 93);

      var seat = findSeatById(seatId);
      if (!seat) {
        return;
      }
      if (state.mode === 'edit') {
        seat.orig.x = newX;
        seat.orig.y = newY;
      } else {
        seat.grouped.x = newX;
        seat.grouped.y = newY;
      }

      dragCtx.node.style.left = newX + '%';
      dragCtx.node.style.top = newY + '%';
      renderMotionGuides();
    });

    function endDrag() {
      if (!dragCtx || dragCtx.seatId !== seatId) {
        return;
      }
      var wasMoved = dragCtx.moved;
      dragCtx.node.classList.remove('dragging');
      dragCtx = null;

      if (wasMoved && state.mode === 'grouped' && state.fineTuneGrouped) {
        refreshGroupsMetadataFromSeats();
        renderFilterAndGroupList();
        renderMotionGuides();
      }
      updateSelectionControls();
    }

    node.addEventListener('pointerup', endDrag);
    node.addEventListener('pointercancel', endDrag);
  }

  function selectSeat(seatId) {
    state.selectedSeatId = seatId;
    for (var id in seatNodes) {
      if (Object.prototype.hasOwnProperty.call(seatNodes, id)) {
        seatNodes[id].classList.toggle('selected', id === seatId);
      }
    }
    updateSelectionControls();
  }

  function updateSelectionControls() {
    var seat = state.selectedSeatId ? findSeatById(state.selectedSeatId) : null;
    var isEdit = state.mode === 'edit';
    var isFineTune = state.mode === 'grouped' && state.fineTuneGrouped;

    if (els.btnDeleteSeat) {
      els.btnDeleteSeat.disabled = !seat || state.seats.length <= 2;
    }
    if (els.selectedSeatHint) {
      els.selectedSeatHint.textContent = seat
        ? '已選取座位 ' + seat.label + '（位置 ' + seat.orig.x.toFixed(0) + '%, ' + seat.orig.y.toFixed(0) + '%），可拖曳或使用浮動列／Delete 刪除。'
        : '點選左側任一座位可選取或拖曳移動位置。';
    }

    if (els.selectedFineTuneBox) {
      var showBox = isFineTune && !!seat;
      els.selectedFineTuneBox.classList.toggle('hidden', !showBox);
      if (showBox && seat) {
        els.selectedFineTuneLabel.textContent = '選取：' + seat.label + '（' + seat.grouped.rot + '°）';
        els.selectSeatGroup.value = String(seat.group);
      }
    }

    // 浮動觸控操作列（無鍵盤裝置也可完整操作）
    if (els.floatingSeatBar) {
      var showFloat = !!seat && (isEdit || isFineTune) && !dragCtx;
      els.floatingSeatBar.classList.toggle('hidden', !showFloat);
      if (showFloat && seat) {
        els.floatingSeatLabel.textContent = isEdit
          ? ('座位 ' + seat.label)
          : (seat.label + '｜' + (seat.grouped.rot || 0) + '°');
        els.btnFloatAdd.classList.toggle('hidden', !isEdit);
        els.btnFloatDelete.classList.toggle('hidden', !isEdit);
        els.btnFloatDelete.disabled = state.seats.length <= 2;
        els.btnFloatRotate.classList.toggle('hidden', !isFineTune);
        els.selectFloatGroup.classList.toggle('hidden', !isFineTune);
        if (isFineTune) {
          els.selectFloatGroup.value = String(seat.group);
        }
      }
    }
  }

  /**
   * 繪製 SVG 移動導引線（僅於分組與復原模式顯示）
   */
  function renderMotionGuides() {
    if (!els.motionGuides) {
      return;
    }
    while (els.motionGuides.firstChild) {
      els.motionGuides.removeChild(els.motionGuides.firstChild);
    }

    if (!state.showGuides || (state.mode !== 'grouped' && state.mode !== 'restore')) {
      return;
    }

    var toGrouped = state.mode === 'grouped';
    for (var i = 0; i < state.seats.length; i += 1) {
      var s = state.seats[i];
      var sx = toGrouped ? s.orig.x : s.grouped.x;
      var sy = toGrouped ? s.orig.y : s.grouped.y;
      var tx = toGrouped ? s.grouped.x : s.orig.x;
      var ty = toGrouped ? s.grouped.y : s.orig.y;
      var dist = Math.hypot(tx - sx, ty - sy);

      if (dist < 2.5) {
        continue;
      }

      var grp = state.groupMap[s.group];
      var color = grp ? grp.color : '#64748B';
      var isDimmed = state.focusedGroup !== 0 && state.focusedGroup !== s.group;
      var opacity = isDimmed ? '0.16' : '0.68';

      var dx = tx - sx;
      var dy = ty - sy;
      var midX = (sx + tx) / 2;
      var midY = (sy + ty) / 2;
      var bend = Math.min(4.2, dist * 0.16);
      var nx = (-dy / dist) * bend;
      var ny = (dx / dist) * bend;
      var ctrlX = (midX + nx).toFixed(2);
      var ctrlY = (midY + ny).toFixed(2);

      var path = doc.createElementNS(SVG_NS, 'path');
      path.setAttribute('d', 'M ' + sx + ' ' + sy + ' Q ' + ctrlX + ' ' + ctrlY + ' ' + tx + ' ' + ty);
      path.setAttribute('fill', 'none');
      path.setAttribute('stroke', color);
      path.setAttribute('stroke-width', '0.45');
      path.setAttribute('stroke-dasharray', '1.15 0.85');
      path.setAttribute('stroke-opacity', opacity);
      path.setAttribute('stroke-linecap', 'round');

      var dot = doc.createElementNS(SVG_NS, 'circle');
      dot.setAttribute('cx', String(tx));
      dot.setAttribute('cy', String(ty));
      dot.setAttribute('r', '0.72');
      dot.setAttribute('fill', color);
      dot.setAttribute('fill-opacity', isDimmed ? '0.2' : '0.9');

      els.motionGuides.appendChild(path);
      els.motionGuides.appendChild(dot);
    }
  }

  function updateSeatPositionsAndStyles() {
    var useGrouped = state.mode === 'grouped';
    var isEdit = state.mode === 'edit';
    var draggable = isDraggableNow();

    for (var i = 0; i < state.seats.length; i += 1) {
      var seat = state.seats[i];
      var node = seatNodes[seat.id];
      if (!node) {
        continue;
      }

      var grp = state.groupMap[seat.group];
      var seatColor = isEdit ? '#192C4B' : (grp ? grp.color : '#192C4B');
      var seatBg = isEdit ? '#FFFFFF' : (grp ? grp.softBg : '#FFFFFF');

      node.style.setProperty('--seat-color', seatColor);
      node.style.setProperty('--seat-bg', seatBg);

      var tagEl = node.querySelector('.seat-group-tag');
      var coordEl = node.querySelector('.seat-coord');
      if (tagEl) {
        tagEl.textContent = isEdit ? '座位' : ('第' + seat.group + '組');
      }
      if (coordEl) {
        coordEl.textContent = seat.label;
      }

      var target = useGrouped ? seat.grouped : seat.orig;
      node.style.left = target.x + '%';
      node.style.top = target.y + '%';
      node.style.transform = 'translate(-50%, -50%) rotate(' + (target.rot || 0) + 'deg)';

      node.classList.toggle('draggable', draggable);
      node.classList.toggle('selected', (isEdit || state.fineTuneGrouped) && state.selectedSeatId === seat.id);

      if (!isEdit && state.focusedGroup !== 0 && seat.group !== state.focusedGroup) {
        node.classList.add('dimmed');
        node.classList.remove('focused');
      } else {
        node.classList.remove('dimmed');
        node.classList.toggle('focused', !isEdit && state.focusedGroup === seat.group);
      }
    }

    for (var gId in islandBadges) {
      if (Object.prototype.hasOwnProperty.call(islandBadges, gId)) {
        var b = islandBadges[gId];
        var numId = parseInt(gId, 10);
        var grpObj = state.groupMap[numId];
        var show = useGrouped && grpObj && grpObj.count > 0 && (state.focusedGroup === 0 || state.focusedGroup === numId);
        b.classList.toggle('visible', show);
      }
    }

    renderMotionGuides();
  }

  function populateGroupSelect(selectEl) {
    if (!selectEl) {
      return;
    }
    selectEl.innerHTML = '';
    for (var i = 0; i < state.groups.length; i += 1) {
      var g = state.groups[i];
      var opt = doc.createElement('option');
      opt.value = String(g.id);
      opt.textContent = g.name;
      selectEl.appendChild(opt);
    }
  }

  function renderFilterAndGroupList() {
    if (!els.filterPills || !els.groupList) {
      return;
    }

    els.filterPills.innerHTML = '';
    els.groupList.innerHTML = '';

    var allBtn = doc.createElement('button');
    allBtn.type = 'button';
    allBtn.className = 'filter-pill' + (state.focusedGroup === 0 ? ' active' : '');
    allBtn.textContent = '全部';
    allBtn.addEventListener('click', function () { setFocusedGroup(0); });
    els.filterPills.appendChild(allBtn);

    populateGroupSelect(els.selectSeatGroup);
    populateGroupSelect(els.selectFloatGroup);

    for (var i = 0; i < state.groups.length; i += 1) {
      var g = state.groups[i];
      (function (groupObj) {
        var pill = doc.createElement('button');
        pill.type = 'button';
        pill.className = 'filter-pill' + (state.focusedGroup === groupObj.id ? ' active' : '');
        pill.textContent = '組' + groupObj.id;
        pill.addEventListener('click', function () { setFocusedGroup(groupObj.id); });
        els.filterPills.appendChild(pill);

        var row = doc.createElement('div');
        row.className = 'group-row' + (state.focusedGroup !== 0 && state.focusedGroup !== groupObj.id ? ' dimmed' : '');
        row.style.setProperty('--g-color', groupObj.color);
        row.style.setProperty('--g-bg', groupObj.softBg);

        var top = doc.createElement('div');
        top.className = 'group-row-top';
        var titleSpan = doc.createElement('span');
        titleSpan.style.color = groupObj.color;
        titleSpan.textContent = groupObj.name + '｜' + groupObj.zone;
        var countSpan = doc.createElement('span');
        countSpan.textContent = (groupObj.count || 0) + ' 人';
        top.appendChild(titleSpan);
        top.appendChild(countSpan);

        var ruleDiv = doc.createElement('div');
        ruleDiv.className = 'group-row-rule';
        ruleDiv.textContent = state.mode === 'restore' ? groupObj.restoreRule : groupObj.rule;

        row.appendChild(top);
        row.appendChild(ruleDiv);
        row.addEventListener('click', function () {
          setFocusedGroup(state.focusedGroup === groupObj.id ? 0 : groupObj.id);
        });
        els.groupList.appendChild(row);
      })(g);
    }

    if (els.groupsTitle) {
      els.groupsTitle.textContent = state.mode === 'restore'
        ? '各組回復原位口訣（點擊高亮）'
        : '各組就近搬桌口訣（點擊高亮）';
    }
  }

  function updateGroupSliderLimitsAndPreview() {
    var seatTotal = state.seats.length;
    var maxK = Math.max(2, Math.min(12, seatTotal));
    state.groupCount = clamp(state.groupCount, 2, maxK);

    els.rangeGroupCount.max = String(maxK);
    els.inputGroupCount.max = String(maxK);
    els.rangeGroupCount.value = String(state.groupCount);
    els.inputGroupCount.value = String(state.groupCount);

    els.seatCountBadge.textContent = '目前 ' + seatTotal + ' 席';
    els.courseTag.textContent = seatTotal + ' 席｜' + state.groupCount + ' 組';

    if (seatTotal < 2) {
      els.groupDistPreview.textContent = '請至少放置 2 席';
      return;
    }

    var base = Math.floor(seatTotal / state.groupCount);
    var rem = seatTotal % state.groupCount;
    if (rem === 0) {
      els.groupDistPreview.textContent = '每組 ' + base + ' 人';
    } else {
      els.groupDistPreview.textContent = rem + ' 組 ' + (base + 1) + ' 人、' + (state.groupCount - rem) + ' 組 ' + base + ' 人';
    }
  }

  function updateModeButtonsAndPanels() {
    var isEdit = state.mode === 'edit';
    els.btnModeEdit.classList.toggle('active', isEdit);
    els.btnModeOrig.classList.toggle('active', state.mode === 'orig');
    els.btnModeGrouped.classList.toggle('active', state.mode === 'grouped');
    els.btnModeRestore.classList.toggle('active', state.mode === 'restore');

    if (els.navEdit) {
      els.navEdit.classList.toggle('active', isEdit);
      els.navOrig.classList.toggle('active', state.mode === 'orig');
      els.navGrouped.classList.toggle('active', state.mode === 'grouped');
      els.navRestore.classList.toggle('active', state.mode === 'restore');
    }

    if (els.drawerTitle) {
      els.drawerTitle.textContent = isEdit ? '教室座位設定與自動分組' : '分組引導口訣與倒數計時';
    }

    els.editPanel.classList.toggle('hidden', !isEdit);
    els.guidePanel.classList.toggle('hidden', isEdit);
    els.editFloorHint.classList.toggle('hidden', !isEdit);
    els.classroomFloor.classList.toggle('show-grid', isEdit || (state.mode === 'grouped' && state.fineTuneGrouped));

    if (!isEdit) {
      var copy = MODE_COPY[state.mode];
      els.statusLabel.textContent = copy.label;
      els.statusTitle.textContent = copy.title;
      els.statusDesc.textContent = copy.desc;

      els.groupedToolsRow.classList.toggle('hidden', state.mode !== 'grouped');
      els.btnFineTune.classList.toggle('active', state.fineTuneGrouped);
      els.btnFineTune.textContent = state.fineTuneGrouped ? '微調桌位：開' : '微調桌位：關';
    }
  }

  function updateAllUI() {
    updateGroupSliderLimitsAndPreview();
    updateModeButtonsAndPanels();
    renderFilterAndGroupList();
    updateSeatPositionsAndStyles();
    updateSelectionControls();
  }

  function setMode(mode, keepLoop) {
    try {
      if (!keepLoop && state.loopEnabled) {
        stopLoopDemo();
      }
      state.mode = mode;
      if (mode !== 'grouped') {
        state.fineTuneGrouped = false;
      }
      if (mode === 'restore' && !keepLoop) {
        resetCountdown(30);
      }
      updateAllUI();
    } catch (err) {
      showError('切換模式失敗：' + err.message);
    }
  }

  function setFocusedGroup(groupId) {
    state.focusedGroup = groupId;
    renderFilterAndGroupList();
    updateSeatPositionsAndStyles();
  }

  function setLoopButtonLabel(text) {
    var span = els.btnLoopDemo ? els.btnLoopDemo.querySelector('span') : null;
    if (span) {
      span.textContent = text;
    } else if (els.btnLoopDemo) {
      els.btnLoopDemo.textContent = text;
    }
  }

  function stopLoopDemo() {
    state.loopEnabled = false;
    if (state.loopTimerId !== null) {
      clearInterval(state.loopTimerId);
      state.loopTimerId = null;
    }
    setLoopButtonLabel('循環演示：關');
    els.btnLoopDemo.classList.remove('loop-on');
  }

  function toggleLoopDemo() {
    if (state.loopEnabled) {
      stopLoopDemo();
      return;
    }
    state.loopEnabled = true;
    setLoopButtonLabel('循環演示：開');
    els.btnLoopDemo.classList.add('loop-on');

    setMode('grouped', true);
    state.loopTimerId = setInterval(function () {
      var nextMode = state.mode === 'grouped' ? 'orig' : 'grouped';
      setMode(nextMode, true);
    }, 3200);
  }

  function updateTimerUI() {
    var clockStr = formatClock(state.timerRemaining);
    els.timerClock.textContent = clockStr;
    if (els.mobileTimerBadge) {
      els.mobileTimerBadge.textContent = clockStr;
    }
    els.timerCard.classList.remove('warn', 'urgent');
    if (state.timerRemaining <= 5 && state.timerRemaining > 0) {
      els.timerCard.classList.add('urgent');
    } else if (state.timerRemaining <= 15 && state.timerRemaining > 0) {
      els.timerCard.classList.add('warn');
    }
    els.btnTimerToggle.textContent = state.timerRunning ? '暫停' : '開始';
  }

  function stopCountdown() {
    state.timerRunning = false;
    if (state.timerIntervalId !== null) {
      clearInterval(state.timerIntervalId);
      state.timerIntervalId = null;
    }
    updateTimerUI();
  }

  function startCountdown() {
    if (state.timerRemaining <= 0) {
      state.timerRemaining = state.timerPreset;
    }
    if (state.timerIntervalId !== null) {
      clearInterval(state.timerIntervalId);
    }
    state.timerRunning = true;
    updateTimerUI();

    state.timerIntervalId = setInterval(function () {
      state.timerRemaining -= 1;
      if (state.timerRemaining <= 0) {
        state.timerRemaining = 0;
        stopCountdown();
        els.timerCaption.textContent = '時間到！請各組舉手確認完成';
        return;
      }
      updateTimerUI();
    }, 1000);
  }

  function resetCountdown(presetSec) {
    stopCountdown();
    if (typeof presetSec === 'number') {
      state.timerPreset = presetSec;
    }
    state.timerRemaining = state.timerPreset;
    els.timerCaption.textContent = '排桌／復原限時倒數';
    updateTimerUI();
  }

  function addSeatAt(pctX, pctY) {
    var x = clamp(snapCoord(pctX), 8, 92);
    var y = clamp(snapCoord(pctY), 9, 91);
    var newId = 'S_CUSTOM_' + Date.now() + '_' + Math.floor(Math.random() * 1000);
    var newSeat = {
      id: newId,
      label: '新-' + (state.seats.length + 1),
      group: 1,
      orig: { x: x, y: y, rot: 0 },
      grouped: { x: x, y: y, rot: 0 }
    };
    state.seats.push(newSeat);
    state.selectedSeatId = newId;
    runGroupingEngine(true);
  }

  function deleteSelectedSeat() {
    if (!state.selectedSeatId || state.seats.length <= 2) {
      showError('至少需保留 2 個座位。');
      return;
    }
    state.seats = state.seats.filter(function (s) { return s.id !== state.selectedSeatId; });
    state.selectedSeatId = null;
    runGroupingEngine(true);
  }

  function rotateSelectedSeat() {
    var seat = state.selectedSeatId ? findSeatById(state.selectedSeatId) : null;
    if (!seat) {
      return;
    }
    seat.grouped.rot = ((seat.grouped.rot || 0) + 90) % 360;
    if (seat.grouped.rot > 180) {
      seat.grouped.rot -= 360;
    }
    refreshGroupsMetadataFromSeats();
    updateAllUI();
  }

  function changeSelectedSeatGroup(newGroupId) {
    var seat = state.selectedSeatId ? findSeatById(state.selectedSeatId) : null;
    if (!seat) {
      return;
    }
    seat.group = newGroupId || seat.group;
    refreshGroupsMetadataFromSeats();
    updateAllUI();
  }

  function applyGridTemplate(rows, cols) {
    state.seats = global.GroupingEngine.generateGridSeats(rows, cols);
    state.selectedSeatId = null;
    els.inputRows.value = String(rows);
    els.inputCols.value = String(cols);
    runGroupingEngine(true);
    if (isCompactViewport()) {
      closeDrawer();
    }
  }

  /* ==================== 班級存檔管理（localStorage + JSON） ==================== */

  function createDefaultProfile() {
    var seats = global.GroupingEngine.generateGridSeats(5, 5);
    var res = global.GroupingEngine.autoGroupSeats(seats, 5, { seed: 1 });
    return {
      id: 'default_5x5',
      name: '範例：5×5 標準教室（25 席）',
      groupCount: 5,
      seed: 1,
      seats: res.seats
    };
  }

  function loadProfilesFromStorage() {
    try {
      var raw = global.localStorage.getItem(STORAGE_KEY);
      if (raw) {
        var parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) {
          state.profiles = parsed;
          return;
        }
      }
    } catch (e) {
      void e;
    }
    state.profiles = [createDefaultProfile()];
    saveProfilesToStorage();
  }

  function saveProfilesToStorage() {
    try {
      global.localStorage.setItem(STORAGE_KEY, JSON.stringify(state.profiles));
    } catch (e) {
      showError('無法寫入瀏覽器本機儲存空間：' + e.message);
    }
  }

  function renderProfileSelect() {
    els.selectProfile.innerHTML = '';
    for (var i = 0; i < state.profiles.length; i += 1) {
      var p = state.profiles[i];
      var opt = doc.createElement('option');
      opt.value = p.id;
      opt.textContent = p.name + '（' + p.seats.length + '席 / ' + p.groupCount + '組）';
      els.selectProfile.appendChild(opt);
    }
    if (state.activeProfileId) {
      els.selectProfile.value = state.activeProfileId;
    }
  }

  function cloneSeatsList(seats) {
    return seats.map(function (s, idx) {
      return {
        id: s.id || ('S_' + idx),
        label: s.label || String(idx + 1),
        group: s.group || 1,
        orig: { x: Number(s.orig.x), y: Number(s.orig.y), rot: Number(s.orig.rot) || 0 },
        grouped: s.grouped
          ? { x: Number(s.grouped.x), y: Number(s.grouped.y), rot: Number(s.grouped.rot) || 0 }
          : { x: Number(s.orig.x), y: Number(s.orig.y), rot: 0 }
      };
    });
  }

  function applyProfile(profile) {
    var rawSeats = Array.isArray(profile.seats) ? profile.seats : [];
    state.activeProfileId = profile.id;
    state.groupCount = clamp(Number(profile.groupCount) || 5, 2, Math.min(12, Math.max(2, rawSeats.length)));
    state.seed = Number(profile.seed) || 1;
    state.seats = cloneSeatsList(rawSeats);
    state.selectedSeatId = null;
    els.inputProfileName.value = profile.name;

    var hasValidGrouped = rawSeats.length >= 2 && rawSeats.every(function (s) {
      var gNum = Number(s.group);
      return Boolean(
        s &&
        s.grouped &&
        Number.isFinite(Number(s.grouped.x)) &&
        Number.isFinite(Number(s.grouped.y)) &&
        Number.isInteger(gNum) &&
        gNum >= 1 &&
        gNum <= state.groupCount
      );
    });

    if (hasValidGrouped) {
      var palette = global.GroupingEngine.GROUP_PALETTE;
      state.metrics = global.GroupingEngine.computeDeskMetrics(state.seats.length);
      state.groups = [];
      for (var gId = 1; gId <= state.groupCount; gId += 1) {
        var pal = palette[(gId - 1) % palette.length];
        state.groups.push({
          id: gId,
          name: '第 ' + gId + ' 組',
          zone: '暫無成員',
          color: pal.color,
          softBg: pal.softBg,
          count: 0,
          rule: '',
          restoreRule: ''
        });
      }
      state.islandCenters = {};
      state.focusedGroup = 0;
      rebuildGroupMap();
      refreshGroupsMetadataFromSeats();
      rebuildFloorNodes();
      updateAllUI();
    } else {
      runGroupingEngine(true);
    }

    renderProfileSelect();
  }

  function saveCurrentAsProfile() {
    var name = (els.inputProfileName.value || '').trim();
    if (!name) {
      showError('請先輸入班級名稱再儲存。');
      els.inputProfileName.focus();
      return;
    }
    var existing = null;
    for (var i = 0; i < state.profiles.length; i += 1) {
      if (state.profiles[i].name === name) {
        existing = state.profiles[i];
        break;
      }
    }
    var payload = {
      id: existing ? existing.id : ('prof_' + Date.now()),
      name: name,
      groupCount: state.groupCount,
      seed: state.seed,
      seats: cloneSeatsList(state.seats)
    };
    if (existing) {
      var idx = state.profiles.indexOf(existing);
      state.profiles[idx] = payload;
    } else {
      state.profiles.push(payload);
    }
    state.activeProfileId = payload.id;
    saveProfilesToStorage();
    renderProfileSelect();
  }

  function deleteCurrentProfile() {
    if (state.profiles.length <= 1) {
      showError('至少需保留一份班級設定檔。');
      return;
    }
    var curId = els.selectProfile.value;
    state.profiles = state.profiles.filter(function (p) { return p.id !== curId; });
    saveProfilesToStorage();
    applyProfile(state.profiles[0]);
  }

  function exportCurrentJson() {
    var data = {
      version: 1,
      name: (els.inputProfileName.value || '').trim() || '教室分組設定',
      groupCount: state.groupCount,
      seed: state.seed,
      seats: state.seats,
      groups: state.groups
    };
    var blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json;charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var a = doc.createElement('a');
    a.href = url;
    a.download = data.name.replace(/[\\/:*?"<>|]/g, '_') + '.json';
    doc.body.appendChild(a);
    a.click();
    doc.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  function importFromJsonFile(file) {
    if (!file) {
      return;
    }
    var reader = new FileReader();
    reader.onload = function () {
      try {
        var data = JSON.parse(String(reader.result || '{}'));
        if (!Array.isArray(data.seats) || data.seats.length < 2) {
          throw new Error('JSON 缺少有效的 seats 座位陣列（至少 2 席）。');
        }
        var profile = {
          id: 'imp_' + Date.now(),
          name: data.name || '匯入班級',
          groupCount: Number(data.groupCount) || 5,
          seed: Number(data.seed) || 1,
          seats: data.seats
        };
        state.profiles.push(profile);
        saveProfilesToStorage();
        applyProfile(profile);
      } catch (err) {
        showError('匯入 JSON 失敗：' + err.message);
      }
    };
    reader.readAsText(file, 'utf-8');
  }

  function toggleFullscreen() {
    try {
      if (!doc.fullscreenElement) {
        var p = doc.documentElement.requestFullscreen();
        if (p && typeof p.catch === 'function') {
          p.catch(function () {
            showError('瀏覽器限制自動全螢幕，請直接按鍵盤 F11 進入全螢幕投影。');
          });
        }
      } else {
        doc.exitFullscreen();
      }
    } catch (err) {
      showError('全螢幕切換失敗，請按鍵盤 F11：' + err.message);
    }
  }

  function isTextInputFocused(ev) {
    var tag = ev.target && ev.target.tagName ? ev.target.tagName.toUpperCase() : '';
    return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
  }

  function bindEvents() {
    els.btnModeEdit.addEventListener('click', function () { setMode('edit', false); });
    els.btnModeOrig.addEventListener('click', function () { setMode('orig', false); });
    els.btnModeGrouped.addEventListener('click', function () { setMode('grouped', false); });
    els.btnModeRestore.addEventListener('click', function () { setMode('restore', false); });
    els.btnLoopDemo.addEventListener('click', toggleLoopDemo);
    els.btnFullscreen.addEventListener('click', toggleFullscreen);

    // 響應式抽屜控制
    els.btnOpenDrawer.addEventListener('click', function () {
      if (state.drawerOpen) { closeDrawer(); } else { openDrawer(); }
    });
    els.btnCloseDrawer.addEventListener('click', closeDrawer);
    els.drawerBackdrop.addEventListener('click', closeDrawer);

    // 手機頂部計時捷徑：若目前在編輯模式先切到原位並展開面板，否則直接展開面板
    els.btnMobileTimer.addEventListener('click', function () {
      if (state.mode === 'edit') {
        setMode('orig', false);
      }
      openDrawer();
    });

    // 手機固定底部觸控導覽列
    els.navEdit.addEventListener('click', function () {
      setMode('edit', false);
      closeDrawer();
    });
    els.navOrig.addEventListener('click', function () {
      setMode('orig', false);
      closeDrawer();
    });
    els.navGrouped.addEventListener('click', function () {
      setMode('grouped', false);
      closeDrawer();
    });
    els.navRestore.addEventListener('click', function () {
      setMode('restore', false);
      closeDrawer();
    });
    els.navTools.addEventListener('click', function () {
      if (state.drawerOpen) { closeDrawer(); } else { openDrawer(); }
    });

    els.btnFlipSides.addEventListener('click', function () {
      state.sidesFlipped = !state.sidesFlipped;
      els.wallLeftText.textContent = state.sidesFlipped ? '靠門／走廊側' : '靠窗側';
      els.wallRightText.textContent = state.sidesFlipped ? '靠窗側' : '靠門／走廊側';
    });

    // 雙擊平面圖空白處新增座位（編輯模式）
    els.classroomFloor.addEventListener('dblclick', function (ev) {
      if (state.mode !== 'edit') {
        return;
      }
      if (ev.target.closest('.seat-node') || ev.target.closest('.floating-seat-bar')) {
        return;
      }
      var rect = els.classroomFloor.getBoundingClientRect();
      var pctX = ((ev.clientX - rect.left) / rect.width) * 100;
      var pctY = ((ev.clientY - rect.top) / rect.height) * 100;
      addSeatAt(pctX, pctY);
    });

    // 點擊空白處取消選取
    els.classroomFloor.addEventListener('pointerdown', function (ev) {
      if (!ev.target.closest('.seat-node') && !ev.target.closest('.floating-seat-bar')) {
        selectSeat(null);
      }
    });

    // 浮動觸控操作列
    els.btnFloatAdd.addEventListener('click', function () {
      addSeatAt(50 + (Math.random() - 0.5) * 12, 50 + (Math.random() - 0.5) * 12);
    });
    els.btnFloatDelete.addEventListener('click', deleteSelectedSeat);
    els.btnFloatRotate.addEventListener('click', rotateSelectedSeat);
    els.selectFloatGroup.addEventListener('change', function () {
      changeSelectedSeatGroup(parseInt(els.selectFloatGroup.value, 10));
    });

    els.btnApplyGrid.addEventListener('click', function () {
      var r = parseInt(els.inputRows.value, 10) || 5;
      var c = parseInt(els.inputCols.value, 10) || 5;
      applyGridTemplate(r, c);
    });

    var presetBtns = doc.querySelectorAll('.preset-btn');
    for (var i = 0; i < presetBtns.length; i += 1) {
      presetBtns[i].addEventListener('click', function () {
        var r = parseInt(this.getAttribute('data-rows'), 10);
        var c = parseInt(this.getAttribute('data-cols'), 10);
        applyGridTemplate(r, c);
      });
    }

    els.chkSnapGrid.addEventListener('change', function () {
      state.snapGrid = !!els.chkSnapGrid.checked;
    });

    els.btnAddSeat.addEventListener('click', function () {
      addSeatAt(50 + (Math.random() - 0.5) * 12, 50 + (Math.random() - 0.5) * 12);
      if (isCompactViewport()) {
        closeDrawer();
      }
    });

    els.btnDeleteSeat.addEventListener('click', deleteSelectedSeat);

    els.btnRelabelSeats.addEventListener('click', function () {
      state.seats = global.GroupingEngine.relabelSeatsByPosition(state.seats);
      runGroupingEngine(true);
    });

    els.rangeGroupCount.addEventListener('input', function () {
      state.groupCount = parseInt(els.rangeGroupCount.value, 10) || 2;
      updateGroupSliderLimitsAndPreview();
    });

    els.inputGroupCount.addEventListener('change', function () {
      state.groupCount = parseInt(els.inputGroupCount.value, 10) || 2;
      updateGroupSliderLimitsAndPreview();
    });

    els.btnAutoGroup.addEventListener('click', function () {
      state.seats = global.GroupingEngine.relabelSeatsByPosition(state.seats);
      runGroupingEngine(false);
    });

    els.btnReseedGroup.addEventListener('click', function () {
      state.seed += 1;
      state.seats = global.GroupingEngine.relabelSeatsByPosition(state.seats);
      runGroupingEngine(false);
    });

    // 班級存檔
    els.selectProfile.addEventListener('change', function () {
      var id = els.selectProfile.value;
      for (var j = 0; j < state.profiles.length; j += 1) {
        if (state.profiles[j].id === id) {
          applyProfile(state.profiles[j]);
          break;
        }
      }
    });
    els.btnSaveProfile.addEventListener('click', saveCurrentAsProfile);
    els.btnDeleteProfile.addEventListener('click', deleteCurrentProfile);
    els.btnExportJson.addEventListener('click', exportCurrentJson);
    els.btnImportJson.addEventListener('click', function () {
      els.fileImportJson.value = '';
      els.fileImportJson.click();
    });
    els.fileImportJson.addEventListener('change', function () {
      if (els.fileImportJson.files && els.fileImportJson.files[0]) {
        importFromJsonFile(els.fileImportJson.files[0]);
      }
    });

    // 分組模式微調與導引線控制
    els.btnFineTune.addEventListener('click', function () {
      state.fineTuneGrouped = !state.fineTuneGrouped;
      updateAllUI();
    });

    els.chkShowGuides.addEventListener('change', function () {
      state.showGuides = !!els.chkShowGuides.checked;
      renderMotionGuides();
    });

    els.btnRotateSeat.addEventListener('click', rotateSelectedSeat);

    els.selectSeatGroup.addEventListener('change', function () {
      changeSelectedSeatGroup(parseInt(els.selectSeatGroup.value, 10));
    });

    // 計時器
    els.btnTimerToggle.addEventListener('click', function () {
      if (state.timerRunning) { stopCountdown(); } else { startCountdown(); }
    });
    els.btnTimer60.addEventListener('click', function () { resetCountdown(60); });
    els.btnTimer30.addEventListener('click', function () { resetCountdown(30); });
    els.btnTimerReset.addEventListener('click', function () { resetCountdown(); });

    // 快捷鍵
    doc.addEventListener('keydown', function (ev) {
      if (isTextInputFocused(ev)) {
        return;
      }
      if (ev.key === 'e' || ev.key === 'E') {
        setMode('edit', false);
      } else if (ev.key === '1') {
        setMode('orig', false);
      } else if (ev.key === '2') {
        setMode('grouped', false);
      } else if (ev.key === '3') {
        setMode('restore', false);
      } else if (ev.code === 'Space') {
        ev.preventDefault();
        if (state.timerRunning) { stopCountdown(); } else { startCountdown(); }
      } else if (ev.key === 'l' || ev.key === 'L') {
        toggleLoopDemo();
      } else if (ev.key === 'f' || ev.key === 'F') {
        toggleFullscreen();
      } else if ((ev.key === 'Delete' || ev.key === 'Backspace') && state.mode === 'edit') {
        ev.preventDefault();
        deleteSelectedSeat();
      } else if (ev.key === 'Escape' && state.drawerOpen) {
        closeDrawer();
      }
    });

    // 螢幕尺寸與容器大小自動適配監聽
    function handleViewportResize() {
      if (!isCompactViewport() && state.drawerOpen) {
        closeDrawer();
      }
      scheduleStageSync();
    }

    global.addEventListener('resize', handleViewportResize);
    global.addEventListener('orientationchange', handleViewportResize);
    if (global.visualViewport && typeof global.visualViewport.addEventListener === 'function') {
      global.visualViewport.addEventListener('resize', scheduleStageSync);
    }
    if (typeof global.ResizeObserver === 'function' && els.classroomStageWrap) {
      stageResizeObserver = new global.ResizeObserver(function () {
        scheduleStageSync();
      });
      stageResizeObserver.observe(els.classroomStageWrap);
    }
  }

  function init() {
    try {
      els = {
        errorBanner: doc.getElementById('errorBanner'),
        courseTag: doc.getElementById('courseTag'),
        btnModeEdit: doc.getElementById('btnModeEdit'),
        btnModeOrig: doc.getElementById('btnModeOrig'),
        btnModeGrouped: doc.getElementById('btnModeGrouped'),
        btnModeRestore: doc.getElementById('btnModeRestore'),
        btnMobileTimer: doc.getElementById('btnMobileTimer'),
        mobileTimerBadge: doc.getElementById('mobileTimerBadge'),
        btnLoopDemo: doc.getElementById('btnLoopDemo'),
        btnFullscreen: doc.getElementById('btnFullscreen'),
        btnOpenDrawer: doc.getElementById('btnOpenDrawer'),
        btnCloseDrawer: doc.getElementById('btnCloseDrawer'),
        drawerBackdrop: doc.getElementById('drawerBackdrop'),
        sideDrawer: doc.getElementById('sideDrawer'),
        drawerTitle: doc.getElementById('drawerTitle'),
        btnFlipSides: doc.getElementById('btnFlipSides'),
        classroomStageWrap: doc.getElementById('classroomStageWrap'),
        classroomFloor: doc.getElementById('classroomFloor'),
        motionGuides: doc.getElementById('motionGuides'),
        wallLeft: doc.getElementById('wallLeft'),
        wallLeftText: doc.getElementById('wallLeftText'),
        wallRight: doc.getElementById('wallRight'),
        wallRightText: doc.getElementById('wallRightText'),
        editFloorHint: doc.getElementById('editFloorHint'),
        floatingSeatBar: doc.getElementById('floatingSeatBar'),
        floatingSeatLabel: doc.getElementById('floatingSeatLabel'),
        btnFloatAdd: doc.getElementById('btnFloatAdd'),
        btnFloatRotate: doc.getElementById('btnFloatRotate'),
        selectFloatGroup: doc.getElementById('selectFloatGroup'),
        btnFloatDelete: doc.getElementById('btnFloatDelete'),
        editPanel: doc.getElementById('editPanel'),
        guidePanel: doc.getElementById('guidePanel'),
        seatCountBadge: doc.getElementById('seatCountBadge'),
        inputRows: doc.getElementById('inputRows'),
        inputCols: doc.getElementById('inputCols'),
        btnApplyGrid: doc.getElementById('btnApplyGrid'),
        chkSnapGrid: doc.getElementById('chkSnapGrid'),
        btnAddSeat: doc.getElementById('btnAddSeat'),
        btnDeleteSeat: doc.getElementById('btnDeleteSeat'),
        btnRelabelSeats: doc.getElementById('btnRelabelSeats'),
        selectedSeatHint: doc.getElementById('selectedSeatHint'),
        groupDistPreview: doc.getElementById('groupDistPreview'),
        rangeGroupCount: doc.getElementById('rangeGroupCount'),
        inputGroupCount: doc.getElementById('inputGroupCount'),
        btnAutoGroup: doc.getElementById('btnAutoGroup'),
        btnReseedGroup: doc.getElementById('btnReseedGroup'),
        selectProfile: doc.getElementById('selectProfile'),
        inputProfileName: doc.getElementById('inputProfileName'),
        btnSaveProfile: doc.getElementById('btnSaveProfile'),
        btnDeleteProfile: doc.getElementById('btnDeleteProfile'),
        btnExportJson: doc.getElementById('btnExportJson'),
        btnImportJson: doc.getElementById('btnImportJson'),
        fileImportJson: doc.getElementById('fileImportJson'),
        statusLabel: doc.getElementById('statusLabel'),
        statusTitle: doc.getElementById('statusTitle'),
        statusDesc: doc.getElementById('statusDesc'),
        groupedToolsRow: doc.getElementById('groupedToolsRow'),
        btnFineTune: doc.getElementById('btnFineTune'),
        chkShowGuides: doc.getElementById('chkShowGuides'),
        selectedFineTuneBox: doc.getElementById('selectedFineTuneBox'),
        selectedFineTuneLabel: doc.getElementById('selectedFineTuneLabel'),
        btnRotateSeat: doc.getElementById('btnRotateSeat'),
        selectSeatGroup: doc.getElementById('selectSeatGroup'),
        timerCard: doc.getElementById('timerCard'),
        timerCaption: doc.getElementById('timerCaption'),
        timerClock: doc.getElementById('timerClock'),
        btnTimerToggle: doc.getElementById('btnTimerToggle'),
        btnTimer60: doc.getElementById('btnTimer60'),
        btnTimer30: doc.getElementById('btnTimer30'),
        btnTimerReset: doc.getElementById('btnTimerReset'),
        groupsTitle: doc.getElementById('groupsTitle'),
        filterPills: doc.getElementById('filterPills'),
        groupList: doc.getElementById('groupList'),
        navEdit: doc.getElementById('navEdit'),
        navOrig: doc.getElementById('navOrig'),
        navGrouped: doc.getElementById('navGrouped'),
        navRestore: doc.getElementById('navRestore'),
        navTools: doc.getElementById('navTools')
      };

      if (!global.GroupingEngine) {
        throw new Error('找不到分組演算模組（grouping-engine.js 未正確載入）。');
      }

      loadProfilesFromStorage();
      bindEvents();
      applyProfile(state.profiles[0]);
      setMode('edit', false);
      updateTimerUI();
      syncStageScale();
    } catch (err) {
      showError('初始化工具失敗：' + err.message);
    }
  }

  if (doc.readyState === 'loading') {
    doc.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})(window, document);
