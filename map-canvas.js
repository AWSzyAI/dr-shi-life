'use strict';

// Shared Mindmap Canvas Engine: powers Todo Mindmap, Scoped Todo Mindmaps,
// Resource Mindmap, and Idea Mindmap (SVG links, zoom/pan, observers,
// floating + overlay, inline stage editor, drag edge-pan, and outline paste).

const SVG_NS = 'http://www.w3.org/2000/svg';
const MAX_WHEEL_ZOOM_EXP = 0.2;
const installedGestures = new WeakMap();
const installedTreeCanvases = new WeakMap();

function stageBox(stage, node) {
  const base = stage.getBoundingClientRect();
  const k = base.width / (stage.offsetWidth || 1) || 1;
  const r = node.getBoundingClientRect();
  return {
    l: (r.left - base.left) / k,
    r: (r.right - base.left) / k,
    t: (r.top - base.top) / k,
    b: (r.bottom - base.top) / k,
    w: r.width / k,
    h: r.height / k
  };
}

function drawTreeLinks(map, svg, onAfterDraw) {
  if (!map?.isConnected || typeof document === 'undefined' || typeof getComputedStyle !== 'function') return;
  while (svg.firstChild) svg.removeChild(svg.firstChild);
  if (getComputedStyle(svg).display === 'none') return;
  const stage = svg.parentNode;
  const base = stage.getBoundingClientRect();
  const W = stage.offsetWidth;
  const H = stage.offsetHeight;
  const k = base.width / (W || 1) || 1;
  svg.setAttribute('width', W);
  svg.setAttribute('height', H);
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);

  const box = node => {
    const r = node.getBoundingClientRect();
    return { l: (r.left - base.left) / k, r: (r.right - base.left) / k, y: ((r.top + r.bottom) / 2 - base.top) / k, w: r.width / k };
  };
  const appendPath = (d, color, width, dashed) => {
    const p = document.createElementNS(SVG_NS, 'path');
    p.setAttribute('d', d);
    p.setAttribute('stroke', color);
    p.setAttribute('stroke-width', width);
    if (dashed) p.setAttribute('stroke-dasharray', '5 5');
    p.setAttribute('fill', 'none');
    p.setAttribute('stroke-linecap', 'round');
    svg.appendChild(p);
  };
  const elbow = (x0, y0, x1, y1, s) => {
    const xm = x0 + s * Math.min(24, Math.abs(x1 - x0) / 2);
    const dy = y1 - y0;
    if (Math.abs(dy) < 1.5) return `M${x0} ${y0} H${x1}`;
    const r = Math.min(9, Math.abs(dy) / 2, Math.abs(xm - x0));
    const v = Math.sign(dy);
    return `M${x0} ${y0} H${xm - s * r} Q${xm} ${y0} ${xm} ${y0 + v * r} V${y1 - v * r} Q${xm} ${y1} ${xm + s * r} ${y1} H${x1}`;
  };

  const root = map.querySelector('.jv-tree-root');
  if (!root) return;
  const R = box(root);
  const anchorOf = item => item.matches('.jv-mind-column')
    ? item.querySelector(':scope > .jv-col-head')
    : item.matches('.jv-card')
      ? item.querySelector(':scope > .jv-card-row') || item
      : item.querySelector(':scope > .jv-note-head');
  const kidsOf = container => container ? [...container.children].filter(c => c.matches('.jv-mind-column,.jv-card,.jv-note') && !c.classList.contains('is-sibling-slot')) : [];
  const boxOf = item => item.querySelector(
    item.matches('.jv-mind-column') ? ':scope > .jv-cards' : item.matches('.jv-card') ? ':scope > .jv-node-children' : ':scope > .jv-note-children'
  );

  for (const top of map.querySelectorAll('.jv-map-side > .jv-mind-domain, .jv-map-side > .jv-card')) {
    const s = top.closest('.jv-map-side')?.classList.contains('is-left') ? -1 : 1;
    const color = getComputedStyle(top).getPropertyValue('--jv-mind-color').trim() || 'currentColor';
    const isCard = top.matches('.jv-card');
    const head = isCard ? (top.querySelector(':scope > .jv-card-row') || top) : top.querySelector('.jv-mind-domain-toggle');
    if (!head) continue;
    const D = box(head);
    const x0 = s > 0 ? R.r + 6 : R.l - 6;
    const x1 = s > 0 ? D.l : D.r;
    const y0 = R.y + Math.max(-14, Math.min(14, (D.y - R.y) * 0.12));
    appendPath(`M${x0} ${y0} C${x0 + s * Math.abs(x1 - x0) * 0.55} ${y0}, ${x1 - s * Math.abs(x1 - x0) * 0.45} ${D.y}, ${x1} ${D.y}`, color, 2.4);
    if (top.classList.contains('is-collapsed')) continue;
    const link = (P, item, width) => {
      const anchor = anchorOf(item);
      if (!anchor) return;
      const A = box(anchor);
      appendPath(elbow(s > 0 ? P.r : P.l, P.y, s > 0 ? A.l : A.r, A.y, s), color, width, item.classList.contains('jv-drop-ghost'));
      if (!item.classList.contains('is-collapsed')) {
        for (const kid of kidsOf(boxOf(item))) link(A, kid, 1.5);
      }
    };
    const childBox = isCard ? boxOf(top) : top.querySelector(':scope > .jv-mind-categories');
    for (const item of kidsOf(childBox)) link(D, item, isCard ? 1.5 : 2);
  }
  onAfterDraw?.(map);
}

function installCanvasGestures({
  element,
  isActive = () => true,
  getView,
  setView,
  clamp,
  pinchIgnoreSelector = '.jv-map-zoom,.jv-md-zoom,.jv-kg-zoom,input,textarea,select',
  onCancelDrag
}) {
  if (element && installedGestures.has(element)) return installedGestures.get(element);
  let touchPinch = null;
  let pointerPinch = null;
  let gesturePinch = null;
  let waitTouchLift = false;
  let touchStart = null;
  let seenTouchEvent = false;
  let lastPointer = null;
  let lastGestureZoomAt = 0;
  let suppressClickUntil = 0;
  const touchPointers = new Map();

  const rectOf = () => element.getBoundingClientRect?.() || { left: 0, top: 0, width: element.clientWidth || 0, height: element.clientHeight || 0 };
  const recordPointer = e => {
    if (typeof e?.clientX === 'number' && typeof e?.clientY === 'number') {
      lastPointer = { x: e.clientX, y: e.clientY };
    }
  };
  const anchorPair = (p0, p1) => {
    const r = rectOf();
    const d0 = Math.max(10, Math.hypot(p1.clientX - p0.clientX, p1.clientY - p0.clientY));
    const mx = (p0.clientX + p1.clientX) / 2 - r.left;
    const my = (p0.clientY + p1.clientY) / 2 - r.top;
    const v = getView();
    return { d0, k0: v.k, sx: (mx - v.x) / v.k, sy: (my - v.y) / v.k };
  };
  const applyPair = (anchor, p0, p1) => {
    const r = rectOf();
    const d = Math.max(10, Math.hypot(p1.clientX - p0.clientX, p1.clientY - p0.clientY));
    const mx = (p0.clientX + p1.clientX) / 2 - r.left;
    const my = (p0.clientY + p1.clientY) / 2 - r.top;
    const nextK = clamp(anchor.k0 * (d / anchor.d0));
    setView(mx - anchor.sx * nextK, my - anchor.sy * nextK, nextK);
  };
  const gestureCenter = e => {
    const r = rectOf();
    if (typeof e?.clientX === 'number' && typeof e?.clientY === 'number' && Number.isFinite(e.clientX) && Number.isFinite(e.clientY) && (e.clientX !== 0 || e.clientY !== 0)) {
      return { cx: e.clientX - r.left, cy: e.clientY - r.top };
    }
    if (lastPointer) return { cx: lastPointer.x - r.left, cy: lastPointer.y - r.top };
    return { cx: (element.clientWidth || r.width || 0) / 2, cy: (element.clientHeight || r.height || 0) / 2 };
  };

  element.addEventListener('pointermove', recordPointer, { passive: true });
  element.addEventListener('mousemove', recordPointer, { passive: true });

  element.addEventListener('touchstart', event => {
    if (!isActive()) return;
    seenTouchEvent = true;
    event.stopPropagation?.();
    const touches = event.touches;
    if (!touches || !touches.length) return;
    if (touches.length >= 2) {
      if (event.target?.closest?.(pinchIgnoreSelector)) return;
      event.preventDefault?.();
      onCancelDrag?.();
      touchPinch = anchorPair(touches[0], touches[1]);
      waitTouchLift = false;
      suppressClickUntil = Date.now() + 300;
    } else if (touches.length === 1) {
      touchStart = { x: touches[0].clientX, y: touches[0].clientY };
    }
  }, { passive: false });

  element.addEventListener('touchmove', event => {
    if (!isActive()) return;
    event.stopPropagation?.();
    const touches = event.touches;
    if (!touches || !touches.length) return;
    if (touches.length >= 2) {
      if (event.target?.closest?.(pinchIgnoreSelector) && !touchPinch) return;
      event.preventDefault?.();
      if (!touchPinch) {
        onCancelDrag?.();
        touchPinch = anchorPair(touches[0], touches[1]);
      } else {
        applyPair(touchPinch, touches[0], touches[1]);
      }
      suppressClickUntil = Date.now() + 300;
      return;
    }
    if (touches.length === 1 && !event.target?.closest?.('input,textarea,select')) {
      if (touchPinch || waitTouchLift) {
        event.preventDefault?.();
        return;
      }
      if (touchStart && Math.hypot(touches[0].clientX - touchStart.x, touches[0].clientY - touchStart.y) >= 4) {
        event.preventDefault?.();
      }
    }
  }, { passive: false });

  const onTouchEnd = event => {
    if (!isActive()) return;
    event.stopPropagation?.();
    const touches = event.touches;
    if (touchPinch) {
      if (touches && touches.length >= 2) {
        touchPinch = anchorPair(touches[0], touches[1]);
      } else {
        touchPinch = null;
        if (touches && touches.length > 0) waitTouchLift = true;
        suppressClickUntil = Date.now() + 300;
      }
    }
    if (!touches || touches.length === 0) {
      waitTouchLift = false;
      touchStart = null;
    }
  };
  element.addEventListener('touchend', onTouchEnd, { passive: false });
  element.addEventListener('touchcancel', onTouchEnd, { passive: false });

  // Multi-pointer fallback for environments that dispatch touch PointerEvents without TouchEvents.
  element.addEventListener('pointerdown', event => {
    if (!isActive() || event.pointerType !== 'touch') return;
    touchPointers.set(event.pointerId, { clientX: event.clientX, clientY: event.clientY });
    if (!seenTouchEvent && !touchPinch && touchPointers.size >= 2 && !event.target?.closest?.(pinchIgnoreSelector)) {
      onCancelDrag?.();
      const [p0, p1] = [...touchPointers.values()];
      pointerPinch = anchorPair(p0, p1);
      suppressClickUntil = Date.now() + 300;
    }
  });
  element.addEventListener('pointermove', event => {
    if (!isActive() || event.pointerType !== 'touch' || !touchPointers.has(event.pointerId)) return;
    touchPointers.set(event.pointerId, { clientX: event.clientX, clientY: event.clientY });
    if (!seenTouchEvent && !touchPinch && pointerPinch && touchPointers.size >= 2) {
      const [p0, p1] = [...touchPointers.values()];
      applyPair(pointerPinch, p0, p1);
      suppressClickUntil = Date.now() + 300;
    }
  });
  const endTouchPointer = event => {
    if (event.pointerType !== 'touch') return;
    touchPointers.delete(event.pointerId);
    if (pointerPinch) {
      if (touchPointers.size >= 2) {
        const [p0, p1] = [...touchPointers.values()];
        pointerPinch = anchorPair(p0, p1);
      } else {
        pointerPinch = null;
        if (touchPointers.size > 0) waitTouchLift = true;
        suppressClickUntil = Date.now() + 300;
      }
    }
    if (touchPointers.size === 0 && !touchPinch) waitTouchLift = false;
  };
  element.addEventListener('pointerup', endTouchPointer);
  element.addEventListener('pointercancel', endTouchPointer);

  // WebKit GestureEvent: powers Magic Keyboard trackpad pinch-to-zoom on iPadOS WKWebView.
  element.addEventListener('gesturestart', event => {
    if (!isActive()) return;
    event.preventDefault?.();
    event.stopPropagation?.();
    if (touchPinch || pointerPinch || touchPointers.size >= 2) return;
    onCancelDrag?.();
    const { cx, cy } = gestureCenter(event);
    const v = getView();
    gesturePinch = { k0: v.k, cx, cy, sx: (cx - v.x) / v.k, sy: (cy - v.y) / v.k };
    lastGestureZoomAt = Date.now();
  }, { passive: false });

  element.addEventListener('gesturechange', event => {
    if (!isActive()) return;
    event.preventDefault?.();
    event.stopPropagation?.();
    if (touchPinch || pointerPinch || touchPointers.size >= 2) return;
    if (!gesturePinch) {
      const { cx, cy } = gestureCenter(event);
      const v = getView();
      gesturePinch = { k0: v.k, cx, cy, sx: (cx - v.x) / v.k, sy: (cy - v.y) / v.k };
    }
    const scale = Number(event.scale);
    if (Number.isFinite(scale) && scale > 0) {
      const { cx, cy } = gestureCenter(event);
      const nextK = clamp(gesturePinch.k0 * scale);
      setView(cx - gesturePinch.sx * nextK, cy - gesturePinch.sy * nextK, nextK);
    }
    lastGestureZoomAt = Date.now();
  }, { passive: false });

  element.addEventListener('gestureend', event => {
    if (!isActive()) return;
    event.preventDefault?.();
    event.stopPropagation?.();
    gesturePinch = null;
    lastGestureZoomAt = Date.now();
  }, { passive: false });

  element.addEventListener('click', event => {
    if (Date.now() < suppressClickUntil) {
      event.preventDefault?.();
      event.stopPropagation?.();
    }
  }, true);

  const api = {
    isPinching: () => Boolean(touchPinch || pointerPinch || waitTouchLift || touchPointers.size >= 2),
    shouldSkipCtrlWheel: () => Boolean(gesturePinch || Date.now() - lastGestureZoomAt < 80),
    markSuppressClick: (ms = 300) => { suppressClickUntil = Date.now() + ms; }
  };
  if (element) installedGestures.set(element, api);
  return api;
}

function wheelZoomFactor(event) {
  const rawY = Number(event?.deltaY);
  if (!Number.isFinite(rawY) || rawY === 0) return 1;
  const mode = event?.deltaMode || 0;
  const px = mode === 1 ? rawY * 32 : mode === 2 ? rawY * 100 : rawY;
  const abs = Math.abs(px);
  const sign = -Math.sign(px);
  const exp = event?.ctrlKey
    ? sign * MAX_WHEEL_ZOOM_EXP * (abs / (abs + 22))
    : Math.max(-MAX_WHEEL_ZOOM_EXP, Math.min(MAX_WHEEL_ZOOM_EXP, -px * 0.0018));
  return Math.exp(exp);
}

function wheelPanDelta(event, pageSize = 400) {
  const unit = event?.deltaMode === 1 ? 16 : event?.deltaMode === 2 ? pageSize : 1;
  const rawX = Number(event?.deltaX) || 0;
  const rawY = Number(event?.deltaY) || 0;
  if (event?.shiftKey) {
    const primary = Math.abs(rawY) > Math.abs(rawX) ? rawY : rawX;
    return { dx: primary * unit, dy: 0 };
  }
  return { dx: rawX * unit, dy: rawY * unit };
}

function installTreeCanvas({
  host,
  map,
  viewState,
  panIgnoreSelector,
  observeSelector = '.jv-card-row,.jv-col-head,.jv-mind-domain-head,.jv-note-head',
  onAfterLinks,
  onIdle,
  onSetupEditing,
  el,
  btn
}) {
  if (typeof document === 'undefined' || !document.createElementNS || !map?.getBoundingClientRect) return null;
  if (installedTreeCanvases.has(map)) {
    const existing = installedTreeCanvases.get(map);
    existing?.refreshActive?.();
    return existing;
  }
  const stage = map.querySelector('.jv-map-stage') || map;
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', 'jv-map-links');
  svg.setAttribute('aria-hidden', 'true');
  stage.prepend(svg);

  let linkFrame = 0;
  const scheduleLinks = () => {
    if (linkFrame) return;
    const run = () => { linkFrame = 0; drawTreeLinks(map, svg, onAfterLinks); };
    if (typeof requestAnimationFrame === 'function') linkFrame = requestAnimationFrame(run);
    else run();
  };

  if (typeof ResizeObserver !== 'undefined') {
    const ro = new ResizeObserver(scheduleLinks);
    host.trackMapObserver?.(ro);
    ro.observe(map);
    for (const n of map.querySelectorAll(observeSelector)) ro.observe(n);
  }
  const folded = v => /\bis-collapsed\b/.test(v || '');
  const matters = r => {
    if (r.target === svg || svg.contains?.(r.target) || r.target.closest?.('.jv-map-zoom,.jv-map-overlay')) return false;
    if (r.type === 'childList') return [...r.addedNodes, ...r.removedNodes].some(n => n.nodeType === 1 && !n.classList?.contains('jv-map-input'));
    return folded(r.oldValue) !== folded(r.target.getAttribute('class'));
  };
  if (typeof MutationObserver !== 'undefined') {
    const mo = new MutationObserver(records => { if (records.some(matters)) scheduleLinks(); });
    host.trackMapObserver?.(mo);
    mo.observe(stage, { subtree: true, childList: true, attributes: true, attributeFilter: ['class'], attributeOldValue: true });
  }

  if (stage === map) {
    installedTreeCanvases.set(map, null);
    scheduleLinks();
    return null;
  }

  const view = viewState || { x: 0, y: 0, k: 1, touched: false };
  const clamp = k => Math.min(2.5, Math.max(0.25, k));
  let canvasOn = typeof getComputedStyle === 'function' ? getComputedStyle(svg).display !== 'none' : true;
  const refreshActive = () => { canvasOn = typeof getComputedStyle === 'function' ? getComputedStyle(svg).display !== 'none' : true; };
  const active = () => canvasOn;

  const bar = el(map, 'div', 'jv-map-zoom');
  const out = btn(bar, '', () => zoomBy(1 / 1.2), 'jv-map-zoom-btn', 'minus');
  out.setAttribute('aria-label', '缩小');
  const label = btn(bar, '100%', () => { view.touched = false; fit(); }, 'jv-map-zoom-label');
  label.title = '适应窗口';
  const inn = btn(bar, '', () => zoomBy(1.2), 'jv-map-zoom-btn', 'plus');
  inn.setAttribute('aria-label', '放大');
  const fitBtn = btn(bar, '', () => { view.touched = false; fit(); }, 'jv-map-zoom-btn', 'scan');
  fitBtn.setAttribute('aria-label', '适应窗口');
  fitBtn.title = '适应窗口';

  const text = label.querySelector('span');
  let shownZoom = '';
  const applyNow = () => {
    map.classList.toggle('is-canvas', active());
    if (!active()) { stage.style.transform = ''; return; }
    stage.style.transform = `translate(${view.x}px,${view.y}px) scale(${view.k})`;
    const z = Math.round(view.k * 100) + '%';
    if (text && z !== shownZoom) { shownZoom = z; text.textContent = z; }
  };

  let frame = 0, idle = 0;
  const apply = () => {
    map.classList.add('is-moving');
    clearTimeout(idle);
    idle = setTimeout(() => { map.classList.remove('is-moving'); onIdle?.(); }, 160);
    idle?.unref?.();
    if (typeof requestAnimationFrame !== 'function') return applyNow();
    if (!frame) frame = requestAnimationFrame(() => { frame = 0; applyNow(); });
  };

  const fit = () => {
    if (!active()) return apply();
    const W = map.clientWidth, H = map.clientHeight, w = stage.offsetWidth, h = stage.offsetHeight;
    if (!W || !w || !h) return;
    view.k = clamp(Math.min(1.15, (W - 32) / w, (H - 32) / h));
    view.x = (W - w * view.k) / 2;
    view.y = (H - h * view.k) / 2;
    apply();
  };
  const zoomAt = (k, cx, cy) => {
    k = clamp(k);
    view.x = cx - (cx - view.x) * k / view.k;
    view.y = cy - (cy - view.y) * k / view.k;
    view.k = k;
    view.touched = true;
    apply();
  };
  const zoomBy = f => zoomAt(view.k * f, map.clientWidth / 2, map.clientHeight / 2);

  let drag = null;
  const endDrag = () => {
    if (drag?.moving && drag.isTouch) gestures.markSuppressClick();
    drag = null;
    map.classList.remove('is-panning');
  };
  const gestures = installCanvasGestures({
    element: map,
    isActive: active,
    getView: () => view,
    setView: (x, y, k) => {
      view.x = x;
      view.y = y;
      view.k = k;
      view.touched = true;
      apply();
    },
    clamp,
    onCancelDrag: () => { drag = null; map.classList.remove('is-panning'); }
  });

  map.addEventListener('wheel', event => {
    if (!active()) return;
    event.preventDefault();
    event.stopPropagation?.();
    const r = map.getBoundingClientRect();
    if (event.ctrlKey || event.metaKey) {
      if (event.ctrlKey && gestures.shouldSkipCtrlWheel()) return;
      const factor = wheelZoomFactor(event);
      if (factor !== 1) zoomAt(view.k * factor, event.clientX - r.left, event.clientY - r.top);
    } else {
      const { dx, dy } = wheelPanDelta(event, map.clientHeight || 400);
      view.x -= dx;
      view.y -= dy;
      view.touched = true;
      apply();
    }
  }, { passive: false });

  map.addEventListener('pointerdown', event => {
    if (!active() || event.button !== 0 || gestures.isPinching()) return;
    const isTouch = event.pointerType === 'touch';
    const ignore = isTouch ? 'input,textarea,select,.jv-map-zoom' : panIgnoreSelector;
    if (ignore && event.target.closest?.(ignore)) return;
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY, x0: event.clientX, y0: event.clientY, moving: false, isTouch };
  });
  map.addEventListener('pointermove', event => {
    if (!drag || event.pointerId !== drag.id || gestures.isPinching()) return;
    if (!drag.moving) {
      if (Math.hypot(event.clientX - drag.x0, event.clientY - drag.y0) < (drag.isTouch ? 6 : 4)) return;
      drag.moving = true;
      map.setPointerCapture?.(event.pointerId);
      map.classList.add('is-panning');
    }
    event.stopPropagation?.();
    view.x += event.clientX - drag.x;
    view.y += event.clientY - drag.y;
    drag.x = event.clientX;
    drag.y = event.clientY;
    view.touched = true;
    apply();
  });
  map.addEventListener('pointerup', event => { if (drag && event.pointerId === drag.id) endDrag(); });
  map.addEventListener('pointercancel', event => { if (drag && event.pointerId === drag.id) endDrag(); });
  map.addEventListener('keydown', event => {
    if (!active() || event.target !== map) return;
    if (event.key === '+' || event.key === '=') zoomBy(1.2);
    else if (event.key === '-') zoomBy(1 / 1.2);
    else if (event.key === '0') { view.touched = false; fit(); }
    else return;
    event.preventDefault();
  });

  const handle = { map, stage, svg, view, apply, fit, active, refreshActive };
  installedTreeCanvases.set(map, handle);
  onSetupEditing?.(handle);

  const settle = () => { refreshActive(); if (view.touched) apply(); else fit(); };
  if (typeof ResizeObserver !== 'undefined') {
    const ro = new ResizeObserver(() => {
      if (typeof requestAnimationFrame === 'function') requestAnimationFrame(settle);
      else settle();
    });
    host.trackMapObserver?.(ro);
    ro.observe(map);
    ro.observe(stage);
  }
  if (typeof requestAnimationFrame === 'function') requestAnimationFrame(settle);
  else settle();
  scheduleLinks();
  return handle;
}

function createAddOverlay(stage, { onAddSibling, onAddChild, el, btn }) {
  const overlay = el(stage, 'div', 'jv-map-overlay');
  const addSib = btn(overlay, '', onAddSibling, 'jv-map-add is-sibling', 'plus');
  addSib.setAttribute('aria-label', '新建同级节点（Enter）');
  addSib.title = '新建同级节点（Enter）';
  const addChild = btn(overlay, '', onAddChild, 'jv-map-add is-child', 'plus');
  addChild.setAttribute('aria-label', '新建子节点（Tab）');
  addChild.title = '新建子节点（Tab）';
  return { overlay, addSib, addChild };
}

function placeAddOverlay(canvas, { active, anchor, side, showSibling, showChild, hasFold }) {
  if (!canvas?.overlay) return;
  const sib = Boolean(active && showSibling);
  const child = Boolean(active && showChild);
  canvas.addSib.hidden = !sib;
  canvas.addChild.hidden = !child;
  if (!sib && !child || !anchor) return;
  const B = stageBox(canvas.stage, anchor);
  if (sib) {
    canvas.addSib.style.left = (B.l + B.w / 2 - 9) + 'px';
    canvas.addSib.style.top = (B.b - 5) + 'px';
  }
  if (child) {
    const off = hasFold ? 30 : 10;
    canvas.addChild.style.left = (side > 0 ? B.r + off : B.l - off - 22) + 'px';
    canvas.addChild.style.top = (B.t + B.h / 2 - 11) + 'px';
  }
}

function revealInCanvas(canvas, targetNode, pad = 40) {
  const { map, view, apply } = canvas || {};
  if (!map || !view || !targetNode) return;
  const m = map.getBoundingClientRect();
  const r = targetNode.getBoundingClientRect();
  let dx = 0, dy = 0;
  if (r.left < m.left + pad) dx = m.left + pad - r.left;
  else if (r.right > m.right - pad) dx = Math.max(m.right - pad - r.right, m.left + pad - r.left);
  if (r.top < m.top + pad) dy = m.top + pad - r.top;
  else if (r.bottom > m.bottom - pad - 44) dy = m.bottom - pad - 44 - r.bottom;
  if (dx || dy) {
    view.x += dx;
    view.y += dy;
    view.touched = true;
    apply();
  }
}

function edgePanCanvas(canvas, event) {
  const { map, view, apply } = canvas || {};
  if (!map || !view || !apply) return;
  const r = map.getBoundingClientRect(), e = 60, step = d => Math.round((e - d) / e * 18);
  let dx = 0, dy = 0;
  if (event.clientX < r.left + e) dx = step(event.clientX - r.left);
  else if (event.clientX > r.right - e) dx = -step(r.right - event.clientX);
  if (event.clientY < r.top + e) dy = step(event.clientY - r.top);
  else if (event.clientY > r.bottom - e) dy = -step(r.bottom - event.clientY);
  if (dx || dy) {
    view.x += dx;
    view.y += dy;
    view.touched = true;
    apply();
  }
}

function openStageInput({
  stage,
  getCurrentMap,
  anchor,
  value,
  placeholder = '',
  commit,
  cancel,
  setRefocus,
  setCommitting,
  consumeQueuedAdd,
  onAfterCommit,
  onFinally,
  el,
  report
}) {
  const B = stageBox(stage, anchor);
  const style = typeof getComputedStyle === 'function' ? getComputedStyle(anchor) : { fontSize: '14px', fontWeight: '500' };
  const input = el(stage, 'input', 'jv-map-input');
  input.type = 'text';
  input.value = value;
  input.placeholder = placeholder;
  Object.assign(input.style, {
    left: (B.l - 6) + 'px',
    top: (B.t + B.h / 2) + 'px',
    minWidth: Math.max(B.w + 12, 120) + 'px',
    fontSize: style.fontSize,
    fontWeight: style.fontWeight
  });
  anchor.style.visibility = 'hidden';
  let done = false;
  const finish = async (ok, refocus = false) => {
    if (done) return;
    done = true;
    const text = input.value.replace(/\s+/g, ' ').trim();
    input.remove();
    anchor.style.visibility = '';
    if (refocus) {
      setRefocus?.(true);
      getCurrentMap?.()?.focus?.({ preventScroll: true });
    }
    if (ok && text) {
      setCommitting?.(true);
      let committed = false;
      try { await commit(text); committed = true; }
      catch (err) { report?.(err); cancel?.(); }
      finally { setCommitting?.(false); }
      const queued = consumeQueuedAdd?.();
      if (committed) {
        const curMap = getCurrentMap?.();
        const doc = curMap?.ownerDocument || (typeof document !== 'undefined' ? document : null);
        const ae = doc?.activeElement;
        if (refocus && curMap && !ae?.closest?.('.jv-map-input')) {
          setRefocus?.(false);
          curMap.focus?.({ preventScroll: true });
        }
        onAfterCommit?.(queued);
      }
    } else {
      cancel?.();
      if (refocus) {
        setRefocus?.(false);
        getCurrentMap?.()?.focus?.({ preventScroll: true });
      }
    }
    onFinally?.();
  };
  input.addEventListener('keydown', event => {
    event.stopPropagation();
    if (event.isComposing || event.keyCode === 229) return;
    if (event.key === 'Enter' || event.key === 'Tab') { event.preventDefault(); finish(true, true); }
    else if (event.key === 'Escape') { event.preventDefault(); finish(false, true); }
  });
  input.addEventListener('blur', () => finish(true, false));
  input.addEventListener('pointerdown', event => event.stopPropagation());
  input.focus({ preventScroll: true });
  input.select?.();
  return input;
}

function parseOutlineText(text, rootRef, { maxLines = 200, maxLen = 500, childKind = 'note', createNode }) {
  const added = [];
  const stack = [{ indent: -1, ref: rootRef }];
  const lines = String(text || '').replace(/\r\n?/g, '\n').split('\n').slice(0, maxLines);
  for (const raw of lines) {
    const indent = (raw.match(/^[ \t]*/)[0]).replace(/\t/g, '    ').length;
    const label = raw.trim()
      .replace(/^(?:[-*+•]\s+|\d+[.)、]\s*)?(?:\[[ xX]\]\s*)?/, '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, maxLen);
    if (!label) continue;
    while (stack.length > 1 && stack[stack.length - 1].indent >= indent) stack.pop();
    const node = createNode(label, { ...stack[stack.length - 1].ref }, added.length);
    added.push(node);
    stack.push({ indent, ref: { kind: childKind, key: node.id } });
  }
  return added;
}

module.exports = {
  stageBox,
  drawTreeLinks,
  wheelZoomFactor,
  wheelPanDelta,
  installCanvasGestures,
  installTreeCanvas,
  createAddOverlay,
  placeAddOverlay,
  revealInCanvas,
  edgePanCanvas,
  openStageInput,
  parseOutlineText
};
