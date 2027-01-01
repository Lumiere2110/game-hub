// =====================================================================
//  固定カメラ管理（Three.js 自動フレーミング + CSS 2.5D 透視投影算出）
//  - オービット操作を排し、どの画面比率（PC横長・スマホ縦長）でも
//    盤面／テーブルのバウンディングボックス全体が収まるカメラ姿勢を計算。
// =====================================================================

/**
 * @typedef {Object} CameraPresetSpec
 * @property {string} label
 * @property {number} elevDeg - Three.js 仰角（度）
 * @property {number} fov - Three.js 垂直視野角（度）
 * @property {number} cssTiltDeg - CSS rotateX 傾き角（度）
 * @property {number} cssPerspectiveRatio - 盤サイズに対する CSS perspective 比
 */

/** @type {Record<'standard' | 'low' | 'high', CameraPresetSpec>} */
export const CAMERA_PRESETS = Object.freeze({
  standard: Object.freeze({
    label: '標準（固定）',
    elevDeg: 52,
    fov: 36,
    cssTiltDeg: 32,
    cssPerspectiveRatio: 2.15
  }),
  low: Object.freeze({
    label: 'ローアングル',
    elevDeg: 36,
    fov: 35,
    cssTiltDeg: 44,
    cssPerspectiveRatio: 1.88
  }),
  high: Object.freeze({
    label: 'ハイアングル',
    elevDeg: 68,
    fov: 34,
    cssTiltDeg: 16,
    cssPerspectiveRatio: 2.6
  })
});

/**
 * @typedef {Object} SceneBounds
 * @property {number} halfX
 * @property {number} halfZ
 * @property {number} minY
 * @property {number} maxY
 * @property {number} [targetY]
 * @property {number} [targetZ]
 * @property {number} [margin] - 画面占有率（既定 0.90）
 */

/**
 * Three.js 固定カメラの最適位置・注視点・FOVを解析的に算出する（DOM/Three非依存・単体テスト可能）。
 * @param {SceneBounds} bounds
 * @param {number} aspect - width / height
 * @param {'standard' | 'low' | 'high'} [presetKey='standard']
 * @returns {{ position: {x:number,y:number,z:number}, target: {x:number,y:number,z:number}, fov: number, distance: number, elevDeg: number }}
 */
export function computeFixedCameraPose(bounds, aspect, presetKey = 'standard') {
  const preset = CAMERA_PRESETS[presetKey] || CAMERA_PRESETS.standard;
  const safeAspect = Math.max(0.35, Number.isFinite(aspect) && aspect > 0 ? aspect : 1);
  const elevRad = (preset.elevDeg * Math.PI) / 180;

  // カメラへの単位方向ベクトル (target -> camera)
  const dirY = Math.sin(elevRad);
  const dirZ = Math.cos(elevRad);

  // カメラ上方向単位ベクトル: dir × right(1,0,0) = (0, cos, -sin)
  const upY = Math.cos(elevRad);
  const upZ = -Math.sin(elevRad);

  const target = {
    x: 0,
    y: bounds.targetY ?? -0.25,
    z: bounds.targetZ ?? (preset.elevDeg < 45 ? 0.25 : 0.08)
  };

  const vFovRad = (preset.fov * Math.PI) / 180;
  const tanV = Math.tan(vFovRad / 2);
  const tanH = tanV * safeAspect;
  const margin = bounds.margin ?? 0.90;

  let minDist = 6;
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      for (const y of [bounds.minY, bounds.maxY]) {
        const px = sx * bounds.halfX - target.x;
        const py = y - target.y;
        const pz = sz * bounds.halfZ - target.z;

        const xC = Math.abs(px);
        const yC = Math.abs(py * upY + pz * upZ);
        const zC = py * dirY + pz * dirZ;

        const dH = xC / (margin * tanH) + zC;
        const dV = yC / (margin * tanV) + zC;
        if (dH > minDist) minDist = dH;
        if (dV > minDist) minDist = dV;
      }
    }
  }

  return {
    position: {
      x: target.x,
      y: target.y + dirY * minDist,
      z: target.z + dirZ * minDist
    },
    target,
    fov: preset.fov,
    distance: minDist,
    elevDeg: preset.elevDeg
  };
}

/**
 * CSS 2.5D ステージのレスポンシブサイズ・厚み・perspective を算出する。
 * @param {number} width
 * @param {number} height
 * @param {'standard' | 'low' | 'high'} [presetKey='standard']
 * @param {number} [boardAspect=1] - width / height（正方形ボード=1、テーブル=1.35等）
 * @returns {{ boardWidth: number, boardHeight: number, depthPx: number, tiltDeg: number, perspectivePx: number, offsetYPx: number }}
 */
export function computeCssStageMetrics(width, height, presetKey = 'standard', boardAspect = 1) {
  const preset = CAMERA_PRESETS[presetKey] || CAMERA_PRESETS.standard;
  const w = Math.max(220, width);
  const h = Math.max(220, height);
  const tiltRad = (preset.cssTiltDeg * Math.PI) / 180;

  const widthSafety = preset.cssTiltDeg >= 40 ? 0.80 : 0.86;
  const projHeightFactor = Math.cos(tiltRad) + 0.14;

  const maxWByContainer = w * widthSafety;
  const maxHByContainer = (h * 0.86) / Math.max(0.55, projHeightFactor);

  let boardWidth = maxWByContainer;
  let boardHeight = boardWidth / boardAspect;
  if (boardHeight > maxHByContainer) {
    boardHeight = maxHByContainer;
    boardWidth = boardHeight * boardAspect;
  }

  boardWidth = Math.max(200, Math.floor(boardWidth));
  boardHeight = Math.max(180, Math.floor(boardHeight));
  const depthPx = Math.max(10, Math.round(Math.min(boardWidth, boardHeight) * 0.052));
  const perspectivePx = Math.round(Math.max(boardWidth, boardHeight) * preset.cssPerspectiveRatio);

  return {
    boardWidth,
    boardHeight,
    depthPx,
    tiltDeg: preset.cssTiltDeg,
    perspectivePx,
    offsetYPx: Math.round(-depthPx * 0.45)
  };
}
