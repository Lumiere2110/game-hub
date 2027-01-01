// =====================================================================
//  ブラックジャック 共通描画アダプタ（サンプルデータ検証・公開ビュー観戦準拠）
//  - 3D カジノ卓 + 3D トランプ（配布・反転・移動）+ 3D カジノチップ（ベット移動）+ 勝敗演出
//  - 観戦用投影 projectBlackjackPublicView() で裏向きホールカードの rank/suit を完全除去
//  - CSS 2.5D 代替描画へ透過切替可能
// =====================================================================

import { ThreeStage } from '../three-stage.js';
import { createRendererManager } from '../renderer-manager.js';
import { Trajectories } from '../animator.js';
import { createWoodenBoard } from '../objects/wood-board.js';
import { createCardAssetFactory, CARD_DIMENSIONS } from '../objects/cards.js';
import { computeTableRowLayout, computeChipStacksLayout } from '../objects/card-layout.js';
import { createChipAssetFactory, CHIP_DIMENSIONS } from '../objects/chips.js';
import { ensureCss25dKitStyles, applyCss25dStageLayout, createCss25dCardEl, createCss25dChipEl } from '../objects/css25d-kit.js';

/**
 * 公開情報ベースの観戦ビューへ射影する（裏向きカード・非公開手札の rank/suit を完全マスク）。
 * @param {{ dealerCards: Array<*>, playerCards: Array<*>, betChips: number[], bankChips: number[], outcome?: string|null, phase?: string }} state
 */
export function projectBlackjackPublicView(state) {
  const maskIfFaceDown = (card) => {
    if (card.faceUp === false || card.hidden) {
      return { id: card.id, faceUp: false, hidden: true };
    }
    return { id: card.id, rank: card.rank, suit: card.suit, faceUp: true, hidden: false };
  };
  return {
    phase: state.phase || 'playing',
    dealerCards: (state.dealerCards || []).map(maskIfFaceDown),
    playerCards: (state.playerCards || []).map(maskIfFaceDown),
    betChips: (state.betChips || []).slice(),
    bankChips: (state.bankChips || []).slice(),
    outcome: state.outcome || null
  };
}

const DECK_POS = { x: 4.8, y: 0.25, z: -2.4 };
const BET_POS = { x: 0, y: 0, z: 2.55 };
const BANK_POS = { x: -4.2, y: 0, z: 2.75 };
const DEALER_BANK_POS = { x: -4.2, y: 0, z: -2.6 };

function cardSlotPos(rowZ, index, count) {
  const slots = computeTableRowLayout(count, { rowZ, baseY: CARD_DIMENSIONS.thickness / 2, idealSpacing: 1.62, maxWidth: 9.2 });
  return slots[index];
}

export class BlackjackThreeAdapter {
  constructor() {
    this.kind = 'three';
    this.stage = new ThreeStage({ bounds: { halfX: 7.8, halfZ: 5.8, minY: -0.9, maxY: 1.4, margin: 0.9 } });
    this.context = {};
    this.cardMeshes = new Map();
    this.chipMeshes = [];
  }

  async mount(container, context = {}) {
    this.context = context;
    const opt = context.options || {};
    await this.stage.mount(container, {
      ...opt,
      onContextLost: (reason) => {
        if (context.onStatusChange) context.onStatusChange({ engine: 'three', state: 'context-lost', reason });
      }
    });
    if (this.stage.disposed) return;

    const { THREE, scene, tracker, qualityConfig } = this.stage;
    const table = tracker.track(createWoodenBoard(THREE, {
      style: 'felt', width: 14, depth: 9.6, thickness: 0.6,
      textureSize: qualityConfig.textureSize, withFeet: false
    }));
    scene.add(table);

    this.cardFactory = createCardAssetFactory(THREE);
    this.chipFactory = createChipAssetFactory(THREE, { qualityConfig });
    tracker.track([this.cardFactory, this.chipFactory]);

    // 右上に山札（シュー）を立体配置
    const deckGroup = new THREE.Group();
    for (let i = 0; i < 6; i++) {
      const c = this.cardFactory.createCardMesh({ hidden: true, faceUp: false });
      c.position.set(DECK_POS.x, CARD_DIMENSIONS.thickness / 2 + i * 0.042, DECK_POS.z);
      deckGroup.add(c);
    }
    scene.add(deckGroup);

    this.cardsGroup = new THREE.Group();
    this.chipsGroup = new THREE.Group();
    scene.add(this.cardsGroup, this.chipsGroup);

    // 勝敗用ハイライトリング
    const ringGeo = tracker.track(new THREE.RingGeometry(1.1, 1.38, 36).rotateX(-Math.PI / 2));
    this.winRingMat = tracker.track(new THREE.MeshBasicMaterial({ color: 0xffe066, transparent: true, opacity: 0, depthWrite: false }));
    this.winRing = new THREE.Mesh(ringGeo, this.winRingMat);
    this.winRing.position.set(0, 0.02, 2.55);
    scene.add(this.winRing);

    this.stage.requestRender();
  }

  render(frame) {
    if (!frame || !frame.view || this.stage.disposed) return;
    const { view, events = [], meta = {} } = frame;
    const isSpec = meta.role === 'spectator';
    const safeView = isSpec ? projectBlackjackPublicView(view) : view;
    const { animations } = this.stage;

    const dealIds = new Set(events.filter(e => e.type === 'cardDeal').map(e => e.cardId));
    const flipIds = new Set(events.filter(e => e.type === 'cardFlip').map(e => e.cardId));

    const aliveIds = new Set();
    const syncRow = (cards, rowZ) => {
      cards.forEach((card, idx) => {
        aliveIds.add(card.id);
        const target = cardSlotPos(rowZ, idx, cards.length);
        let mesh = this.cardMeshes.get(card.id);
        const wantFaceUp = card.faceUp !== false && !card.hidden;

        if (!mesh) {
          mesh = this.cardFactory.createCardMesh({
            rank: card.rank, suit: card.suit, faceUp: wantFaceUp, hidden: card.hidden
          });
          this.cardsGroup.add(mesh);
          this.cardMeshes.set(card.id, mesh);

          if (dealIds.has(card.id)) {
            mesh.position.set(DECK_POS.x, DECK_POS.y, DECK_POS.z);
            mesh.rotation.z = Math.PI;
            animations.enqueue({
              delayMs: idx * 70,
              durationMs: 360,
              onUpdate: (t) => {
                const p = Trajectories.cardDeal(t, {
                  from: DECK_POS, to: target, arcHeight: 1.25,
                  fromRotZ: Math.PI, toRotZ: wantFaceUp ? 0 : Math.PI
                });
                mesh.position.set(p.x, p.y, p.z);
                mesh.rotation.z = p.rotZ;
              }
            });
          } else {
            mesh.position.set(target.x, target.y, target.z);
            mesh.rotation.z = wantFaceUp ? 0 : Math.PI;
          }
        } else {
          const prevPos = { x: mesh.position.x, y: mesh.position.y, z: mesh.position.z };
          const prevFaceUp = mesh.userData.faceUp;
          this.cardFactory.updateCardMesh(mesh, {
            rank: card.rank, suit: card.suit, faceUp: wantFaceUp, hidden: card.hidden
          });

          if (flipIds.has(card.id) && prevFaceUp !== wantFaceUp) {
            animations.enqueue({
              durationMs: 380,
              onUpdate: (t) => {
                const p = Trajectories.cardFlip(t, {
                  restY: target.y, liftHeight: 0.95, fromFaceUp: prevFaceUp, toFaceUp: wantFaceUp
                });
                mesh.position.set(target.x, p.y, target.z);
                mesh.rotation.z = p.rotZ;
              }
            });
          } else if (Math.abs(prevPos.x - target.x) > 0.02 || Math.abs(prevPos.z - target.z) > 0.02) {
            animations.enqueue({
              durationMs: 240,
              onUpdate: (t) => {
                const p = Trajectories.cardDeal(t, {
                  from: prevPos, to: target, arcHeight: 0.28,
                  fromRotZ: wantFaceUp ? 0 : Math.PI, toRotZ: wantFaceUp ? 0 : Math.PI
                });
                mesh.position.set(p.x, p.y, p.z);
              }
            });
          } else {
            mesh.position.set(target.x, target.y, target.z);
            mesh.rotation.z = wantFaceUp ? 0 : Math.PI;
          }
        }
      });
    };

    syncRow(safeView.dealerCards || [], -2.05);
    syncRow(safeView.playerCards || [], 0.65);

    for (const [id, mesh] of this.cardMeshes.entries()) {
      if (!aliveIds.has(id)) {
        this.cardsGroup.remove(mesh);
        this.cardMeshes.delete(id);
      }
    }

    // チップスタック描画＋チップ移動アニメーション
    this.chipsGroup.clear();
    const chipMoveEv = events.find(e => e.type === 'chipMove');
    const buildStack = (values, basePos, animateFrom = null) => {
      const slots = computeChipStacksLayout(values, { baseX: basePos.x, baseZ: basePos.z, chipHeight: CHIP_DIMENSIONS.height + 0.008, maxPerStack: 7 });
      slots.forEach((slot, idx) => {
        const chip = this.chipFactory.createChipMesh(slot.value);
        const dest = { x: slot.x, y: slot.y, z: slot.z };
        this.chipsGroup.add(chip);
        if (animateFrom) {
          chip.position.set(animateFrom.x, animateFrom.y + 0.2, animateFrom.z);
          animations.enqueue({
            delayMs: idx * 55,
            durationMs: 360,
            onUpdate: (t) => {
              const p = Trajectories.chipMove(t, { from: animateFrom, to: dest, arcHeight: 1.05 });
              chip.position.set(p.x, p.y, p.z);
              chip.rotation.x = p.tiltX;
            },
            onComplete: () => { chip.rotation.x = 0; }
          });
        } else {
          chip.position.set(dest.x, dest.y, dest.z);
        }
      });
    };

    buildStack(safeView.bankChips || [], BANK_POS, chipMoveEv && chipMoveEv.to === 'bank' ? BET_POS : null);
    buildStack(safeView.betChips || [], BET_POS, chipMoveEv && chipMoveEv.to === 'bet' ? BANK_POS : (chipMoveEv && chipMoveEv.to === 'payout' ? DEALER_BANK_POS : null));

    // 勝敗演出
    const winEv = events.find(e => e.type === 'winEffect');
    if (winEv || safeView.outcome) {
      const outcome = (winEv && winEv.outcome) || safeView.outcome;
      this.winRingMat.color.setHex(outcome === 'lose' ? 0xff5a6e : 0xffe066);
      animations.enqueue({
        durationMs: 800,
        onUpdate: (t) => {
          const eff = Trajectories.winEffect(t, { outcome });
          this.winRing.scale.setScalar(eff.pulse);
          this.winRingMat.opacity = outcome === 'lose' ? 0.55 * (1 - t) : 0.85 * eff.glow;
        },
        onComplete: () => { this.winRingMat.opacity = outcome === 'win' ? 0.5 : 0; }
      });
    } else {
      this.winRingMat.opacity = 0;
    }

    this.stage.requestRender();
  }

  renderSpectator(publicView, events = []) {
    this.render({ view: projectBlackjackPublicView(publicView), events, actions: [], result: null, meta: { role: 'spectator' } });
  }

  setOptions(partial = {}) {
    if (partial.cameraPreset) this.stage.setCameraPreset(partial.cameraPreset);
    if (partial.quality) this.stage.setQuality(partial.quality);
    if (partial.renderMode) this.stage.setRenderMode(partial.renderMode);
    if (partial.animationSpeed !== undefined) this.stage.setAnimationSpeed(partial.animationSpeed);
    if (partial.reducedMotion !== undefined) this.stage.setReducedMotion(partial.reducedMotion);
  }

  resize(rect) { this.stage.resize(rect); }
  setVisible(v) { this.stage.setVisible(v); }
  simulateContextLost() { this.stage.simulateContextLost(); }
  getMetrics() { return this.stage.getMetrics('Three.js 3D (Blackjack)'); }
  dispose() { this.stage.dispose(); }
}

// ---------- CSS 2.5D 代替実装（ブラックジャック） ----------

export class BlackjackCss25dAdapter {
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
        <div class="gh25-surface felt" style="display:flex;flex-direction:column;justify-content:space-between;padding:18px 16px;">
          <div class="gh25-front-edge"></div>
          <div style="text-align:center;">
            <div style="font-size:11px;letter-spacing:2px;color:rgba(255,232,168,0.65);margin-bottom:6px;">DEALER</div>
            <div class="gh25-bj-dealer" style="display:flex;gap:8px;justify-content:center;min-height:94px;"></div>
          </div>
          <div style="text-align:center;">
            <div class="gh25-bj-player" style="display:flex;gap:8px;justify-content:center;min-height:94px;margin-bottom:10px;"></div>
            <div style="display:flex;justify-content:space-between;align-items:center;padding:0 12px;">
              <div class="gh25-bj-bank" style="display:flex;gap:4px;align-items:center;"></div>
              <div class="gh25-bj-bet" style="display:flex;gap:4px;align-items:center;padding:4px 10px;border:1px dashed rgba(255,224,102,0.5);border-radius:999px;"></div>
            </div>
          </div>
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
    const { view, events = [], meta = {} } = frame;
    const safeView = meta.role === 'spectator' ? projectBlackjackPublicView(view) : view;
    const dealIds = new Set(events.filter(e => e.type === 'cardDeal').map(e => e.cardId));
    const durMs = this.animationSpeed > 0 ? Math.round(320 / this.animationSpeed) : 0;

    const fillCards = (sel, list) => {
      const box = this.stageEl.querySelector(sel);
      box.innerHTML = '';
      for (const c of list) {
        const el = createCss25dCardEl({ ...c, dealIn: dealIds.has(c.id) && durMs > 0 });
        el.style.setProperty('--gh25-dur', `${durMs}ms`);
        box.appendChild(el);
      }
    };
    fillCards('.gh25-bj-dealer', safeView.dealerCards || []);
    fillCards('.gh25-bj-player', safeView.playerCards || []);

    const fillChips = (sel, vals) => {
      const box = this.stageEl.querySelector(sel);
      box.innerHTML = '';
      for (const v of vals) box.appendChild(createCss25dChipEl(v));
    };
    fillChips('.gh25-bj-bank', safeView.bankChips || []);
    fillChips('.gh25-bj-bet', safeView.betChips || []);
    this.totalRenders++;
  }

  renderSpectator(publicView, events = []) {
    this.render({ view: projectBlackjackPublicView(publicView), events, actions: [], result: null, meta: { role: 'spectator' } });
  }

  setOptions(partial = {}) {
    if (partial.cameraPreset) { this.cameraPreset = partial.cameraPreset; this.resize(); }
    if (partial.quality) {
      this.quality = partial.quality;
      if (this.stageEl) this.stageEl.classList.toggle('low-quality', this.quality === 'low');
    }
    if (partial.animationSpeed !== undefined) this.animationSpeed = partial.animationSpeed;
  }

  resize() { if (this.stageEl && this.container) applyCss25dStageLayout(this.stageEl, this.container, this.cameraPreset, 1.38); }
  setVisible(v) { if (this.stageEl) this.stageEl.style.display = v ? 'flex' : 'none'; }
  getMetrics() {
    const r = this.container ? this.container.getBoundingClientRect() : { width: 0, height: 0 };
    return {
      engine: 'CSS 2.5D (Blackjack)', engineKind: 'css25d', quality: this.quality, renderMode: 'ondemand',
      animationSpeed: this.animationSpeed, fps: 0, rendersPerSec: 0, totalRenders: this.totalRenders,
      avgFrameMs: 0, p95FrameMs: 0, drawCalls: 'DOM合成', triangles: '—',
      domNodes: this.container ? this.container.querySelectorAll('*').length : 0,
      trackedResources: 0, dpr: window.devicePixelRatio || 1,
      viewport: `${Math.round(r.width)}×${Math.round(r.height)}`, preserveDrawingBuffer: false
    };
  }
  dispose() { if (this.ro) this.ro.disconnect(); if (this.container) this.container.innerHTML = ''; }
}

export function createBlackjackRenderer({ container, preferred = 'three', context = {} }) {
  return createRendererManager({
    preferred,
    createThree: () => new BlackjackThreeAdapter(),
    createCss25d: () => new BlackjackCss25dAdapter(),
    container,
    context
  });
}
