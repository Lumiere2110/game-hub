// =====================================================================
//  共通 3D オブジェクト & 共通アニメーション ショーケースアダプタ
//  6種の共通3Dオブジェクト（木製ボード / 白黒石 / 汎用駒 / トランプ / サイコロ / チップ）と
//  7種の共通アニメーション（配置・移動 / 石反転 / カード配布・反転 / サイコロ回転 / チップ移動 / 勝敗演出）を
//  Three.js 3D と CSS 2.5D の双方で実動検証する。
// =====================================================================

import { ThreeStage } from '../three-stage.js';
import { createRendererManager } from '../renderer-manager.js';
import { Trajectories, DICE_FACE_ROTATIONS } from '../animator.js';
import { createWoodenBoard } from '../objects/wood-board.js';
import { createGoStoneAssets, createGoStoneMesh, createOthelloDiscAssets, createOthelloDiscMesh } from '../objects/stones.js';
import { createGenericPiece } from '../objects/pieces.js';
import { createCardAssetFactory, CARD_DIMENSIONS } from '../objects/cards.js';
import { createDiceMesh } from '../objects/dice.js';
import { createChipAssetFactory, CHIP_DIMENSIONS } from '../objects/chips.js';
import { ensureCss25dKitStyles, applyCss25dStageLayout, createCss25dCardEl, createCss25dChipEl } from '../objects/css25d-kit.js';

export class ShowcaseThreeAdapter {
  constructor() {
    this.kind = 'three';
    this.stage = new ThreeStage({ bounds: { halfX: 7.4, halfZ: 5.4, minY: -0.9, maxY: 2.2, margin: 0.9 } });
    this.pieceAtRight = false;
    this.stoneIsBlack = true;
    this.cardFaceUp = true;
    this.chipAtPot = false;
    this.diceFace = 6;
  }

  async mount(container, context = {}) {
    const opt = context.options || {};
    await this.stage.mount(container, {
      ...opt,
      onContextLost: (reason) => {
        if (context.onStatusChange) context.onStatusChange({ engine: 'three', state: 'context-lost', reason });
      }
    });
    if (this.stage.disposed) return;

    const { THREE, scene, tracker, qualityConfig } = this.stage;

    // 1. 木製ボード
    const board = tracker.track(createWoodenBoard(THREE, {
      style: 'go', width: 13.6, depth: 9.2, thickness: 0.85, gridSize: 9,
      starPoints: [[2,2],[2,6],[4,4],[6,2],[6,6]], textureSize: qualityConfig.textureSize
    }));
    scene.add(board);

    // 2. 白黒の石（碁石 + オセロ両面反転石）
    this.goAssets = createGoStoneAssets(THREE, { qualityConfig });
    this.othAssets = createOthelloDiscAssets(THREE, { qualityConfig });
    tracker.track([
      this.goAssets.geometry, this.goAssets.contactGeometry, this.goAssets.contactTexture,
      this.goAssets.contactMaterial, this.goAssets.blackMaterial, this.goAssets.whiteMaterial,
      this.othAssets.topGeo, this.othAssets.bottomGeo, this.othAssets.blackMaterial, this.othAssets.whiteMaterial
    ]);
    this.goBlack = createGoStoneMesh(THREE, this.goAssets, 'black');
    this.goBlack.position.set(-4.8, 0, -2.4);
    this.goWhite = createGoStoneMesh(THREE, this.goAssets, 'white');
    this.goWhite.position.set(-3.4, 0, -2.4);
    this.othDisc = createOthelloDiscMesh(THREE, this.othAssets, 'black');
    this.othDisc.position.set(-4.1, this.othAssets.restY, -0.7);
    scene.add(this.goBlack, this.goWhite, this.othDisc);

    // 3. 汎用駒（pawn / wedge / stackable）
    this.pawn = tracker.track(createGenericPiece(THREE, { variant: 'pawn', color: 0x4f78ff, qualityConfig }));
    this.pawn.position.set(-1.3, 0, -2.3);
    this.wedge = tracker.track(createGenericPiece(THREE, { variant: 'wedge', label: '王', qualityConfig }));
    this.wedge.position.set(0.3, 0, -2.3);
    this.stack1 = tracker.track(createGenericPiece(THREE, { variant: 'stackable', color: 0xa63a4b, label: '帥', qualityConfig }));
    this.stack1.position.set(1.8, 0, -2.3);
    this.stack2 = tracker.track(createGenericPiece(THREE, { variant: 'stackable', color: 0x3a64a6, label: '兵', qualityConfig }));
    this.stack2.position.set(1.8, 0.24, -2.3);
    scene.add(this.pawn, this.wedge, this.stack1, this.stack2);

    // 4. トランプ
    this.cardFactory = createCardAssetFactory(THREE);
    tracker.track(this.cardFactory);
    this.card1 = this.cardFactory.createCardMesh({ rank: 'A', suit: 'S', faceUp: true });
    this.card1.position.set(3.8, CARD_DIMENSIONS.thickness / 2, -1.5);
    this.card2 = this.cardFactory.createCardMesh({ rank: 'K', suit: 'H', faceUp: true });
    this.card2.position.set(5.3, CARD_DIMENSIONS.thickness / 2, -1.5);
    scene.add(this.card1, this.card2);

    // 5. サイコロ
    this.die = tracker.track(createDiceMesh(THREE, { size: 1.0, value: 6 }));
    this.die.position.set(-1.2, 0.5, 1.8);
    scene.add(this.die);

    // 6. チップ
    this.chipFactory = createChipAssetFactory(THREE, { qualityConfig });
    tracker.track(this.chipFactory);
    this.chips = [10, 25, 100, 500].map((v, i) => {
      const m = this.chipFactory.createChipMesh(v);
      m.position.set(2.2 + i * 0.95, CHIP_DIMENSIONS.height / 2, 2.0);
      scene.add(m);
      return m;
    });

    // 勝敗リング
    const winGeo = tracker.track(new THREE.RingGeometry(1.5, 1.85, 40).rotateX(-Math.PI / 2));
    this.winMat = tracker.track(new THREE.MeshBasicMaterial({ color: 0xffe066, transparent: true, opacity: 0, depthWrite: false }));
    this.winRing = new THREE.Mesh(winGeo, this.winMat);
    this.winRing.position.set(0, 0.03, 0);
    scene.add(this.winRing);

    this.stage.requestRender();
  }

  render(frame) {
    if (!frame || !frame.view || this.stage.disposed) return;
    const { view, events = [] } = frame;
    const { THREE, animations } = this.stage;

    this.diceFace = view.diceFace ?? this.diceFace;
    this.stoneIsBlack = view.stoneIsBlack ?? this.stoneIsBlack;
    this.cardFaceUp = view.cardFaceUp ?? this.cardFaceUp;
    this.pieceAtRight = view.pieceAtRight ?? this.pieceAtRight;
    this.chipAtPot = view.chipAtPot ?? this.chipAtPot;

    // 状態同期（イベントが空＝エンジン切替・初期化時）
    if (!events.length) {
      this.pawn.position.set(this.pieceAtRight ? -0.3 : -1.3, 0, this.pieceAtRight ? 0.2 : -2.3);
      this.othDisc.rotation.x = this.stoneIsBlack ? 0 : Math.PI;
      this.card1.rotation.z = this.cardFaceUp ? 0 : Math.PI;
      const dr = DICE_FACE_ROTATIONS[this.diceFace] || DICE_FACE_ROTATIONS[6];
      this.die.rotation.set(dr.x, dr.y, dr.z);
      this.chips.forEach((m, i) => {
        m.position.set(this.chipAtPot ? 0.6 : 2.2 + i * 0.95, CHIP_DIMENSIONS.height / 2 + (this.chipAtPot ? i * 0.12 : 0), this.chipAtPot ? 2.2 : 2.0);
      });
      this.stage.requestRender();
      return;
    }

    for (const ev of events) {
      if (ev.type === 'piecePlaceMove') {
        const from = { x: this.pawn.position.x, y: 0, z: this.pawn.position.z };
        const to = { x: this.pieceAtRight ? -0.3 : -1.3, y: 0, z: this.pieceAtRight ? 0.2 : -2.3 };
        animations.enqueue({
          durationMs: 420,
          onUpdate: (t) => {
            const p = Trajectories.pieceMove(t, { from, to, arcHeight: 1.4 });
            this.pawn.position.set(p.x, p.y, p.z);
          }
        });
      } else if (ev.type === 'stoneFlip') {
        const fromAngle = this.stoneIsBlack ? Math.PI : 0;
        const toAngle = this.stoneIsBlack ? 0 : Math.PI;
        animations.enqueue({
          durationMs: 420,
          onUpdate: (t) => {
            const s = Trajectories.stoneFlip(t, { restY: this.othAssets.restY, liftHeight: 0.9, fromAngle, toAngle });
            this.othDisc.position.y = s.y;
            this.othDisc.rotation.x = s.angle;
          }
        });
      } else if (ev.type === 'cardFlip') {
        animations.enqueue({
          durationMs: 420,
          onUpdate: (t) => {
            const p = Trajectories.cardFlip(t, { restY: CARD_DIMENSIONS.thickness / 2, liftHeight: 1.1, fromFaceUp: !this.cardFaceUp, toFaceUp: this.cardFaceUp });
            this.card1.position.y = p.y;
            this.card1.rotation.z = p.rotZ;
          }
        });
      } else if (ev.type === 'diceRoll') {
        const face = this.diceFace;
        animations.enqueue({
          durationMs: 680,
          onUpdate: (t) => {
            const d = Trajectories.diceRoll(t, { targetFace: face, restY: 0.5, jumpHeight: 2.3, spinsX: 2, spinsZ: 2 });
            this.die.position.y = d.y;
            this.die.rotation.set(d.rotX, d.rotY, d.rotZ);
          }
        });
      } else if (ev.type === 'chipMove') {
        this.chips.forEach((m, i) => {
          const from = { x: m.position.x, y: m.position.y, z: m.position.z };
          const to = {
            x: this.chipAtPot ? 0.6 : 2.2 + i * 0.95,
            y: CHIP_DIMENSIONS.height / 2 + (this.chipAtPot ? i * 0.12 : 0),
            z: this.chipAtPot ? 2.2 : 2.0
          };
          animations.enqueue({
            delayMs: i * 55,
            durationMs: 380,
            onUpdate: (t) => {
              const p = Trajectories.chipMove(t, { from, to, arcHeight: 1.0 });
              m.position.set(p.x, p.y, p.z);
              m.rotation.x = p.tiltX;
            },
            onComplete: () => { m.rotation.x = 0; }
          });
        });
      } else if (ev.type === 'winEffect') {
        this.winMat.color.setHex(ev.outcome === 'lose' ? 0xff5a6e : 0xffe066);
        animations.enqueue({
          durationMs: 850,
          onUpdate: (t) => {
            const eff = Trajectories.winEffect(t, { outcome: ev.outcome || 'win' });
            this.winRing.scale.setScalar(eff.pulse);
            this.winRing.position.x = eff.offsetX;
            this.winMat.opacity = 0.85 * Math.sin(t * Math.PI);
          },
          onComplete: () => { this.winMat.opacity = 0; }
        });
      }
    }
    this.stage.requestRender();
  }

  renderSpectator(v, e) { this.render({ view: v, events: e, actions: [], meta: { role: 'spectator' } }); }
  setOptions(p = {}) {
    if (p.cameraPreset) this.stage.setCameraPreset(p.cameraPreset);
    if (p.quality) this.stage.setQuality(p.quality);
    if (p.renderMode) this.stage.setRenderMode(p.renderMode);
    if (p.animationSpeed !== undefined) this.stage.setAnimationSpeed(p.animationSpeed);
    if (p.reducedMotion !== undefined) this.stage.setReducedMotion(p.reducedMotion);
  }
  resize(r) { this.stage.resize(r); }
  setVisible(v) { this.stage.setVisible(v); }
  simulateContextLost() { this.stage.simulateContextLost(); }
  getMetrics() { return this.stage.getMetrics('Three.js 3D (Objects)'); }
  dispose() { this.stage.dispose(); }
}

export class ShowcaseCss25dAdapter {
  constructor() {
    this.kind = 'css25d';
    this.container = null;
    this.stageEl = null;
    this.cameraPreset = 'standard';
    this.quality = 'medium';
    this.animationSpeed = 1;
    this.totalRenders = 0;
  }

  async mount(container, context = {}) {
    ensureCss25dKitStyles();
    this.container = container;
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
        <div class="gh25-surface wood" style="display:grid;grid-template-columns:repeat(3,1fr);grid-template-rows:repeat(2,1fr);gap:10px;padding:18px;align-items:center;justify-items:center;">
          <div class="gh25-front-edge"></div>
          <div class="sc-stones" style="display:flex;gap:8px;align-items:center;"></div>
          <div class="sc-pieces" style="display:flex;gap:8px;align-items:center;"></div>
          <div class="sc-cards" style="display:flex;gap:8px;align-items:center;"></div>
          <div class="sc-dice"></div>
          <div class="sc-chips" style="display:flex;gap:6px;align-items:center;"></div>
          <div class="sc-status" style="font-size:12px;font-weight:700;color:#3d2410;">CSS 2.5D 代替</div>
        </div>
      </div>
    `;
    container.appendChild(stage);
    this.stageEl = stage;
    this.resize();
    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(container);
  }

  render(frame) {
    if (!frame || !frame.view || !this.stageEl) return;
    const { view, events = [] } = frame;
    const dur = this.animationSpeed > 0 ? Math.round(360 / this.animationSpeed) : 0;

    const stones = this.stageEl.querySelector('.sc-stones');
    stones.innerHTML = '';
    ['black', 'white', view.stoneIsBlack ? 'black' : 'white'].forEach((c, i) => {
      const s = document.createElement('div');
      s.className = `gh25-stone ${c}${i === 2 && events.some(e => e.type === 'stoneFlip') && dur > 0 ? ' flip' : ''}`;
      s.style.cssText = `width:34px;height:34px;--gh25-dur:${dur}ms`;
      stones.appendChild(s);
    });

    const pieces = this.stageEl.querySelector('.sc-pieces');
    pieces.innerHTML = `
      <div class="gh25-piece" style="background:#4f78ff;transform:translateX(${view.pieceAtRight ? 12 : 0}px);transition:transform ${dur}ms">♟</div>
      <div class="gh25-piece" style="background:#d9af6c;color:#1b140d;">王</div>
      <div class="gh25-piece" style="background:#a63a4b;">帥</div>
    `;

    const cards = this.stageEl.querySelector('.sc-cards');
    cards.innerHTML = '';
    cards.appendChild(createCss25dCardEl({ rank: 'A', suit: 'S', faceUp: view.cardFaceUp }));
    cards.appendChild(createCss25dCardEl({ rank: 'K', suit: 'H', faceUp: true }));

    const dice = this.stageEl.querySelector('.sc-dice');
    const rolled = events.some(e => e.type === 'diceRoll') && dur > 0;
    dice.innerHTML = `<div class="gh25-die${view.diceFace === 1 ? ' one' : ''}${rolled ? ' roll' : ''}" style="--gh25-dur:${dur}ms">${view.diceFace}</div>`;

    const chips = this.stageEl.querySelector('.sc-chips');
    chips.innerHTML = '';
    [10, 25, 100, 500].forEach(v => {
      const el = createCss25dChipEl(v);
      if (view.chipAtPot) el.style.transform = 'translateY(-6px)';
      chips.appendChild(el);
    });

    this.totalRenders++;
  }

  renderSpectator(v, e) { this.render({ view: v, events: e, actions: [], meta: { role: 'spectator' } }); }
  setOptions(p = {}) {
    if (p.cameraPreset) { this.cameraPreset = p.cameraPreset; this.resize(); }
    if (p.quality) {
      this.quality = p.quality;
      if (this.stageEl) this.stageEl.classList.toggle('low-quality', this.quality === 'low');
    }
    if (p.animationSpeed !== undefined) this.animationSpeed = p.animationSpeed;
  }
  resize() { if (this.stageEl && this.container) applyCss25dStageLayout(this.stageEl, this.container, this.cameraPreset, 1.38); }
  setVisible(v) { if (this.stageEl) this.stageEl.style.display = v ? 'flex' : 'none'; }
  getMetrics() {
    const r = this.container ? this.container.getBoundingClientRect() : { width: 0, height: 0 };
    return {
      engine: 'CSS 2.5D (Objects)', engineKind: 'css25d', quality: this.quality, renderMode: 'ondemand',
      animationSpeed: this.animationSpeed, fps: 0, rendersPerSec: 0, totalRenders: this.totalRenders,
      avgFrameMs: 0, p95FrameMs: 0, drawCalls: 'DOM合成', triangles: '—',
      domNodes: this.container ? this.container.querySelectorAll('*').length : 0,
      trackedResources: 0, dpr: window.devicePixelRatio || 1,
      viewport: `${Math.round(r.width)}×${Math.round(r.height)}`, preserveDrawingBuffer: false
    };
  }
  dispose() { if (this.ro) this.ro.disconnect(); if (this.container) this.container.innerHTML = ''; }
}

export function createShowcaseRenderer({ container, preferred = 'three', context = {} }) {
  return createRendererManager({
    preferred,
    createThree: () => new ShowcaseThreeAdapter(),
    createCss25d: () => new ShowcaseCss25dAdapter(),
    container,
    context
  });
}
