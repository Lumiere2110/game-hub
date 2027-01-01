// =====================================================================
//  共通 3D オブジェクト & 演出品質 ショーケースアダプタ（Phase 3 拡張版）
//  追加資産を一覧検証：
//   - 囲碁盤（9路）＋ 碁笥ボウル ＋ 白黒石 ＋ オセロ両面石
//   - 将棋のテーパー駒（玉・飛・成龍朱字）
//   - チェス立体駒（King / Queen / Knight）
//   - 軍議 多段積み駒（3段スタック）
//   - ルドー 4色ポーン ＋ サイコロ（1-6）
//   - トランプ手札ファンレイアウト ＋ カジノチップ ＋ 選択反応／操作失敗フィードバック
// =====================================================================

import { ThreeStage } from '../three-stage.js';
import { createRendererManager } from '../renderer-manager.js';
import { Trajectories, DICE_FACE_ROTATIONS } from '../animator.js';
import { createWoodenBoard, createGokeBowl } from '../objects/wood-board.js';
import { createGoStoneAssets, createGoStoneMesh, createOthelloDiscAssets, createOthelloDiscMesh } from '../objects/stones.js';
import { createShogiPiece, createChessPiece, createStackedPieceGroup, createLudoPawn } from '../objects/pieces.js';
import { createCardAssetFactory, CARD_DIMENSIONS } from '../objects/cards.js';
import { computeHandFanLayout } from '../objects/card-layout.js';
import { createDiceMesh } from '../objects/dice.js';
import { createChipAssetFactory, CHIP_DIMENSIONS } from '../objects/chips.js';
import { ensureCss25dKitStyles, applyCss25dStageLayout, createCss25dCardEl, createCss25dChipEl } from '../objects/css25d-kit.js';

export class ShowcaseThreeAdapter {
  constructor() {
    this.kind = 'three';
    this.stage = new ThreeStage({ bounds: { halfX: 8.2, halfZ: 5.8, minY: -0.9, maxY: 2.3, margin: 0.9 } });
    this.pieceAtRight = false;
    this.stoneIsBlack = true;
    this.cardFaceUp = true;
    this.chipAtPot = false;
    this.diceFace = 6;
    this.selectedCard = 1;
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

    // 1. 囲碁9路木製ボード ＋ 碁笥
    const board = tracker.track(createWoodenBoard(THREE, {
      style: 'go', width: 15.2, depth: 10.2, thickness: 0.85, gridSize: 9,
      textureSize: qualityConfig.textureSize
    }));
    scene.add(board);

    const goke = tracker.track(createGokeBowl(THREE, { scale: 0.72 }));
    goke.position.set(-6.3, 0, -3.5);
    scene.add(goke);

    // 2. 白黒の石（碁石 + オセロ両面反転石）
    this.goAssets = createGoStoneAssets(THREE, { qualityConfig });
    this.othAssets = createOthelloDiscAssets(THREE, { qualityConfig });
    tracker.track([
      this.goAssets.geometry, this.goAssets.contactGeometry, this.goAssets.contactTexture,
      this.goAssets.contactMaterial, this.goAssets.blackMaterial, this.goAssets.whiteMaterial,
      this.othAssets.topGeo, this.othAssets.bottomGeo, this.othAssets.blackMaterial, this.othAssets.whiteMaterial
    ]);
    const goB = createGoStoneMesh(THREE, this.goAssets, 'black');
    goB.position.set(-5.0, 0, -3.2);
    const goW = createGoStoneMesh(THREE, this.goAssets, 'white');
    goW.position.set(-3.9, 0, -3.2);
    this.othDisc = createOthelloDiscMesh(THREE, this.othAssets, 'black');
    this.othDisc.position.set(-4.5, this.othAssets.restY, -1.6);
    scene.add(goB, goW, this.othDisc);

    // 3. 将棋の駒（テーパー形状＋成駒朱字）
    const shogiK = tracker.track(createShogiPiece(THREE, { type: 'k', side: 's' }));
    shogiK.position.set(-2.3, 0, -3.2);
    const shogiR = tracker.track(createShogiPiece(THREE, { type: 'r', promoted: true, side: 's' }));
    shogiR.position.set(-1.2, 0, -3.2);
    scene.add(shogiK, shogiR);

    // 4. チェスの立体駒（King / Queen / Knight）
    const chessK = tracker.track(createChessPiece(THREE, { type: 'k', color: 'w', scale: 0.92, qualityConfig }));
    chessK.position.set(0.3, 0, -3.2);
    const chessQ = tracker.track(createChessPiece(THREE, { type: 'q', color: 'b', scale: 0.92, qualityConfig }));
    chessQ.position.set(1.4, 0, -3.2);
    this.pawn = tracker.track(createChessPiece(THREE, { type: 'n', color: 'w', scale: 0.92, qualityConfig }));
    this.pawn.position.set(2.5, 0, -3.2);
    scene.add(chessK, chessQ, this.pawn);

    // 5. 多段積み駒（軍議 3段スタック）
    const gungiStack = tracker.track(createStackedPieceGroup(THREE, [
      { color: 's', label: '兵' },
      { color: 'g', label: '侍' },
      { color: 's', label: '帥' }
    ], { qualityConfig }));
    gungiStack.position.set(4.1, 0, -3.2);
    scene.add(gungiStack);

    // 6. ルドー 4色ポーン ＋ サイコロ
    ['red', 'blue', 'green', 'yellow'].forEach((team, i) => {
      const lp = tracker.track(createLudoPawn(THREE, { team, scale: 0.85, qualityConfig }));
      lp.position.set(-5.8 + i * 0.95, 0, 1.8);
      scene.add(lp);
    });
    this.die = tracker.track(createDiceMesh(THREE, { size: 1.0, value: 6 }));
    this.die.position.set(-1.8, 0.5, 1.8);
    scene.add(this.die);

    // 7. トランプ手札扇状レイアウト（4枚ファン）
    this.cardFactory = createCardAssetFactory(THREE);
    tracker.track(this.cardFactory);
    const sampleHand = [
      { rank: 'A', suit: 'S' },
      { rank: 'K', suit: 'H' },
      { rank: 'Q', suit: 'D' },
      { rank: '10', suit: 'C' }
    ];
    this.handCards = sampleHand.map(c => {
      const m = this.cardFactory.createCardMesh({ ...c, faceUp: true });
      scene.add(m);
      return m;
    });
    this._layoutHand(false);

    // 8. チップ
    this.chipFactory = createChipAssetFactory(THREE, { qualityConfig });
    tracker.track(this.chipFactory);
    this.chips = [10, 25, 100, 500].map((v, i) => {
      const m = this.chipFactory.createChipMesh(v);
      m.position.set(3.4 + i * 0.92, CHIP_DIMENSIONS.height / 2, -0.4);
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

  _layoutHand(animate = false) {
    const slots = computeHandFanLayout(this.handCards.length, {
      centerX: 2.6, centerZ: 2.5, baseY: 0.14, maxWidth: 4.2, idealSpacing: 1.12,
      selectedIndex: this.selectedCard
    });
    const { animations } = this.stage;
    slots.forEach((slot, i) => {
      const mesh = this.handCards[i];
      if (!animate) {
        mesh.position.set(slot.x, slot.y, slot.z);
        mesh.rotation.set(slot.rotX, slot.rotY, i === 0 && !this.cardFaceUp ? Math.PI : 0);
      } else {
        const from = { x: mesh.position.x, y: mesh.position.y, z: mesh.position.z };
        animations.enqueue({
          durationMs: 280,
          onUpdate: (t) => {
            const p = Trajectories.selectReaction(t, { restY: from.y, liftHeight: slot.y - from.y, tiltX: slot.rotX, selected: true });
            mesh.position.set(from.x + (slot.x - from.x) * t, p.y, from.z + (slot.z - from.z) * t);
            mesh.rotation.y = slot.rotY;
            mesh.rotation.x = slot.rotX;
          }
        });
      }
    });
  }

  render(frame) {
    if (!frame || !frame.view || this.stage.disposed) return;
    const { view, events = [] } = frame;
    const { animations } = this.stage;

    this.diceFace = view.diceFace ?? this.diceFace;
    this.stoneIsBlack = view.stoneIsBlack ?? this.stoneIsBlack;
    this.cardFaceUp = view.cardFaceUp ?? this.cardFaceUp;
    this.pieceAtRight = view.pieceAtRight ?? this.pieceAtRight;
    this.chipAtPot = view.chipAtPot ?? this.chipAtPot;

    if (!events.length) {
      this.pawn.position.set(this.pieceAtRight ? 2.5 : 2.5, 0, this.pieceAtRight ? -1.4 : -3.2);
      this.othDisc.rotation.x = this.stoneIsBlack ? 0 : Math.PI;
      const dr = DICE_FACE_ROTATIONS[this.diceFace] || DICE_FACE_ROTATIONS[6];
      this.die.rotation.set(dr.x, dr.y, dr.z);
      this._layoutHand(false);
      this.chips.forEach((m, i) => {
        m.position.set(this.chipAtPot ? 0.6 : 3.4 + i * 0.92, CHIP_DIMENSIONS.height / 2 + (this.chipAtPot ? i * 0.12 : 0), this.chipAtPot ? 0.4 : -0.4);
      });
      this.stage.requestRender();
      return;
    }

    for (const ev of events) {
      if (ev.type === 'piecePlaceMove') {
        const from = { x: this.pawn.position.x, y: 0, z: this.pawn.position.z };
        const to = { x: 2.5, y: 0, z: this.pieceAtRight ? -1.4 : -3.2 };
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
        this.selectedCard = (this.selectedCard + 1) % this.handCards.length;
        this._layoutHand(true);
        const card = this.handCards[0];
        const baseY = card.position.y;
        animations.enqueue({
          durationMs: 420,
          onUpdate: (t) => {
            const p = Trajectories.cardFlip(t, { restY: baseY, liftHeight: 1.1, fromFaceUp: !this.cardFaceUp, toFaceUp: this.cardFaceUp });
            card.position.y = p.y;
            card.rotation.z = p.rotZ;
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
            x: this.chipAtPot ? 0.6 : 3.4 + i * 0.92,
            y: CHIP_DIMENSIONS.height / 2 + (this.chipAtPot ? i * 0.12 : 0),
            z: this.chipAtPot ? 0.4 : -0.4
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
          <div class="sc-pieces" style="display:flex;gap:6px;align-items:center;"></div>
          <div class="sc-cards" style="display:flex;gap:6px;align-items:center;"></div>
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
      <div class="gh25-piece" style="background:#d9af6c;color:#1b140d;">玉</div>
      <div class="gh25-piece" style="background:#d9af6c;color:#b8242e;">龍</div>
      <div class="gh25-piece" style="background:#2f6ee8;transform:translateY(${view.pieceAtRight ? -8 : 0}px);transition:transform ${dur}ms">♞</div>
      <div class="gh25-piece" style="background:#a63a4b;">帥³</div>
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
