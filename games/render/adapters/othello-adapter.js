// =====================================================================
//  オセロ 共通描画アダプタ（既存 games/othello/view-3d.js 互換 + CSS 2.5D 代替）
//  - 既存の games/othello/*（Claude Code 実装）には一切手を加えず、
//    games/core/session.js と同じ show({ view, events, actions }) / onAction / onLost
//    契約へそのまま接続できる互換ラッパー createOthelloCompatView() を提供。
// =====================================================================

import { ThreeStage } from '../three-stage.js';
import { createRendererManager } from '../renderer-manager.js';
import { Trajectories } from '../animator.js';
import { createWoodenBoard } from '../objects/wood-board.js';
import { createOthelloDiscAssets, createOthelloDiscMesh } from '../objects/stones.js';
import { ensureCss25dKitStyles, applyCss25dStageLayout } from '../objects/css25d-kit.js';

const EMPTY = 0, BLACK = 1, WHITE = 2;
const cellX = c => c - 3.5;
const cellZ = r => r - 3.5;
const coordLabel = (r, c) => `${String.fromCharCode(65 + c)}${r + 1}`;

export class OthelloThreeAdapter {
  constructor() {
    this.kind = 'three';
    this.stage = new ThreeStage({ bounds: { halfX: 4.5, halfZ: 4.5, minY: -0.9, maxY: 0.7, margin: 0.9 } });
    this.context = {};
    this.touchAimMode = true;
    this.interactive = false;
    this.actions = [];
    this.discs = Array.from({ length: 8 }, () => Array(8).fill(null));
    this.hintMeshes = [];
    this.hoveredAction = null;
    this.aimPointerId = null;
  }

  async mount(container, context = {}) {
    this.context = context;
    const opt = context.options || {};
    this.touchAimMode = opt.touchAimMode !== false;

    await this.stage.mount(container, {
      ...opt,
      onContextLost: (reason) => {
        if (context.onStatusChange) context.onStatusChange({ engine: 'three', state: 'context-lost', reason });
      }
    });
    if (this.stage.disposed) return;

    const { THREE, scene, tracker, qualityConfig } = this.stage;
    const board = tracker.track(createWoodenBoard(THREE, {
      style: 'othello', width: 8, depth: 8, thickness: 0.65,
      textureSize: qualityConfig.textureSize, withFeet: false
    }));
    scene.add(board);

    this.discAssets = createOthelloDiscAssets(THREE, { qualityConfig });
    tracker.track([
      this.discAssets.topGeo, this.discAssets.bottomGeo,
      this.discAssets.blackMaterial, this.discAssets.whiteMaterial
    ]);

    this.discGroup = new THREE.Group();
    scene.add(this.discGroup);

    this.hintGeo = tracker.track(new THREE.CircleGeometry(0.17, 24).rotateX(-Math.PI / 2));
    this.hintMat = tracker.track(new THREE.MeshBasicMaterial({ color: 0xffe066, transparent: true, opacity: 0.75, depthWrite: false }));
    this.hintGroup = new THREE.Group();
    scene.add(this.hintGroup);

    this.raycaster = new THREE.Raycaster();
    this.plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    this.ndc = new THREE.Vector2();
    this.hit = new THREE.Vector3();

    this._bindEvents(this.stage.renderer.domElement);
    this.stage.requestRender();
  }

  _bindEvents(canvas) {
    const pick = (e, offsetPx = 0) => {
      const rect = canvas.getBoundingClientRect();
      if (!rect.width || !rect.height) return null;
      this.ndc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      this.ndc.y = -(((e.clientY - offsetPx) - rect.top) / rect.height) * 2 + 1;
      this.raycaster.setFromCamera(this.ndc, this.stage.camera);
      if (!this.raycaster.ray.intersectPlane(this.plane, this.hit)) return null;
      const r = Math.floor(this.hit.z + 4);
      const c = Math.floor(this.hit.x + 4);
      return this.actions.find(a => a.r === r && a.c === c) || null;
    };

    const setHover = (action) => {
      if (action === this.hoveredAction) return;
      this.hoveredAction = action;
      canvas.style.cursor = action ? 'pointer' : 'default';
      this.hintMeshes.forEach((m, i) => m.scale.setScalar(this.actions[i] === action ? 1.65 : 1));
      if (this.context.onHover) this.context.onHover(action ? { label: coordLabel(action.r, action.c), action } : null);
      this.stage.requestRender();
    };

    this._onMove = (e) => {
      if (!this.interactive) return;
      if (e.pointerType === 'touch') {
        if (this.aimPointerId !== e.pointerId || !this.touchAimMode) return;
        setHover(pick(e, 26));
        return;
      }
      setHover(pick(e, 0));
    };
    this._onDown = (e) => {
      if (!this.interactive) return;
      if (e.pointerType === 'touch' && this.touchAimMode) {
        this.aimPointerId = e.pointerId;
        try { canvas.setPointerCapture(e.pointerId); } catch (_) {}
        setHover(pick(e, 26));
      }
    };
    this._onUp = (e) => {
      if (!this.interactive) return;
      if (e.pointerType === 'touch' && this.touchAimMode) {
        if (this.aimPointerId !== e.pointerId) return;
        this.aimPointerId = null;
        const a = pick(e, 26);
        setHover(null);
        if (a && this.context.onAction) this.context.onAction(a);
        return;
      }
      const a = pick(e, 0);
      if (a && this.context.onAction) this.context.onAction(a);
    };
    this._onCancel = () => { this.aimPointerId = null; setHover(null); };

    canvas.addEventListener('pointermove', this._onMove);
    canvas.addEventListener('pointerdown', this._onDown);
    canvas.addEventListener('pointerup', this._onUp);
    canvas.addEventListener('pointerleave', this._onCancel);
    canvas.addEventListener('pointercancel', this._onCancel);
  }

  render(frame) {
    if (!frame || !frame.view || this.stage.disposed) return;
    const { view, events = [], actions = [], meta = {} } = frame;
    const { THREE, animations } = this.stage;
    const isSpec = meta.role === 'spectator';

    this.actions = isSpec ? [] : actions;
    this.interactive = !isSpec && this.actions.length > 0;
    animations.finishAll();

    // 盤面の同期
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const val = view.board[r][c];
        const ex = this.discs[r][c];
        if (val === EMPTY) {
          if (ex) { this.discGroup.remove(ex); this.discs[r][c] = null; }
          continue;
        }
        const face = val === BLACK ? 'black' : 'white';
        if (!ex) {
          const mesh = createOthelloDiscMesh(THREE, this.discAssets, face);
          mesh.position.set(cellX(c), this.discAssets.restY, cellZ(r));
          this.discGroup.add(mesh);
          this.discs[r][c] = mesh;
        } else {
          ex.userData.face = face;
          ex.position.set(cellX(c), this.discAssets.restY, cellZ(r));
          ex.quaternion.setFromAxisAngle(new THREE.Vector3(1, 0, 0), val === BLACK ? 0 : Math.PI);
        }
      }
    }

    // 共通アニメーション（配置＋波状反転）
    const place = events.find(e => e.type === 'place');
    const flip = events.find(e => e.type === 'flip');
    if (place && this.discs[place.r][place.c]) {
      const placedMesh = this.discs[place.r][place.c];
      animations.enqueue({
        durationMs: 250,
        onUpdate: (t) => {
          const p = Trajectories.piecePlace(t, { dropHeight: 1.5, restY: this.discAssets.restY });
          placedMesh.position.y = p.y;
        }
      });

      if (flip && Array.isArray(flip.cells)) {
        for (const [fr, fc] of flip.cells) {
          const disc = this.discs[fr][fc];
          if (!disc) continue;
          const dr = fr - place.r;
          const dc = fc - place.c;
          const dist = Math.max(Math.abs(dr), Math.abs(dc));
          const axis = new THREE.Vector3(dr || 1, 0, -dc).normalize();
          const endQuat = disc.quaternion.clone();
          const rotQuat = new THREE.Quaternion();

          animations.enqueue({
            delayMs: 240 + (dist - 1) * 55,
            durationMs: 340,
            onUpdate: (t) => {
              const s = Trajectories.stoneFlip(t, { restY: this.discAssets.restY, liftHeight: 0.78, fromAngle: -Math.PI, toAngle: 0 });
              disc.quaternion.copy(endQuat).premultiply(rotQuat.setFromAxisAngle(axis, s.angle));
              disc.position.y = s.y;
            }
          });
        }
      }
    }

    // 合法手ドット
    this.hintGroup.clear();
    this.hintMeshes = this.actions.map(({ r, c }) => {
      const m = new THREE.Mesh(this.hintGeo, this.hintMat);
      m.position.set(cellX(c), 0.015, cellZ(r));
      this.hintGroup.add(m);
      return m;
    });
    this.hoveredAction = null;
    this.stage.requestRender();
  }

  renderSpectator(publicView, events = []) {
    this.render({ view: publicView, events, actions: [], result: publicView.result || null, meta: { role: 'spectator' } });
  }

  setOptions(partial = {}) {
    if (partial.cameraPreset) this.stage.setCameraPreset(partial.cameraPreset);
    if (partial.quality) this.stage.setQuality(partial.quality);
    if (partial.renderMode) this.stage.setRenderMode(partial.renderMode);
    if (partial.animationSpeed !== undefined) this.stage.setAnimationSpeed(partial.animationSpeed);
    if (partial.reducedMotion !== undefined) this.stage.setReducedMotion(partial.reducedMotion);
    if (partial.touchAimMode !== undefined) this.touchAimMode = !!partial.touchAimMode;
  }

  resize(rect) { this.stage.resize(rect); }
  setVisible(v) { this.stage.setVisible(v); }
  simulateContextLost() { this.stage.simulateContextLost(); }
  getMetrics() { return this.stage.getMetrics('Three.js 3D (Othello)'); }

  dispose() {
    if (this.stage.renderer && this.stage.renderer.domElement) {
      const c = this.stage.renderer.domElement;
      c.removeEventListener('pointermove', this._onMove);
      c.removeEventListener('pointerdown', this._onDown);
      c.removeEventListener('pointerup', this._onUp);
      c.removeEventListener('pointerleave', this._onCancel);
      c.removeEventListener('pointercancel', this._onCancel);
    }
    this.stage.dispose();
  }
}

// ---------- CSS 2.5D 代替実装（オセロ） ----------

export class OthelloCss25dAdapter {
  constructor() {
    this.kind = 'css25d';
    this.container = null;
    this.stageEl = null;
    this.context = {};
    this.cameraPreset = 'standard';
    this.quality = 'medium';
    this.animationSpeed = 1;
    this.actions = [];
    this.cells = Array.from({ length: 8 }, () => Array(8).fill(null));
    this.discs = Array.from({ length: 8 }, () => Array(8).fill(null));
    this.totalRenders = 0;
  }

  async mount(container, context = {}) {
    ensureCss25dKitStyles();
    this.container = container;
    this.context = context;
    const opt = context.options || {};
    this.cameraPreset = opt.cameraPreset || 'standard';
    this.quality = opt.quality || 'medium';
    this.animationSpeed = opt.animationSpeed ?? 1;

    container.innerHTML = '';
    const stage = document.createElement('div');
    stage.className = `gh25-stage${this.quality === 'low' ? ' low-quality' : ''}`;
    stage.innerHTML = `
      <div class="gh25-board-wrap">
        <div class="gh25-shadow"></div>
        <div class="gh25-surface othello">
          <div class="gh25-front-edge"></div>
          <div class="gh25-oth-grid" style="position:absolute;inset:0;display:grid;grid-template-columns:repeat(8,1fr);grid-template-rows:repeat(8,1fr);transform-style:preserve-3d;"></div>
        </div>
      </div>
    `;
    const grid = stage.querySelector('.gh25-oth-grid');
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const cell = document.createElement('div');
        cell.style.cssText = 'position:relative;border:1px solid rgba(5,36,18,0.72);display:flex;align-items:center;justify-content:center;cursor:pointer;transform-style:preserve-3d;';
        cell.addEventListener('click', () => {
          const a = this.actions.find(x => x.r === r && x.c === c);
          if (a && this.context.onAction) this.context.onAction(a);
        });
        grid.appendChild(cell);
        this.cells[r][c] = cell;
      }
    }
    container.appendChild(stage);
    this.stageEl = stage;
    this.resize();
    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(container);
  }

  render(frame) {
    if (!frame || !frame.view || !this.stageEl) return;
    const { view, events = [], actions = [], meta = {} } = frame;
    const isSpec = meta.role === 'spectator';
    this.actions = isSpec ? [] : actions;

    const flipEv = events.find(e => e.type === 'flip');
    const flippedSet = new Set((flipEv && flipEv.cells ? flipEv.cells : []).map(([r, c]) => `${r},${c}`));
    const placeEv = events.find(e => e.type === 'place');
    const durDrop = this.animationSpeed > 0 ? Math.round(250 / this.animationSpeed) : 0;
    const durFlip = this.animationSpeed > 0 ? Math.round(340 / this.animationSpeed) : 0;

    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const val = view.board[r][c];
        const ex = this.discs[r][c];
        if (val === EMPTY) {
          if (ex) { ex.remove(); this.discs[r][c] = null; }
          continue;
        }
        const cls = val === BLACK ? 'black' : 'white';
        const isPlaced = placeEv && placeEv.r === r && placeEv.c === c;
        const isFlipped = flippedSet.has(`${r},${c}`);
        if (!ex) {
          const el = document.createElement('div');
          el.className = `gh25-stone ${cls}${isPlaced && durDrop > 0 ? ' drop' : ''}`;
          el.style.setProperty('--gh25-dur', `${durDrop}ms`);
          this.cells[r][c].appendChild(el);
          this.discs[r][c] = el;
        } else {
          ex.className = `gh25-stone ${cls}`;
          if (isFlipped && durFlip > 0) {
            void ex.offsetWidth;
            ex.style.setProperty('--gh25-dur', `${durFlip}ms`);
            ex.classList.add('flip');
          }
        }
      }
    }

    this.stageEl.querySelectorAll('.gh25-oth-hint').forEach(el => el.remove());
    for (const { r, c } of this.actions) {
      const dot = document.createElement('div');
      dot.className = 'gh25-oth-hint';
      dot.style.cssText = 'position:absolute;width:28%;height:28%;border-radius:50%;background:rgba(255,224,102,0.78);pointer-events:none;transform:translateZ(2px);';
      this.cells[r][c].appendChild(dot);
    }
    this.totalRenders++;
  }

  renderSpectator(publicView, events = []) {
    this.render({ view: publicView, events, actions: [], result: publicView.result || null, meta: { role: 'spectator' } });
  }

  setOptions(partial = {}) {
    if (partial.cameraPreset) { this.cameraPreset = partial.cameraPreset; this.resize(); }
    if (partial.quality) {
      this.quality = partial.quality;
      if (this.stageEl) this.stageEl.classList.toggle('low-quality', this.quality === 'low');
    }
    if (partial.animationSpeed !== undefined) this.animationSpeed = partial.animationSpeed;
  }

  resize() { if (this.stageEl && this.container) applyCss25dStageLayout(this.stageEl, this.container, this.cameraPreset, 1); }
  setVisible(v) { if (this.stageEl) this.stageEl.style.display = v ? 'flex' : 'none'; }
  getMetrics() {
    const r = this.container ? this.container.getBoundingClientRect() : { width: 0, height: 0 };
    return {
      engine: 'CSS 2.5D (Othello)', engineKind: 'css25d', quality: this.quality, renderMode: 'ondemand',
      animationSpeed: this.animationSpeed, fps: 0, rendersPerSec: 0, totalRenders: this.totalRenders,
      avgFrameMs: 0, p95FrameMs: 0, drawCalls: 'DOM合成', triangles: '—',
      domNodes: this.container ? this.container.querySelectorAll('*').length : 0,
      trackedResources: 0, dpr: window.devicePixelRatio || 1,
      viewport: `${Math.round(r.width)}×${Math.round(r.height)}`, preserveDrawingBuffer: false
    };
  }
  dispose() {
    if (this.ro) this.ro.disconnect();
    if (this.container) this.container.innerHTML = '';
  }
}

/**
 * 既存 games/othello/view-3d.js & games/core/session.js と完全互換なアダプタを生成。
 * 既存オセロのコードを変更せずに、共通描画基盤（Three.js + CSS 2.5D自動フォールバック）を接続可能。
 * @param {{ container: HTMLElement, onAction?: function(*): void, onLost?: function(string): void, preferred?: 'three'|'css25d', options?: import('../types.js').RenderOptions, onStatusChange?: function(*): void }} cfg
 */
export async function createOthelloCompatView({ container, onAction, onLost, preferred = 'three', options = {}, onStatusChange }) {
  const manager = await createRendererManager({
    preferred,
    createThree: () => new OthelloThreeAdapter(),
    createCss25d: () => new OthelloCss25dAdapter(),
    container,
    context: {
      options,
      onAction,
      onStatusChange: (ev) => {
        if (ev.state === 'fallback' && onLost) onLost(ev.reason || 'fallback');
        if (onStatusChange) onStatusChange(ev);
      }
    }
  });

  return {
    // 既存 games/othello/view-3d.js / view-dom.js と同一メソッド
    show(update) { manager.render(update); },
    setVisible(v) { manager.setVisible(v); },
    // 共通描画基盤の拡張操作
    render: (f) => manager.render(f),
    renderSpectator: (v, e) => manager.renderSpectator(v, e),
    switchEngine: (k, o) => manager.switchEngine(k, o),
    setOptions: (p) => manager.setOptions(p),
    setQuality: (q) => manager.setQuality(q),
    setAnimationSpeed: (s) => manager.setAnimationSpeed(s),
    simulateCdnBlockedFallback: () => manager.simulateCdnBlockedFallback(),
    simulateContextLost: () => manager.simulateContextLost(),
    getMetrics: () => manager.getMetrics(),
    get kind() { return manager.kind; },
    dispose: () => manager.dispose()
  };
}
