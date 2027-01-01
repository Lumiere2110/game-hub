// =====================================================================
//  共通アニメーションエンジン（描画方式非依存・速度倍率・reducedMotion 対応）
//  対応アニメーション：
//   - 駒の配置 (piecePlace) / 移動 (pieceMove)
//   - 石の反転 (stoneFlip)
//   - カードの配布 (cardDeal) / 反転 (cardFlip) / 移動 (cardMove)
//   - サイコロの回転 (diceRoll: 指定出目 1..6 へ正確に収束)
//   - チップの移動 (chipMove)
//   - 勝敗演出 (winEffect)
// =====================================================================

export const Easing = Object.freeze({
  linear: t => t,
  easeInCubic: t => t * t * t,
  easeOutCubic: t => 1 - Math.pow(1 - t, 3),
  easeInOutCubic: t => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2),
  easeOutQuad: t => 1 - (1 - t) * (1 - t),
  easeOutBack: t => {
    const c1 = 1.70158;
    const c3 = c1 + 1;
    return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
  }
});

/**
 * サイコロの出目 1..6 を上面 (+Y) に向けるオイラー角（XYZ 順、ラジアン）。
 * BoxGeometry 面割り当て: [+X:3, -X:4, +Y:1, -Y:6, +Z:2, -Z:5]
 * @type {Record<number, { x: number, y: number, z: number }>}
 */
export const DICE_FACE_ROTATIONS = Object.freeze({
  1: Object.freeze({ x: 0, y: 0, z: 0 }),
  2: Object.freeze({ x: -Math.PI / 2, y: 0, z: 0 }),
  3: Object.freeze({ x: 0, y: 0, z: Math.PI / 2 }),
  4: Object.freeze({ x: 0, y: 0, z: -Math.PI / 2 }),
  5: Object.freeze({ x: Math.PI / 2, y: 0, z: 0 }),
  6: Object.freeze({ x: Math.PI, y: 0, z: 0 })
});

/**
 * 各種アニメーションのフレーム時刻 t ∈ [0, 1] における姿勢サンプル関数群。
 * Three.js / CSS 2.5D の双方から共有できる純粋計算関数。
 */
export const Trajectories = Object.freeze({
  /** 駒の落下・着地バウンス */
  piecePlace(t, { dropHeight = 2.4, restY = 0.2 } = {}) {
    if (t < 0.65) {
      const u = t / 0.65;
      const e = Easing.easeInCubic(u);
      return {
        y: restY + dropHeight * (1 - e),
        scaleXZ: 0.92 + 0.08 * e,
        scaleY: 0.92 + 0.08 * e,
        impact: false
      };
    }
    const u = (t - 0.65) / 0.35;
    const bounce = Math.sin(u * Math.PI) * 0.14 * (1 - u);
    const squash = Math.sin(u * Math.PI) * 0.07 * (1 - u);
    return {
      y: restY + bounce,
      scaleXZ: 1 + squash,
      scaleY: 1 - squash * 1.35,
      impact: true
    };
  },

  /** 駒の放物線移動 */
  pieceMove(t, { from, to, arcHeight = 1.25 }) {
    const e = Easing.easeInOutCubic(t);
    return {
      x: from.x + (to.x - from.x) * e,
      y: from.y + (to.y - from.y) * e + Math.sin(e * Math.PI) * arcHeight,
      z: from.z + (to.z - from.z) * e
    };
  },

  /** オセロ石の空中反転 */
  stoneFlip(t, { restY = 0.08, liftHeight = 0.78, fromAngle = 0, toAngle = Math.PI }) {
    const e = Easing.easeInOutCubic(t);
    return {
      y: restY + Math.sin(e * Math.PI) * liftHeight,
      angle: fromAngle + (toAngle - fromAngle) * e
    };
  },

  /** カードの配布・移動（山札→手札、表裏回転オプション付き） */
  cardDeal(t, { from, to, arcHeight = 1.1, fromRotZ = Math.PI, toRotZ = 0, fromRotY = 0, toRotY = 0 }) {
    const e = Easing.easeOutCubic(t);
    return {
      x: from.x + (to.x - from.x) * e,
      y: from.y + (to.y - from.y) * e + Math.sin(e * Math.PI) * arcHeight,
      z: from.z + (to.z - from.z) * e,
      rotZ: fromRotZ + (toRotZ - fromRotZ) * e,
      rotY: fromRotY + (toRotY - fromRotY) * e
    };
  },

  /** カード単体の反転（裏→表 / 表→裏） */
  cardFlip(t, { restY = 0.04, liftHeight = 0.9, fromFaceUp = false, toFaceUp = true }) {
    const e = Easing.easeInOutCubic(t);
    const startAngle = fromFaceUp ? 0 : Math.PI;
    const endAngle = toFaceUp ? 0 : Math.PI;
    return {
      y: restY + Math.sin(e * Math.PI) * liftHeight,
      rotZ: startAngle + (endAngle - startAngle) * e
    };
  },

  /** サイコロの回転・バウンス（指定出目 1..6 へ正確に着地） */
  diceRoll(t, { targetFace = 6, restY = 0.52, jumpHeight = 2.4, spinsX = 2, spinsZ = 2, startPos = null, endPos = null }) {
    const face = Math.max(1, Math.min(6, Math.round(targetFace)));
    const targetRot = DICE_FACE_ROTATIONS[face];
    const e = Easing.easeOutCubic(t);
    // 2段バウンス
    let hop = 0;
    if (t < 0.72) {
      hop = Math.sin((t / 0.72) * Math.PI) * jumpHeight;
    } else {
      const u = (t - 0.72) / 0.28;
      hop = Math.sin(u * Math.PI) * jumpHeight * 0.22 * (1 - u);
    }
    const pos = (startPos && endPos)
      ? { x: startPos.x + (endPos.x - startPos.x) * e, z: startPos.z + (endPos.z - startPos.z) * e }
      : { x: 0, z: 0 };

    return {
      x: pos.x,
      y: restY + hop,
      z: pos.z,
      rotX: targetRot.x + (1 - e) * Math.PI * 2 * spinsX,
      rotY: targetRot.y + (1 - e) * Math.PI * 1.5,
      rotZ: targetRot.z + (1 - e) * Math.PI * 2 * spinsZ
    };
  },

  /** チップの移動（弧を描いてスタックへスライド） */
  chipMove(t, { from, to, arcHeight = 0.95 }) {
    const e = Easing.easeOutCubic(t);
    return {
      x: from.x + (to.x - from.x) * e,
      y: from.y + (to.y - from.y) * e + Math.sin(e * Math.PI) * arcHeight,
      z: from.z + (to.z - from.z) * e,
      tiltX: Math.sin(e * Math.PI) * 0.25
    };
  },

  /** 勝敗演出（パルス＆上昇輝き） */
  winEffect(t, { outcome = 'win' } = {}) {
    if (outcome === 'lose') {
      const shake = Math.sin(t * Math.PI * 6) * 0.14 * (1 - t);
      return { pulse: 1 - 0.04 * Math.sin(t * Math.PI), offsetX: shake, glow: 0.2 * (1 - t) };
    }
    const pulse = 1 + Math.sin(t * Math.PI * 3) * 0.12 * (1 - t * 0.4);
    return { pulse, offsetX: 0, glow: Math.sin(t * Math.PI) };
  }
});

/**
 * 共通アニメーションキュー。
 * 速度倍率 (`speed`) や `reducedMotion` を一括制御する。
 */
export class AnimationQueue {
  /**
   * @param {{ speed?: number, reducedMotion?: boolean }} [options]
   */
  constructor(options = {}) {
    this.speed = options.speed ?? 1;
    this.reducedMotion = !!options.reducedMotion;
    /** @type {Array<{ id: string, delayMs: number, durationMs: number, elapsedMs: number, started: boolean, onUpdate: function(number): void, onComplete?: function(): void, resolve: function(): void }>} */
    this.items = [];
    this._seq = 0;
  }

  /** @param {number} speed */
  setSpeed(speed) {
    this.speed = Number.isFinite(speed) && speed >= 0 ? speed : 1;
  }

  /** @param {boolean} reduced */
  setReducedMotion(reduced) {
    this.reducedMotion = !!reduced;
    if (this.reducedMotion) this.finishAll();
  }

  get activeCount() {
    return this.items.length;
  }

  /**
   * アニメーションを追加し、完了時に解決する Promise を返す。
   * @param {{ durationMs: number, delayMs?: number, onUpdate: function(number): void, onComplete?: function(): void }} spec
   * @returns {Promise<void>}
   */
  enqueue(spec) {
    const durationMs = Math.max(0, spec.durationMs ?? 260);
    const delayMs = Math.max(0, spec.delayMs ?? 0);

    // 速度 0 または reducedMotion 時は即時最終フレームへ到達
    if (this.reducedMotion || this.speed === 0 || durationMs === 0) {
      spec.onUpdate(1);
      if (spec.onComplete) spec.onComplete();
      return Promise.resolve();
    }

    return new Promise(resolve => {
      this.items.push({
        id: `anim-${++this._seq}`,
        delayMs,
        durationMs,
        elapsedMs: 0,
        started: false,
        onUpdate: spec.onUpdate,
        onComplete: spec.onComplete,
        resolve
      });
    });
  }

  /**
   * deltaMs 分だけキュー内の全アニメーションを進行させる。
   * @param {number} deltaMs
   * @returns {boolean} まだ実行中のアニメーションがあるか
   */
  step(deltaMs) {
    if (!this.items.length) return false;
    const scaledDelta = Math.max(0, deltaMs) * (this.speed > 0 ? this.speed : 1);

    for (let i = this.items.length - 1; i >= 0; i--) {
      const item = this.items[i];
      item.elapsedMs += scaledDelta;
      if (item.elapsedMs < item.delayMs) continue;

      if (!item.started) {
        item.started = true;
      }
      const activeMs = item.elapsedMs - item.delayMs;
      const t = Math.min(1, activeMs / item.durationMs);
      item.onUpdate(t);

      if (t >= 1) {
        this.items.splice(i, 1);
        if (item.onComplete) item.onComplete();
        item.resolve();
      }
    }
    return this.items.length > 0;
  }

  /** 全アニメーションを最終状態まで進めて即座に終了する */
  finishAll() {
    const list = this.items.splice(0, this.items.length);
    for (const item of list) {
      item.onUpdate(1);
      if (item.onComplete) item.onComplete();
      item.resolve();
    }
  }

  /** 進行中アニメを破棄する（dispose / エンジン切替時） */
  clear() {
    const list = this.items.splice(0, this.items.length);
    for (const item of list) item.resolve();
  }
}
