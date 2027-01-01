// =====================================================================
//  共通 3D オブジェクト：サイコロ（1〜6 出目対応・オリジナル手続き生成）
//  - BoxGeometry 面割当: [+X:3, -X:4, +Y:1, -Y:6, +Z:2, -Z:5]
//  - animator.js の DICE_FACE_ROTATIONS[1..6] と完全一致
// =====================================================================

import { DICE_FACE_ROTATIONS } from '../animator.js';

const PIP_LAYOUTS = Object.freeze({
  1: [[0.5, 0.5]],
  2: [[0.28, 0.28], [0.72, 0.72]],
  3: [[0.26, 0.26], [0.5, 0.5], [0.74, 0.74]],
  4: [[0.28, 0.28], [0.72, 0.28], [0.28, 0.72], [0.72, 0.72]],
  5: [[0.26, 0.26], [0.74, 0.26], [0.5, 0.5], [0.26, 0.74], [0.74, 0.74]],
  6: [[0.28, 0.24], [0.72, 0.24], [0.28, 0.5], [0.72, 0.5], [0.28, 0.76], [0.72, 0.76]]
});

function createPipFaceTexture(THREE, value, bodyColor = '#f7f3e8') {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = bodyColor;
  ctx.fillRect(0, 0, size, size);

  // 角丸の陰影枠
  ctx.strokeStyle = 'rgba(130, 118, 96, 0.42)';
  ctx.lineWidth = 10;
  ctx.strokeRect(8, 8, size - 16, size - 16);

  const pips = PIP_LAYOUTS[value] || PIP_LAYOUTS[1];
  const radius = value === 1 ? 32 : 21;
  ctx.fillStyle = value === 1 ? '#c92a34' : '#1b2030';

  for (const [nx, ny] of pips) {
    ctx.beginPath();
    ctx.arc(nx * size, ny * size, radius, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/**
 * 3D サイコロを生成する（底面は y = 0 になるよう position.y = size / 2 を設定）。
 * @param {*} THREE
 * @param {{ size?: number, value?: number, bodyColor?: string }} [opts]
 */
export function createDiceMesh(THREE, opts = {}) {
  const size = opts.size ?? 0.96;
  const value = Math.max(1, Math.min(6, Math.round(opts.value ?? 1)));
  const bodyColor = opts.bodyColor || '#f7f3e8';

  // [+X:3, -X:4, +Y:1, -Y:6, +Z:2, -Z:5]
  const faceOrder = [3, 4, 1, 6, 2, 5];
  const materials = faceOrder.map(n => new THREE.MeshStandardMaterial({
    map: createPipFaceTexture(THREE, n, bodyColor),
    roughness: 0.28,
    metalness: 0.05
  }));

  const geo = new THREE.BoxGeometry(size, size, size);
  const mesh = new THREE.Mesh(geo, materials);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.position.y = size / 2;

  const rot = DICE_FACE_ROTATIONS[value];
  mesh.rotation.set(rot.x, rot.y, rot.z);
  mesh.userData = { size, value };
  return mesh;
}
