// =====================================================================
//  描画品質・照明・影・解像度（DPR）プリセット管理
//  - high: デスクトップ向け高精細（2048px ソフトシャドウ、DPR上限2）
//  - medium: 標準バランス（1024px シャドウ、DPR上限1.5）
//  - low: 低負荷モード（影無効、アンチエイリアス無効、DPR上限1.0、分割数削減）
// =====================================================================

/**
 * @typedef {Object} QualityConfig
 * @property {'high' | 'medium' | 'low'} key
 * @property {string} label
 * @property {number} dprCap
 * @property {boolean} antialias
 * @property {boolean} shadows
 * @property {number} shadowMapSize
 * @property {number} segmentScale
 * @property {number} textureSize
 * @property {boolean} rimLight
 * @property {boolean} enableRipples
 */

/** @type {Record<'high' | 'medium' | 'low', QualityConfig>} */
export const QUALITY_PRESETS = Object.freeze({
  high: Object.freeze({
    key: 'high',
    label: '高画質',
    dprCap: 2.0,
    antialias: true,
    shadows: true,
    shadowMapSize: 2048,
    segmentScale: 1.0,
    textureSize: 1024,
    rimLight: true,
    enableRipples: true
  }),
  medium: Object.freeze({
    key: 'medium',
    label: '標準',
    dprCap: 1.5,
    antialias: true,
    shadows: true,
    shadowMapSize: 1024,
    segmentScale: 0.85,
    textureSize: 1024,
    rimLight: true,
    enableRipples: true
  }),
  low: Object.freeze({
    key: 'low',
    label: '低負荷',
    dprCap: 1.0,
    antialias: false,
    shadows: false,
    shadowMapSize: 0,
    segmentScale: 0.6,
    textureSize: 512,
    rimLight: false,
    enableRipples: false
  })
});

/**
 * 品質キーから設定を取得する（不正値時は medium）。
 * @param {string} [preset]
 * @returns {QualityConfig}
 */
export function resolveQualityConfig(preset = 'medium') {
  return QUALITY_PRESETS[preset] || QUALITY_PRESETS.medium;
}

/**
 * 端末 DPR と品質プリセットから実適用 DPR を計算する。
 * @param {QualityConfig} config
 * @param {number} [devicePixelRatio]
 * @returns {number}
 */
export function computeEffectiveDpr(config, devicePixelRatio = 1) {
  const safe = Number.isFinite(devicePixelRatio) && devicePixelRatio > 0 ? devicePixelRatio : 1;
  return Math.min(safe, config.dprCap);
}

/**
 * 品質スケールに応じたメッシュ分割数を算出する（最小値保証）。
 * @param {number} baseSegments
 * @param {QualityConfig} config
 * @param {number} [minSegments=8]
 * @returns {number}
 */
export function scaledSegments(baseSegments, config, minSegments = 8) {
  return Math.max(minSegments, Math.round(baseSegments * config.segmentScale));
}
