// =====================================================================
//  共通 3D オブジェクト：カジノチップ（オリジナル手続き生成・スタック対応）
//  - 額面別カラー（10:青 / 25:緑 / 100:黒金 / 500:紅金）
// =====================================================================

import { scaledSegments } from '../quality.js';

export const CHIP_STYLES = Object.freeze({
  10:  { base: '#2c5fd6', stripe: '#eef4ff', center: '#f7f9ff', text: '#17347a' },
  25:  { base: '#1d8a52', stripe: '#e9fff3', center: '#f5fff9', text: '#0f4d2d' },
  100: { base: '#222738', stripe: '#ffd966', center: '#faf5e6', text: '#1f2436' },
  500: { base: '#b5283a', stripe: '#ffe066', center: '#fff7f8', text: '#6e1120' }
});

export const CHIP_DIMENSIONS = Object.freeze({
  radius: 0.46,
  height: 0.115
});

function createChipTopTexture(THREE, value) {
  const style = CHIP_STYLES[value] || CHIP_STYLES[100];
  const size = 256;
  const c = size / 2;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = style.base;
  ctx.fillRect(0, 0, size, size);

  // 外周エッジストライプ（6本）
  ctx.strokeStyle = style.stripe;
  ctx.lineWidth = 22;
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(c + Math.cos(a) * 84, c + Math.sin(a) * 84);
    ctx.lineTo(c + Math.cos(a) * 126, c + Math.sin(a) * 126);
    ctx.stroke();
  }

  // 中央ディスク
  ctx.fillStyle = style.center;
  ctx.beginPath();
  ctx.arc(c, c, 76, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = style.base;
  ctx.lineWidth = 5;
  ctx.setLineDash([10, 8]);
  ctx.beginPath();
  ctx.arc(c, c, 64, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);

  ctx.fillStyle = style.text;
  ctx.font = '800 54px "Segoe UI", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(String(value), c, c + 3);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createChipRimTexture(THREE, value) {
  const style = CHIP_STYLES[value] || CHIP_STYLES[100];
  const w = 512;
  const h = 64;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = style.base;
  ctx.fillRect(0, 0, w, h);

  ctx.fillStyle = style.stripe;
  const stripeW = w / 18;
  for (let i = 0; i < 6; i++) {
    ctx.fillRect((i / 6) * w, 0, stripeW, h);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * 3D チップ資産ファクトリ（ジオメトリ・額面別マテリアル共有）。
 * @param {*} THREE
 * @param {{ qualityConfig?: import('../quality.js').QualityConfig }} [opts]
 */
export function createChipAssetFactory(THREE, opts = {}) {
  const radialSeg = opts.qualityConfig ? scaledSegments(32, opts.qualityConfig, 16) : 28;
  const geometry = new THREE.CylinderGeometry(CHIP_DIMENSIONS.radius, CHIP_DIMENSIONS.radius, CHIP_DIMENSIONS.height, radialSeg);
  /** @type {Map<number, Array<*>>} */
  const matCache = new Map();

  function getMaterials(value) {
    const denom = CHIP_STYLES[value] ? value : 100;
    if (!matCache.has(denom)) {
      const topTex = createChipTopTexture(THREE, denom);
      const rimTex = createChipRimTexture(THREE, denom);
      const rimMat = new THREE.MeshStandardMaterial({ map: rimTex, roughness: 0.42, metalness: 0.08 });
      const capMat = new THREE.MeshStandardMaterial({ map: topTex, roughness: 0.35, metalness: 0.06 });
      matCache.set(denom, [rimMat, capMat, capMat]);
    }
    return matCache.get(denom);
  }

  /** @param {number} [value=100] */
  function createChipMesh(value = 100) {
    const mesh = new THREE.Mesh(geometry, getMaterials(value));
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.position.y = CHIP_DIMENSIONS.height / 2;
    mesh.userData = { value };
    return mesh;
  }

  function dispose() {
    geometry.dispose();
    for (const mats of matCache.values()) {
      const unique = new Set(mats);
      for (const m of unique) {
        if (m.map) m.map.dispose();
        m.dispose();
      }
    }
    matCache.clear();
  }

  return { geometry, createChipMesh, dispose };
}
