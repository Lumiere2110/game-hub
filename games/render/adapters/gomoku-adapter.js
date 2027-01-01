// =====================================================================
//  五目並べ 共通描画アダプタ（Three.js 主 / CSS 2.5D 代替）
//  - games/render/ の ThreeStage + createWoodenBoard + createGoStoneAssets + InstancedMesh を利用
// =====================================================================

import { ThreeStage } from '../three-stage.js';
import { createRendererManager } from '../renderer-manager.js';
import { Trajectories } from '../animator.js';
import { createWoodenBoard } from '../objects/wood-board.js';
import { createGoStoneAssets, createGoStoneMesh } from '../objects/stones.js';
import { ensureCss25dKitStyles, applyCss25dStageLayout } from '../objects/css25d-kit.js';

const SIZE = 15;
const HALF = (SIZE - 1) / 2;
const EMPTY = 0, BLACK = 1, WHITE = 2;
const STAR_POINTS = [[3,3],[3,7],[3,11],[7,3],[7,7],[7,11],[11,3],[11,7],[11,11]];

const rcToXZ = (r, c) => ({ x: c - HALF, z: r - HALF });
const coordLabel = (r, c) => `${String.fromCharCode(65 + c)}${SIZE - r}`;

export class GomokuThreeAdapter {
  constructor() {
    this.kind = 'three';
    this.stage = new ThreeStage({ bounds: { halfX: 8.6, halfZ: 8.6, minY: -1.7, maxY: 0.6, margin: 0.9 } });
    this.context = {};
    this.legalDisplayMode = 'candidates';
    this.touchAimMode = true;
    this.instancedPieces = true;
    this.interactive = false;
    this.board = null;
    this.turn = BLACK;
    this.lastMove = null;
    this.winLine = null;
    this.actions = [];
    this.actionMap = new Map();
    this.animatingKeys = new Set();
    this.hoveredCell = null;
    this.aimPointerId = null;
  }

  async mount(container, context = {}) {
    this.context = context;
    const opt = context.options || {};
    this.legalDisplayMode = opt.legalDisplayMode || 'candidates';
    this.touchAimMode = opt.touchAimMode !== false;
    this.instancedPieces = opt.instancedPieces !== false;

    await this.stage.mount(container, {
      ...opt,
      onContextLost: (reason) => {
        if (context.onStatusChange) context.onStatusChange({ engine: 'three', state: 'context-lost', reason });
      }
    });
    if (this.stage.disposed) return;

    const { THREE, scene, tracker, qualityConfig } = this.stage;
    const boardMesh = tracker.track(createWoodenBoard(THREE, {
      style: 'go', width: 16, depth: 16, thickness: 1.1, gridSize: SIZE, starPoints: STAR_POINTS,
      textureSize: qualityConfig.textureSize
    }));
    scene.add(boardMesh);

    this.stoneAssets = createGoStoneAssets(THREE, { qualityConfig });
    tracker.track([
      this.stoneAssets.geometry, this.stoneAssets.contactGeometry, this.stoneAssets.contactTexture,
      this.stoneAssets.contactMaterial, this.stoneAssets.blackMaterial, this.stoneAssets.whiteMaterial,
      this.stoneAssets.ghostBlackMaterial, this.stoneAssets.ghostWhiteMaterial
    ]);

    const max = SIZE * SIZE;
    this.instBlack = new THREE.InstancedMesh(this.stoneAssets.geometry, this.stoneAssets.blackMaterial, max);
    this.instBlack.castShadow = this.instBlack.receiveShadow = true;
    this.instBlack.count = 0; this.instBlack.frustumCulled = false;
    scene.add(this.instBlack);

    this.instWhite = new THREE.InstancedMesh(this.stoneAssets.geometry, this.stoneAssets.whiteMaterial, max);
    this.instWhite.castShadow = this.instWhite.receiveShadow = true;
    this.instWhite.count = 0; this.instWhite.frustumCulled = false;
    scene.add(this.instWhite);

    this.instShadows = new THREE.InstancedMesh(this.stoneAssets.contactGeometry, this.stoneAssets.contactMaterial, max);
    this.instShadows.count = 0; this.instShadows.frustumCulled = false;
    scene.add(this.instShadows);

    this.animGroup = new THREE.Group();
    scene.add(this.animGroup);

    const legalGeo = tracker.track(new THREE.RingGeometry(0.11, 0.19, 20).rotateX(-Math.PI / 2));
    this.legalMat = tracker.track(new THREE.MeshBasicMaterial({ color: 0x6ee7c0, transparent: true, opacity: 0.62, depthWrite: false }));
    this.legalInst = new THREE.InstancedMesh(legalGeo, this.legalMat, max);
    this.legalInst.count = 0; this.legalInst.position.y = 0.012; this.legalInst.frustumCulled = false;
    scene.add(this.legalInst);

    this.ghostMesh = new THREE.Mesh(this.stoneAssets.geometry, this.stoneAssets.ghostBlackMaterial);
    this.ghostMesh.visible = false;
    scene.add(this.ghostMesh);

    const retGeo = tracker.track(new THREE.RingGeometry(0.28, 0.44, 28).rotateX(-Math.PI / 2));
    const retMat = tracker.track(new THREE.MeshBasicMaterial({ color: 0x6ea8ff, transparent: true, opacity: 0.9, depthWrite: false }));
    this.reticleMesh = new THREE.Mesh(retGeo, retMat);
    this.reticleMesh.position.y = 0.015; this.reticleMesh.visible = false;
    scene.add(this.reticleMesh);

    const lastGeo = tracker.track(new THREE.RingGeometry(0.14, 0.22, 24).rotateX(-Math.PI / 2));
    const lastMat = tracker.track(new THREE.MeshBasicMaterial({ color: 0xffe066, transparent: true, opacity: 0.95, depthWrite: false }));
    this.lastMoveMesh = new THREE.Mesh(lastGeo, lastMat);
    this.lastMoveMesh.visible = false;
    scene.add(this.lastMoveMesh);

    this.winGeo = tracker.track(new THREE.RingGeometry(0.42, 0.58, 28).rotateX(-Math.PI / 2));
    this.winMat = tracker.track(new THREE.MeshBasicMaterial({ color: 0xffe066, transparent: true, opacity: 0.92, depthWrite: false }));
    this.winGroup = new THREE.Group();
    scene.add(this.winGroup);

    this.rippleGeo = tracker.track(new THREE.RingGeometry(0.32, 0.44, 24).rotateX(-Math.PI / 2));
    this.invalidMat = tracker.track(new THREE.MeshBasicMaterial({ color: 0xff5a6e, transparent: true, opacity: 0, depthWrite: false }));
    this.invalidMesh = new THREE.Mesh(this.rippleGeo, this.invalidMat);
    this.invalidMesh.position.y = 0.025;
    this.invalidMesh.visible = false;
    scene.add(this.invalidMesh);
    this.dummy = new THREE.Object3D();
    this.raycaster = new THREE.Raycaster();
    this.plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    this.ndc = new THREE.Vector2();
    this.hit = new THREE.Vector3();

    this._bindEvents(this.stage.renderer.domElement);
    this.stage.requestRender();
  }

  _bindEvents(canvas) {
    const pick = (e, touchOffsetPx = 0) => {
      const rect = canvas.getBoundingClientRect();
      if (!rect.width || !rect.height) return null;
      this.ndc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      this.ndc.y = -(((e.clientY - touchOffsetPx) - rect.top) / rect.height) * 2 + 1;
      this.raycaster.setFromCamera(this.ndc, this.stage.camera);
      if (!this.raycaster.ray.intersectPlane(this.plane, this.hit)) return null;
      const c = Math.round(this.hit.x + HALF);
      const r = Math.round(this.hit.z + HALF);
      if (r < 0 || r >= SIZE || c < 0 || c >= SIZE) return null;
      if (Math.abs(this.hit.x - (c - HALF)) > 0.56 || Math.abs(this.hit.z - (r - HALF)) > 0.56) return null;
      return { r, c, action: this.actionMap.get(`${r},${c}`) || null };
    };

    const setHover = (picked) => {
      const action = picked && picked.action ? picked.action : null;
      const changed = (this.hoveredCell?.r !== action?.r) || (this.hoveredCell?.c !== action?.c);
      if (!changed) return;
      this.hoveredCell = action ? { r: action.r, c: action.c } : null;
      if (!action || !this.interactive) {
        this.ghostMesh.visible = false;
        this.reticleMesh.visible = false;
      } else {
        const { x, z } = rcToXZ(action.r, action.c);
        this.ghostMesh.material = this.turn === BLACK ? this.stoneAssets.ghostBlackMaterial : this.stoneAssets.ghostWhiteMaterial;
        this.ghostMesh.position.set(x, this.stoneAssets.restY + 0.12, z);
        this.ghostMesh.visible = true;
        this.reticleMesh.position.set(x, 0.016, z);
        this.reticleMesh.visible = true;
      }
      if (this.context.onHover) {
        this.context.onHover(action ? { label: coordLabel(action.r, action.c), action } : null);
      }
      this.stage.requestRender();
    };

    this._onMove = (e) => {
      if (!this.interactive) return;
      if (e.pointerType === 'touch') {
        if (this.aimPointerId !== e.pointerId || !this.touchAimMode) return;
        setHover(pick(e, 28));
        return;
      }
      setHover(pick(e, 0));
    };
    this._onDown = (e) => {
      if (!this.interactive) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      if (e.pointerType === 'touch' && this.touchAimMode) {
        this.aimPointerId = e.pointerId;
        try { canvas.setPointerCapture(e.pointerId); } catch (_) {}
        setHover(pick(e, 28));
      }
    };
    this._onUp = (e) => {
      if (!this.interactive) return;
      if (e.pointerType === 'touch' && this.touchAimMode) {
        if (this.aimPointerId !== e.pointerId) return;
        this.aimPointerId = null;
        const p = pick(e, 28);
        setHover(null);
        if (p && p.action && this.context.onAction) this.context.onAction(p.action);
        else if (p && !p.action) this._playInvalidFeedback(p.r, p.c);
        return;
      }
      const p = pick(e, 0);
      if (p && p.action && this.context.onAction) this.context.onAction(p.action);
      else if (p && !p.action) this._playInvalidFeedback(p.r, p.c);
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
    const { view, events = [], actions = [], result = null, meta = {} } = frame;
    const isSpec = meta.role === 'spectator';

    this.board = view.board;
    this.turn = view.turn || BLACK;
    this.lastMove = view.lastMove || null;
    this.winLine = (result && result.winLine) || view.winLine || null;
    this.actions = isSpec ? [] : actions;
    this.actionMap.clear();
    for (const a of this.actions) this.actionMap.set(`${a.r},${a.c}`, a);
    this.interactive = !isSpec && this.actions.length > 0;
    if (this.stage.renderer) this.stage.renderer.domElement.style.cursor = this.interactive ? 'pointer' : 'default';
    if (!this.interactive) { this.ghostMesh.visible = false; this.reticleMesh.visible = false; }

    for (const ev of events) {
      if (ev.type === 'place') this._animateDrop(ev.r, ev.c, ev.color);
    }

    this._syncInstances();
    this._syncLegal(view.candidateMoves || this.actions);
    this._syncLastAndWin();
    this.stage.requestRender();
  }

  renderSpectator(publicView, events = []) {
    this.render({ view: publicView, events, actions: [], result: publicView.result || null, meta: { role: 'spectator' } });
  }

  _animateDrop(r, c, color) {
    const { THREE, animations, qualityConfig } = this.stage;
    const key = `${r},${c}`;
    this.animatingKeys.add(key);

    const g = createGoStoneMesh(THREE, this.stoneAssets, color === BLACK ? 'black' : 'white');
    const { x, z } = rcToXZ(r, c);
    g.position.set(x, 0, z);
    this.animGroup.add(g);
    let rippled = false;

    animations.enqueue({
      durationMs: 260,
      onUpdate: (t) => {
        const p = Trajectories.piecePlace(t, { dropHeight: 2.5, restY: this.stoneAssets.restY });
        g.userData.stoneMesh.position.y = p.y;
        g.userData.stoneMesh.scale.set(p.scaleXZ, p.scaleY, p.scaleXZ);
        const cs = t < 0.65 ? 0.25 + 0.75 * (t / 0.65) : 1;
        g.userData.contactMesh.scale.set(cs, cs, cs);
        if (p.impact && !rippled && qualityConfig.enableRipples) {
          rippled = true;
          this._spawnRipple(x, z);
        }
      },
      onComplete: () => {
        this.animGroup.remove(g);
        this.animatingKeys.delete(key);
        this._syncInstances();
      }
    });
  }

  _playInvalidFeedback(r, c) {
    if (!this.invalidMesh) return;
    const { x, z } = rcToXZ(r, c);
    this.invalidMesh.visible = true;
    this.stage.animations.enqueue({
      durationMs: 280,
      onUpdate: (t) => {
        const fb = Trajectories.feedbackInvalid(t);
        this.invalidMesh.position.set(x + fb.offsetX, 0.028, z);
        this.invalidMat.opacity = fb.flashOpacity;
      },
      onComplete: () => {
        this.invalidMesh.visible = false;
        this.invalidMat.opacity = 0;
      }
    });
    this.stage.requestRender();
  }

  _spawnRipple(x, z) {
    const { THREE, scene, animations } = this.stage;
    const mat = new THREE.MeshBasicMaterial({ color: 0xffe066, transparent: true, opacity: 0.72, depthWrite: false });
    const mesh = new THREE.Mesh(this.rippleGeo, mat);
    mesh.position.set(x, 0.018, z);
    scene.add(mesh);
    animations.enqueue({
      durationMs: 320,
      onUpdate: (t) => {
        const fb = Trajectories.feedbackSuccess(t);
        mesh.scale.set(fb.ringScale, fb.ringScale, fb.ringScale);
        mat.opacity = fb.opacity;
      },
      onComplete: () => {
        scene.remove(mesh);
        mat.dispose();
      }
    });
  }

  _syncInstances() {
    if (!this.board || !this.instBlack) return;
    let bi = 0, wi = 0, si = 0;
    for (let r = 0; r < SIZE; r++) {
      for (let c = 0; c < SIZE; c++) {
        const v = this.board[r][c];
        if (v === EMPTY || this.animatingKeys.has(`${r},${c}`)) continue;
        const { x, z } = rcToXZ(r, c);
        this.dummy.position.set(x, this.stoneAssets.restY, z);
        this.dummy.scale.set(1, 1, 1);
        this.dummy.updateMatrix();
        if (v === BLACK) this.instBlack.setMatrixAt(bi++, this.dummy.matrix);
        else this.instWhite.setMatrixAt(wi++, this.dummy.matrix);

        this.dummy.position.set(x, 0.005, z);
        this.dummy.updateMatrix();
        this.instShadows.setMatrixAt(si++, this.dummy.matrix);
      }
    }
    this.instBlack.count = bi;
    this.instWhite.count = wi;
    this.instShadows.count = si;
    this.instBlack.instanceMatrix.needsUpdate = true;
    this.instWhite.instanceMatrix.needsUpdate = true;
    this.instShadows.instanceMatrix.needsUpdate = true;
  }

  _syncLegal(candidates) {
    this._lastCandidates = candidates;
    if (!this.interactive || this.legalDisplayMode === 'none') {
      this.legalInst.count = 0;
      this.legalInst.instanceMatrix.needsUpdate = true;
      return;
    }
    const list = this.legalDisplayMode === 'all' ? this.actions : (candidates || this.actions);
    this.legalMat.opacity = this.legalDisplayMode === 'all' ? 0.34 : 0.65;
    this.legalMat.color.setHex(this.legalDisplayMode === 'all' ? 0x56d4ff : 0x79f2c0);
    let idx = 0;
    for (const m of list) {
      const { x, z } = rcToXZ(m.r, m.c);
      this.dummy.position.set(x, 0, z);
      this.dummy.scale.setScalar(this.legalDisplayMode === 'all' ? 0.78 : 1);
      this.dummy.updateMatrix();
      this.legalInst.setMatrixAt(idx++, this.dummy.matrix);
    }
    this.legalInst.count = idx;
    this.legalInst.instanceMatrix.needsUpdate = true;
  }

  _syncLastAndWin() {
    if (this.lastMove) {
      const { x, z } = rcToXZ(this.lastMove.r, this.lastMove.c);
      this.lastMoveMesh.position.set(x, this.stoneAssets.restY * 2 + 0.025, z);
      this.lastMoveMesh.visible = true;
    } else {
      this.lastMoveMesh.visible = false;
    }

    this.winGroup.clear();
    if (this.winLine && this.winLine.length) {
      const { THREE, animations } = this.stage;
      for (const [r, c] of this.winLine) {
        const { x, z } = rcToXZ(r, c);
        const ring = new THREE.Mesh(this.winGeo, this.winMat);
        ring.position.set(x, 0.024, z);
        this.winGroup.add(ring);
      }
      animations.enqueue({
        durationMs: 900,
        onUpdate: (t) => {
          const eff = Trajectories.winEffect(t, { outcome: 'win' });
          for (const ch of this.winGroup.children) ch.scale.setScalar(eff.pulse);
        }
      });
    }
  }

  setOptions(partial = {}) {
    if (partial.cameraPreset) this.stage.setCameraPreset(partial.cameraPreset);
    if (partial.quality) this.stage.setQuality(partial.quality);
    if (partial.renderMode) this.stage.setRenderMode(partial.renderMode);
    if (partial.animationSpeed !== undefined) this.stage.setAnimationSpeed(partial.animationSpeed);
    if (partial.reducedMotion !== undefined) this.stage.setReducedMotion(partial.reducedMotion);
    if (partial.touchAimMode !== undefined) this.touchAimMode = !!partial.touchAimMode;
    if (partial.legalDisplayMode !== undefined) {
      this.legalDisplayMode = partial.legalDisplayMode;
      this._syncLegal(this._lastCandidates || this.actions);
      this.stage.requestRender();
    }
  }

  resize(rect) { this.stage.resize(rect); }
  setVisible(v) { this.stage.setVisible(v); }
  simulateContextLost() { this.stage.simulateContextLost(); }
  getMetrics() { return this.stage.getMetrics('Three.js 3D (Gomoku)'); }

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

// ---------- CSS 2.5D 代替実装 ----------

function buildGomokuSvg() {
  const lines = [];
  for (let i = 0; i < SIZE; i++) {
    const p = (i + 1) * 100;
    const sw = (i === 0 || i === SIZE - 1) ? 4.5 : 2.8;
    lines.push(`<line x1="${p}" y1="100" x2="${p}" y2="1500" stroke="rgba(42,24,8,0.84)" stroke-width="${sw}"/>`);
    lines.push(`<line x1="100" y1="${p}" x2="1500" y2="${p}" stroke="rgba(42,24,8,0.84)" stroke-width="${sw}"/>`);
  }
  const stars = STAR_POINTS.map(([r, c]) => `<circle cx="${(c + 1) * 100}" cy="${(r + 1) * 100}" r="9.5" fill="rgba(38,20,6,0.92)"/>`).join('');
  return `<svg style="position:absolute;inset:0;width:100%;height:100%;pointer-events:none" viewBox="0 0 1600 1600">${lines.join('')}${stars}</svg>`;
}

export class GomokuCss25dAdapter {
  constructor() {
    this.kind = 'css25d';
    this.container = null;
    this.stageEl = null;
    this.context = {};
    this.cameraPreset = 'standard';
    this.quality = 'medium';
    this.legalDisplayMode = 'candidates';
    this.touchAimMode = true;
    this.animationSpeed = 1;
    this.interactive = false;
    this.actionMap = new Map();
    this.actions = [];
    this.cells = Array.from({ length: SIZE }, () => Array(SIZE).fill(null));
    this.stones = Array.from({ length: SIZE }, () => Array(SIZE).fill(null));
    this.aimPointerId = null;
    this.hovered = null;
    this.totalRenders = 0;
  }

  async mount(container, context = {}) {
    ensureCss25dKitStyles();
    this.container = container;
    this.context = context;
    const opt = context.options || {};
    this.cameraPreset = opt.cameraPreset || 'standard';
    this.quality = opt.quality || 'medium';
    this.legalDisplayMode = opt.legalDisplayMode || 'candidates';
    this.touchAimMode = opt.touchAimMode !== false;
    this.animationSpeed = opt.animationSpeed ?? 1;

    container.innerHTML = '';
    const stage = document.createElement('div');
    stage.className = `gh25-stage${this.quality === 'low' ? ' low-quality' : ''}`;
    stage.innerHTML = `
      <div class="gh25-board-wrap">
        <div class="gh25-shadow"></div>
        <div class="gh25-surface wood">
          ${buildGomokuSvg()}
          <div class="gh25-front-edge"></div>
          <div class="gh25-gomoku-grid" style="position:absolute;inset:3.125%;display:grid;grid-template-columns:repeat(15,1fr);grid-template-rows:repeat(15,1fr);transform-style:preserve-3d;"></div>
        </div>
      </div>
    `;
    const grid = stage.querySelector('.gh25-gomoku-grid');
    for (let r = 0; r < SIZE; r++) {
      for (let c = 0; c < SIZE; c++) {
        const cell = document.createElement('div');
        cell.dataset.r = String(r);
        cell.dataset.c = String(c);
        cell.style.cssText = 'position:relative;display:flex;align-items:center;justify-content:center;cursor:pointer;transform-style:preserve-3d;';
        const dot = document.createElement('div');
        dot.className = 'gh25-lmark';
        dot.style.cssText = 'position:absolute;width:32%;height:32%;border-radius:50%;border:2px solid rgba(110,235,190,0.85);opacity:0;pointer-events:none;transform:translateZ(1px);';
        cell.appendChild(dot);
        grid.appendChild(cell);
        this.cells[r][c] = cell;
      }
    }
    container.appendChild(stage);
    this.stageEl = stage;
    this._bindEvents(stage);
    this.resize();
    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(container);
  }

  _pick(x, y) {
    const el = document.elementFromPoint(x, y);
    const cell = el && el.closest && el.closest('[data-r][data-c]');
    if (!cell || !this.stageEl.contains(cell)) return null;
    return this.actionMap.get(`${cell.dataset.r},${cell.dataset.c}`) || null;
  }

  _bindEvents(stage) {
    const setH = (a) => {
      if (this.hovered) {
        const prev = this.cells[this.hovered.r][this.hovered.c];
        if (prev) prev.style.outline = '';
      }
      this.hovered = a ? { r: a.r, c: a.c } : null;
      if (a && this.interactive) {
        this.cells[a.r][a.c].style.outline = '2px solid #6ea8ff';
        this.cells[a.r][a.c].style.borderRadius = '50%';
      }
      if (this.context.onHover) this.context.onHover(a ? { label: coordLabel(a.r, a.c), action: a } : null);
    };
    this._onMove = (e) => {
      if (!this.interactive) return;
      if (e.pointerType === 'touch') {
        if (this.aimPointerId !== e.pointerId || !this.touchAimMode) return;
        setH(this._pick(e.clientX, e.clientY - 26));
        return;
      }
      setH(this._pick(e.clientX, e.clientY));
    };
    this._onDown = (e) => {
      if (!this.interactive) return;
      if (e.pointerType === 'touch' && this.touchAimMode) {
        this.aimPointerId = e.pointerId;
        try { stage.setPointerCapture(e.pointerId); } catch (_) {}
        setH(this._pick(e.clientX, e.clientY - 26));
      }
    };
    this._onUp = (e) => {
      if (!this.interactive) return;
      if (e.pointerType === 'touch' && this.touchAimMode) {
        if (this.aimPointerId !== e.pointerId) return;
        this.aimPointerId = null;
        const a = this._pick(e.clientX, e.clientY - 26);
        setH(null);
        if (a && this.context.onAction) this.context.onAction(a);
        return;
      }
      const a = this._pick(e.clientX, e.clientY);
      if (a && this.context.onAction) this.context.onAction(a);
    };
    this._onCancel = () => { this.aimPointerId = null; setH(null); };
    stage.addEventListener('pointermove', this._onMove);
    stage.addEventListener('pointerdown', this._onDown);
    stage.addEventListener('pointerup', this._onUp);
    stage.addEventListener('pointerleave', this._onCancel);
    stage.addEventListener('pointercancel', this._onCancel);
  }

  render(frame) {
    if (!frame || !frame.view || !this.stageEl) return;
    const { view, events = [], actions = [], result = null, meta = {} } = frame;
    const isSpec = meta.role === 'spectator';
    this.actions = isSpec ? [] : actions;
    this.actionMap.clear();
    for (const a of this.actions) this.actionMap.set(`${a.r},${a.c}`, a);
    this.interactive = !isSpec && this.actions.length > 0;

    const placedKeys = new Set(events.filter(e => e.type === 'place').map(e => `${e.r},${e.c}`));
    const winSet = new Set(((result && result.winLine) || view.winLine || []).map(([r, c]) => `${r},${c}`));
    const durMs = this.animationSpeed > 0 ? Math.round(260 / this.animationSpeed) : 0;

    for (let r = 0; r < SIZE; r++) {
      for (let c = 0; c < SIZE; c++) {
        const v = view.board[r][c];
        const ex = this.stones[r][c];
        if (v === EMPTY) {
          if (ex) { ex.remove(); this.stones[r][c] = null; }
          continue;
        }
        const cls = v === BLACK ? 'black' : 'white';
        if (ex && !ex.classList.contains(cls)) { ex.remove(); this.stones[r][c] = null; }
        if (!this.stones[r][c]) {
          const st = document.createElement('div');
          st.className = `gh25-stone ${cls}${placedKeys.has(`${r},${c}`) && durMs > 0 ? ' drop' : ''}`;
          st.style.setProperty('--gh25-dur', `${durMs}ms`);
          this.cells[r][c].appendChild(st);
          this.stones[r][c] = st;
        }
        const st = this.stones[r][c];
        st.classList.toggle('last-move', !!(view.lastMove && view.lastMove.r === r && view.lastMove.c === c));
        st.classList.toggle('win', winSet.has(`${r},${c}`));
      }
    }

    this._lastCandidates = view.candidateMoves || this.actions;
    this._syncLegalMarks();
    this.totalRenders++;
  }

  _syncLegalMarks() {
    const list = this.legalDisplayMode === 'all' ? this.actions : (this._lastCandidates || this.actions);
    const set = new Set((this.interactive && this.legalDisplayMode !== 'none' ? list : []).map(m => `${m.r},${m.c}`));
    for (let r = 0; r < SIZE; r++) {
      for (let c = 0; c < SIZE; c++) {
        const dot = this.cells[r][c].querySelector('.gh25-lmark');
        if (dot) dot.style.opacity = set.has(`${r},${c}`) ? (this.legalDisplayMode === 'all' ? '0.35' : '0.8') : '0';
      }
    }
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
    if (partial.touchAimMode !== undefined) this.touchAimMode = !!partial.touchAimMode;
    if (partial.legalDisplayMode !== undefined) { this.legalDisplayMode = partial.legalDisplayMode; this._syncLegalMarks(); }
  }

  resize() {
    if (this.stageEl && this.container) applyCss25dStageLayout(this.stageEl, this.container, this.cameraPreset, 1);
  }
  setVisible(v) { if (this.stageEl) this.stageEl.style.display = v ? 'flex' : 'none'; }
  getMetrics() {
    const r = this.container ? this.container.getBoundingClientRect() : { width: 0, height: 0 };
    return {
      engine: 'CSS 2.5D (Gomoku)', engineKind: 'css25d', quality: this.quality, renderMode: 'ondemand',
      animationSpeed: this.animationSpeed, fps: 0, rendersPerSec: 0, totalRenders: this.totalRenders,
      avgFrameMs: 0, p95FrameMs: 0, drawCalls: 'DOM合成', triangles: '—',
      domNodes: this.container ? this.container.querySelectorAll('*').length : 0,
      trackedResources: 0, dpr: window.devicePixelRatio || 1,
      viewport: `${Math.round(r.width)}×${Math.round(r.height)}`, preserveDrawingBuffer: false
    };
  }

  dispose() {
    if (this.ro) this.ro.disconnect();
    if (this.stageEl) {
      this.stageEl.removeEventListener('pointermove', this._onMove);
      this.stageEl.removeEventListener('pointerdown', this._onDown);
      this.stageEl.removeEventListener('pointerup', this._onUp);
      this.stageEl.removeEventListener('pointerleave', this._onCancel);
      this.stageEl.removeEventListener('pointercancel', this._onCancel);
    }
    if (this.container) this.container.innerHTML = '';
  }
}

/** 五目並べ用の切替・自動フォールバック付きレンダラーを生成 */
export function createGomokuRenderer({ container, preferred = 'three', context = {} }) {
  return createRendererManager({
    preferred,
    createThree: () => new GomokuThreeAdapter(),
    createCss25d: () => new GomokuCss25dAdapter(),
    container,
    context
  });
}
