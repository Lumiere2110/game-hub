// =====================================================================
//  CSS 2.5D 固定カメラ レンダラー（代替フォールバック方式・共通契約準拠）
//  - 外部ライブラリゼロ（Pure HTML + CSS perspective / preserve-3d）
//  - WebGL 非対応・CDN障害・Context Lost 時の自動フォールバック先
//  - BoardRendererAdapter 契約（mount / render / renderSpectator / setOptions / dispose）準拠
// =====================================================================

import { SIZE, EMPTY, BLACK, WHITE, STAR_POINTS, CAMERA_PRESETS, coordLabel } from './gomoku-core.js';

const CSS_ID = 'c25-renderer-styles';

function ensureStyles() {
  if (document.getElementById(CSS_ID)) return;
  const style = document.createElement('style');
  style.id = CSS_ID;
  style.textContent = `
    .c25-stage {
      position: relative;
      width: 100%;
      height: 100%;
      display: flex;
      align-items: center;
      justify-content: center;
      overflow: hidden;
      perspective: var(--c25-persp, 980px);
      perspective-origin: 50% 42%;
      user-select: none;
      -webkit-user-select: none;
      touch-action: none;
    }
    .c25-board-wrap {
      position: relative;
      width: var(--c25-size, 420px);
      height: var(--c25-size, 420px);
      transform-style: preserve-3d;
      transform: translateY(var(--c25-offset-y, -10px)) rotateX(var(--c25-tilt, 34deg));
      transition: transform 0.28s cubic-bezier(0.22, 1, 0.36, 1);
    }
    .c25-table-shadow {
      position: absolute;
      inset: 3%;
      background: radial-gradient(ellipse at 50% 52%, rgba(0, 0, 0, 0.72) 48%, rgba(0, 0, 0, 0) 76%);
      transform: translateZ(calc(var(--c25-depth, 22px) * -1.45)) translateY(10px) scale(1.08);
      pointer-events: none;
      filter: blur(8px);
    }
    .c25-surface {
      position: absolute;
      inset: 0;
      border-radius: 5px;
      background:
        repeating-linear-gradient(
          0deg,
          rgba(120, 72, 20, 0.045) 0px,
          rgba(120, 72, 20, 0.045) 2px,
          rgba(255, 232, 185, 0.03) 2px,
          rgba(255, 232, 185, 0.03) 6px
        ),
        linear-gradient(135deg, #e4bc78 0%, #d7a85f 52%, #c59145 100%);
      box-shadow:
        inset 0 1px 0 rgba(255, 240, 205, 0.55),
        inset 0 0 28px rgba(72, 38, 8, 0.24),
        0 0 0 1px rgba(90, 54, 16, 0.65);
      transform-style: preserve-3d;
    }
    .c25-front-edge {
      position: absolute;
      left: 0;
      right: 0;
      bottom: 0;
      height: var(--c25-depth, 22px);
      transform-origin: bottom center;
      transform: rotateX(-90deg) translateY(var(--c25-depth, 22px));
      background: linear-gradient(180deg, #b57e37 0%, #8e5c20 55%, #5b3711 100%);
      border-radius: 0 0 4px 4px;
      box-shadow: inset 0 1px 0 rgba(255, 220, 165, 0.35), inset 0 -3px 0 #3a210c;
      pointer-events: none;
    }
    .c25-plinth-edge {
      position: absolute;
      left: -2%;
      right: -2%;
      bottom: -1%;
      height: calc(var(--c25-depth, 22px) * 0.45);
      transform-origin: bottom center;
      transform: translateZ(calc(var(--c25-depth, 22px) * -1)) rotateX(-90deg) translateY(calc(var(--c25-depth, 22px) * 0.45));
      background: linear-gradient(180deg, #3c2412 0%, #24140a 100%);
      border-radius: 0 0 4px 4px;
      pointer-events: none;
    }
    .c25-grid-svg {
      position: absolute;
      inset: 0;
      width: 100%;
      height: 100%;
      pointer-events: none;
      display: block;
    }
    .c25-cells {
      position: absolute;
      inset: 3.125%;
      display: grid;
      grid-template-columns: repeat(15, 1fr);
      grid-template-rows: repeat(15, 1fr);
      transform-style: preserve-3d;
    }
    .c25-cell {
      position: relative;
      display: flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
      transform-style: preserve-3d;
    }
    .c25-stage.disabled .c25-cell { cursor: default; }
    .c25-legal {
      position: absolute;
      width: 34%;
      height: 34%;
      border-radius: 50%;
      border: 2px solid rgba(58, 214, 255, 0.78);
      background: rgba(58, 214, 255, 0.14);
      opacity: 0;
      transform: translateZ(1px) scale(0.75);
      transition: opacity 0.15s ease, transform 0.15s ease;
      pointer-events: none;
    }
    .c25-cell.legal-all .c25-legal { opacity: 0.42; transform: translateZ(1px) scale(0.8); }
    .c25-cell.legal-cand .c25-legal {
      opacity: 0.84;
      border-color: rgba(121, 242, 192, 0.92);
      background: rgba(121, 242, 192, 0.2);
      transform: translateZ(1px) scale(1);
    }
    .c25-reticle {
      position: absolute;
      width: 82%;
      height: 82%;
      border-radius: 50%;
      border: 2px solid #6ea8ff;
      box-shadow: 0 0 10px rgba(110, 168, 255, 0.75);
      opacity: 0;
      transform: translateZ(2px) scale(0.9);
      transition: opacity 0.12s ease;
      pointer-events: none;
    }
    .c25-cell.hovered .c25-reticle { opacity: 1; animation: c25-pulse 1.1s ease-in-out infinite; }
    .c25-ghost {
      position: absolute;
      width: 88%;
      height: 88%;
      border-radius: 50%;
      opacity: 0;
      pointer-events: none;
      transform: translateZ(9px);
      transition: opacity 0.12s ease;
    }
    .c25-cell.hovered .c25-ghost { opacity: 0.56; }
    .c25-ghost.black {
      background: radial-gradient(circle at 34% 28%, #58627a, #171b26 62%, #07090e 100%);
      box-shadow: 0 5px 8px rgba(0, 0, 0, 0.45);
    }
    .c25-ghost.white {
      background: radial-gradient(circle at 34% 28%, #ffffff, #ece6d9 62%, #c4bca9 100%);
      box-shadow: 0 5px 8px rgba(0, 0, 0, 0.35);
    }
    .c25-stone {
      position: relative;
      width: 90%;
      height: 90%;
      border-radius: 50%;
      pointer-events: none;
      transform: translateZ(6px);
      will-change: transform;
    }
    .c25-stone.black {
      background: radial-gradient(circle at 33% 26%, #66718a 0%, #242a38 36%, #0d1018 78%, #040508 100%);
      box-shadow: 0 2px 0 #090b10, 0 4px 0 rgba(8, 10, 16, 0.88), 2px 7px 9px rgba(0, 0, 0, 0.62), inset 0 1px 2px rgba(190, 210, 255, 0.32);
    }
    .c25-stone.white {
      background: radial-gradient(circle at 33% 26%, #ffffff 0%, #f5f1e6 44%, #dcd4c3 82%, #bdb4a0 100%);
      box-shadow: 0 2px 0 #c2b9a5, 0 4px 0 rgba(138, 128, 108, 0.9), 2px 7px 9px rgba(0, 0, 0, 0.48), inset 0 1px 2px rgba(255, 255, 255, 0.95);
    }
    .c25-stone.drop { animation: c25-drop 0.26s cubic-bezier(0.22, 0.85, 0.32, 1.05) both; }
    .c25-stone.last-move::after {
      content: '';
      position: absolute;
      inset: 26%;
      border-radius: 50%;
      border: 2px solid #ffe066;
      box-shadow: 0 0 6px rgba(255, 224, 102, 0.85);
    }
    .c25-stone.win {
      box-shadow: 0 2px 0 #c79a1e, 0 4px 0 rgba(170, 126, 20, 0.9), 0 0 14px 4px rgba(255, 224, 102, 0.92);
      animation: c25-win-pulse 1.1s ease-in-out infinite;
    }
    .c25-ripple {
      position: absolute;
      width: 90%;
      height: 90%;
      border-radius: 50%;
      border: 2px solid rgba(255, 224, 102, 0.85);
      pointer-events: none;
      transform: translateZ(2px);
      animation: c25-ripple 0.34s ease-out forwards;
    }
    @keyframes c25-drop {
      0% { transform: translate3d(0, -14px, 54px) scale(1.14); opacity: 0.72; }
      65% { transform: translate3d(0, 0, 4px) scale(1.04, 0.96); opacity: 1; }
      84% { transform: translate3d(0, -1px, 9px) scale(0.98, 1.02); }
      100% { transform: translate3d(0, 0, 6px) scale(1); }
    }
    @keyframes c25-ripple {
      0% { transform: translateZ(2px) scale(0.75); opacity: 0.85; }
      100% { transform: translateZ(2px) scale(2.1); opacity: 0; }
    }
    @keyframes c25-pulse {
      0%, 100% { transform: translateZ(2px) scale(0.92); }
      50% { transform: translateZ(2px) scale(1.05); }
    }
    @keyframes c25-win-pulse {
      0%, 100% { transform: translateZ(6px) scale(1); }
      50% { transform: translateZ(10px) scale(1.06); }
    }
    @media (prefers-reduced-motion: reduce) {
      .c25-stone.drop, .c25-ripple, .c25-cell.hovered .c25-reticle, .c25-stone.win { animation: none !important; }
    }
  `;
  document.head.appendChild(style);
}

function buildBoardSVG() {
  const lines = [];
  for (let i = 0; i < SIZE; i++) {
    const p = (i + 1) * 100;
    const sw = (i === 0 || i === SIZE - 1) ? 4.5 : 2.8;
    lines.push(`<line x1="${p}" y1="100" x2="${p}" y2="1500" stroke="rgba(42,24,8,0.84)" stroke-width="${sw}"/>`);
    lines.push(`<line x1="100" y1="${p}" x2="1500" y2="${p}" stroke="rgba(42,24,8,0.84)" stroke-width="${sw}"/>`);
  }
  const stars = STAR_POINTS.map(([r, c]) =>
    `<circle cx="${(c + 1) * 100}" cy="${(r + 1) * 100}" r="9.5" fill="rgba(38,20,6,0.92)"/>`
  ).join('');
  const labels = [];
  for (let i = 0; i < SIZE; i++) {
    const p = (i + 1) * 100;
    const colCh = String.fromCharCode(65 + i);
    const rowNum = String(SIZE - i);
    labels.push(`<text x="${p}" y="52" text-anchor="middle" dominant-baseline="central" font-size="28" font-weight="600" fill="rgba(72,42,14,0.74)">${colCh}</text>`);
    labels.push(`<text x="${p}" y="1548" text-anchor="middle" dominant-baseline="central" font-size="28" font-weight="600" fill="rgba(72,42,14,0.74)">${colCh}</text>`);
    labels.push(`<text x="48" y="${p}" text-anchor="middle" dominant-baseline="central" font-size="28" font-weight="600" fill="rgba(72,42,14,0.74)">${rowNum}</text>`);
    labels.push(`<text x="1552" y="${p}" text-anchor="middle" dominant-baseline="central" font-size="28" font-weight="600" fill="rgba(72,42,14,0.74)">${rowNum}</text>`);
  }
  return `<svg class="c25-grid-svg" viewBox="0 0 1600 1600" aria-hidden="true">${lines.join('')}${stars}${labels.join('')}</svg>`;
}

export class Css25DGomokuRenderer {
  constructor() {
    this.kind = 'css25d';
    this.container = null;
    this.stageEl = null;
    this.context = {};

    this.cameraPreset = 'standard';
    this.legalDisplayMode = 'candidates';
    this.touchAimMode = true;
    this.renderMode = 'ondemand';
    this.reducedMotion = false;

    this.interactive = true;
    this.currentTurnColor = BLACK;
    this.boardState = null;
    this.legalActions = [];
    this.legalActionMap = new Map();
    this.cellEls = Array.from({ length: SIZE }, () => Array(SIZE).fill(null));
    this.stoneEls = Array.from({ length: SIZE }, () => Array(SIZE).fill(null));
    this.hoveredCell = null;
    this.lastMove = null;
    this.winLine = null;
    this.aimingPointerId = null;

    this.totalRenders = 0;
    this.renderTimestamps = [];
    this.disposed = false;
  }

  async mount(container, context = {}) {
    ensureStyles();
    this.container = container;
    this.context = context || {};
    const opt = this.context.options || {};

    this.cameraPreset = opt.cameraPreset || 'standard';
    this.legalDisplayMode = opt.legalDisplayMode || 'candidates';
    this.touchAimMode = opt.touchAimMode !== false;
    this.renderMode = opt.renderMode === 'continuous' ? 'continuous' : 'ondemand';
    this.reducedMotion = opt.reducedMotion ?? (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

    container.innerHTML = '';
    const stage = document.createElement('div');
    stage.className = 'c25-stage';
    stage.setAttribute('aria-label', 'CSS 2.5D 五目並べ盤面');

    const wrap = document.createElement('div');
    wrap.className = 'c25-board-wrap';

    const shadow = document.createElement('div');
    shadow.className = 'c25-table-shadow';
    wrap.appendChild(shadow);

    const surface = document.createElement('div');
    surface.className = 'c25-surface';
    surface.innerHTML = buildBoardSVG();

    const frontEdge = document.createElement('div');
    frontEdge.className = 'c25-front-edge';
    surface.appendChild(frontEdge);

    const plinthEdge = document.createElement('div');
    plinthEdge.className = 'c25-plinth-edge';
    surface.appendChild(plinthEdge);

    const cellsEl = document.createElement('div');
    cellsEl.className = 'c25-cells';

    for (let r = 0; r < SIZE; r++) {
      for (let c = 0; c < SIZE; c++) {
        const cell = document.createElement('div');
        cell.className = 'c25-cell';
        cell.dataset.r = String(r);
        cell.dataset.c = String(c);

        const legal = document.createElement('div');
        legal.className = 'c25-legal';
        cell.appendChild(legal);

        const reticle = document.createElement('div');
        reticle.className = 'c25-reticle';
        cell.appendChild(reticle);

        const ghost = document.createElement('div');
        ghost.className = 'c25-ghost black';
        cell.appendChild(ghost);

        cellsEl.appendChild(cell);
        this.cellEls[r][c] = cell;
      }
    }

    surface.appendChild(cellsEl);
    wrap.appendChild(surface);
    stage.appendChild(wrap);
    container.appendChild(stage);

    this.stageEl = stage;
    this._bindEvents(stage);
    this.resize();

    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(container);
  }

  _actionFromPoint(x, y) {
    const el = document.elementFromPoint(x, y);
    if (!el) return null;
    const cellEl = el.closest && el.closest('.c25-cell');
    if (!cellEl || !this.stageEl.contains(cellEl)) return null;
    return this.legalActionMap.get(`${cellEl.dataset.r},${cellEl.dataset.c}`) || null;
  }

  _bindEvents(stage) {
    const emitHover = (action) => {
      const changed = (this.hoveredCell?.r !== action?.r) || (this.hoveredCell?.c !== action?.c);
      if (!changed) return;
      this._setHoveredCell(action ? { r: action.r, c: action.c } : null);
      if (this.context.onHover) {
        this.context.onHover(action ? { label: coordLabel(action.r, action.c), action } : null);
      }
    };

    this._onPointerMove = (e) => {
      if (!this.interactive) return;
      if (e.pointerType === 'touch') {
        if (this.aimingPointerId !== e.pointerId || !this.touchAimMode) return;
        emitHover(this._actionFromPoint(e.clientX, e.clientY - 26));
        return;
      }
      emitHover(this._actionFromPoint(e.clientX, e.clientY));
    };

    this._onPointerDown = (e) => {
      if (!this.interactive) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      if (e.pointerType === 'touch' && this.touchAimMode) {
        this.aimingPointerId = e.pointerId;
        try { stage.setPointerCapture(e.pointerId); } catch (_) {}
        emitHover(this._actionFromPoint(e.clientX, e.clientY - 26));
      }
    };

    this._onPointerUp = (e) => {
      if (!this.interactive) return;
      if (e.pointerType === 'touch' && this.touchAimMode) {
        if (this.aimingPointerId !== e.pointerId) return;
        this.aimingPointerId = null;
        const action = this._actionFromPoint(e.clientX, e.clientY - 26);
        emitHover(null);
        if (action && this.context.onAction) this.context.onAction(action);
        return;
      }
      const action = this._actionFromPoint(e.clientX, e.clientY);
      if (action && this.context.onAction) this.context.onAction(action);
    };

    this._onPointerCancel = () => {
      this.aimingPointerId = null;
      emitHover(null);
    };

    stage.addEventListener('pointermove', this._onPointerMove);
    stage.addEventListener('pointerdown', this._onPointerDown);
    stage.addEventListener('pointerup', this._onPointerUp);
    stage.addEventListener('pointerleave', this._onPointerCancel);
    stage.addEventListener('pointercancel', this._onPointerCancel);
  }

  render(frame) {
    if (!frame || !frame.view || this.disposed) return;
    const { view, events = [], actions = [], result = null, meta = {} } = frame;

    this.boardState = view.board;
    this.currentTurnColor = view.turn || BLACK;
    this.lastMove = view.lastMove || null;
    this.winLine = (result && result.winLine) ? result.winLine : (view.winLine || null);

    const isSpectator = meta.role === 'spectator';
    this.legalActions = isSpectator ? [] : actions;
    this.legalActionMap.clear();
    for (const a of this.legalActions) {
      this.legalActionMap.set(`${a.r},${a.c}`, a);
    }

    this.interactive = !isSpectator && this.legalActions.length > 0;
    if (this.stageEl) this.stageEl.classList.toggle('disabled', !this.interactive);
    if (!this.interactive) this._setHoveredCell(null);

    const animatedKeys = new Set();
    if (!this.reducedMotion) {
      for (const ev of events) {
        if (ev.type === 'place') {
          animatedKeys.add(`${ev.r},${ev.c}`);
          this._placeAnimated(ev.r, ev.c, ev.color);
        }
      }
    }

    for (let r = 0; r < SIZE; r++) {
      for (let c = 0; c < SIZE; c++) {
        if (animatedKeys.has(`${r},${c}`)) continue;
        const val = this.boardState[r][c];
        const existing = this.stoneEls[r][c];
        if (val === EMPTY) {
          if (existing) { existing.remove(); this.stoneEls[r][c] = null; }
          continue;
        }
        const want = val === BLACK ? 'black' : 'white';
        if (existing && !existing.classList.contains(want)) {
          existing.remove();
          this.stoneEls[r][c] = null;
        }
        if (!this.stoneEls[r][c]) {
          const st = document.createElement('div');
          st.className = `c25-stone ${want}`;
          this.cellEls[r][c].appendChild(st);
          this.stoneEls[r][c] = st;
        }
      }
    }

    this._updateLegalClasses(view.candidateMoves || this.legalActions);
    this._applyLastMoveAndWin();

    const now = performance.now();
    this.totalRenders++;
    this.renderTimestamps.push(now);
    const cutoff = now - 1000;
    while (this.renderTimestamps.length && this.renderTimestamps[0] < cutoff) {
      this.renderTimestamps.shift();
    }
  }

  renderSpectator(publicView, events = []) {
    this.render({
      view: publicView,
      events,
      actions: [],
      result: publicView && publicView.result ? publicView.result : null,
      meta: { role: 'spectator' }
    });
  }

  _placeAnimated(r, c, color) {
    const existing = this.stoneEls[r][c];
    if (existing) { existing.remove(); this.stoneEls[r][c] = null; }
    const cellEl = this.cellEls[r][c];
    const st = document.createElement('div');
    st.className = `c25-stone ${color === BLACK ? 'black' : 'white'} drop`;
    cellEl.appendChild(st);
    this.stoneEls[r][c] = st;

    const ripple = document.createElement('div');
    ripple.className = 'c25-ripple';
    cellEl.appendChild(ripple);
    setTimeout(() => ripple.remove(), 380);
  }

  _updateLegalClasses(candidateList) {
    this.lastLegalDisplaySource = candidateList;
    const list = this.legalDisplayMode === 'all' ? this.legalActions : (candidateList || this.legalActions);
    const set = new Set((this.interactive && this.legalDisplayMode !== 'none' ? list : []).map(m => m.r * SIZE + m.c));
    for (let r = 0; r < SIZE; r++) {
      for (let c = 0; c < SIZE; c++) {
        const el = this.cellEls[r][c];
        const hit = set.has(r * SIZE + c);
        el.classList.toggle('legal-all', hit && this.legalDisplayMode === 'all');
        el.classList.toggle('legal-cand', hit && this.legalDisplayMode === 'candidates');
      }
    }
  }

  _setHoveredCell(cell) {
    if (this.hoveredCell) {
      const prev = this.cellEls[this.hoveredCell.r][this.hoveredCell.c];
      if (prev) prev.classList.remove('hovered');
    }
    this.hoveredCell = cell;
    if (cell && this.interactive) {
      const el = this.cellEls[cell.r][cell.c];
      if (el) {
        const ghost = el.querySelector('.c25-ghost');
        if (ghost) ghost.className = 'c25-ghost ' + (this.currentTurnColor === BLACK ? 'black' : 'white');
        el.classList.add('hovered');
      }
    }
  }

  _applyLastMoveAndWin() {
    const winSet = new Set((this.winLine || []).map(([r, c]) => r * SIZE + c));
    for (let r = 0; r < SIZE; r++) {
      for (let c = 0; c < SIZE; c++) {
        const st = this.stoneEls[r][c];
        if (!st) continue;
        st.classList.toggle('last-move', !!(this.lastMove && this.lastMove.r === r && this.lastMove.c === c));
        st.classList.toggle('win', winSet.has(r * SIZE + c));
      }
    }
  }

  setOptions(partial = {}) {
    if (partial.cameraPreset && CAMERA_PRESETS[partial.cameraPreset]) {
      this.cameraPreset = partial.cameraPreset;
      this.resize();
    }
    if (partial.legalDisplayMode !== undefined) {
      this.legalDisplayMode = partial.legalDisplayMode;
      this._updateLegalClasses(this.lastLegalDisplaySource || this.legalActions);
    }
    if (partial.touchAimMode !== undefined) this.touchAimMode = !!partial.touchAimMode;
    if (partial.reducedMotion !== undefined) this.reducedMotion = !!partial.reducedMotion;
    if (partial.renderMode !== undefined) this.renderMode = partial.renderMode;
  }

  setVisible(visible) {
    if (this.stageEl) this.stageEl.style.display = visible ? 'flex' : 'none';
  }

  resize(explicitRect) {
    if (!this.container || !this.stageEl || this.disposed) return;
    const rect = explicitRect || this.container.getBoundingClientRect();
    const w = Math.max(240, rect.width);
    const h = Math.max(240, rect.height);
    const preset = CAMERA_PRESETS[this.cameraPreset] || CAMERA_PRESETS.standard;

    const tiltRad = (preset.cssTiltDeg * Math.PI) / 180;
    const maxByWidth = w * (preset.cssTiltDeg >= 40 ? 0.80 : 0.84);
    const projHFactor = Math.cos(tiltRad) + 0.14;
    const maxByHeight = (h * 0.86) / Math.max(0.55, projHFactor);
    const boardSize = Math.max(210, Math.floor(Math.min(maxByWidth, maxByHeight)));
    const depthPx = Math.max(12, Math.round(boardSize * 0.052));
    const persp = Math.round(boardSize * (preset.cssPerspective / 460));

    this.stageEl.style.setProperty('--c25-size', `${boardSize}px`);
    this.stageEl.style.setProperty('--c25-depth', `${depthPx}px`);
    this.stageEl.style.setProperty('--c25-tilt', `${preset.cssTiltDeg}deg`);
    this.stageEl.style.setProperty('--c25-persp', `${persp}px`);
    this.stageEl.style.setProperty('--c25-offset-y', `${Math.round(-depthPx * 0.45)}px`);
  }

  getMetrics() {
    const now = performance.now();
    const cutoff = now - 1000;
    while (this.renderTimestamps.length && this.renderTimestamps[0] < cutoff) {
      this.renderTimestamps.shift();
    }
    const rect = this.container ? this.container.getBoundingClientRect() : { width: 0, height: 0 };
    return {
      engine: 'CSS 2.5D (代替DOM)',
      engineKind: 'css25d',
      renderMode: 'ondemand',
      fps: 0,
      rendersPerSec: this.renderTimestamps.length,
      totalRenders: this.totalRenders,
      avgFrameMs: 0,
      p95FrameMs: 0,
      drawCalls: 'DOM合成',
      triangles: '—',
      domNodes: this.container ? this.container.querySelectorAll('*').length : 0,
      dpr: Number((window.devicePixelRatio || 1).toFixed(2)),
      viewport: `${Math.round(rect.width)}×${Math.round(rect.height)}`,
      instancedPieces: false,
      preserveDrawingBuffer: true
    };
  }

  dispose() {
    this.disposed = true;
    if (this.resizeObserver) this.resizeObserver.disconnect();
    if (this.stageEl) {
      this.stageEl.removeEventListener('pointermove', this._onPointerMove);
      this.stageEl.removeEventListener('pointerdown', this._onPointerDown);
      this.stageEl.removeEventListener('pointerup', this._onPointerUp);
      this.stageEl.removeEventListener('pointerleave', this._onPointerCancel);
      this.stageEl.removeEventListener('pointercancel', this._onPointerCancel);
    }
    if (this.container) this.container.innerHTML = '';
  }
}
