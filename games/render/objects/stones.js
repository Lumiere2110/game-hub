// =====================================================================
//  共通 3D オブジェクト：白黒の石（碁石 + オセロ両面ディスク）
//  - 碁石（五目並べ／囲碁）：両凸楕円体＋接地影、InstancedMesh バッチ対応
//  - オセロ石：LatheGeometry による丸み付き黒白両面ディスク（反転アニメ対応）
// =====================================================================

import { scaledSegments } from '../quality.js';

/** 接地影用の柔らかい放射グラデーションテクスチャ */
export function createContactShadowTexture(THREE) {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  const g = ctx.createRadialGradient(size / 2, size / 2, size * 0.1, size / 2, size / 2, size * 0.5);
  g.addColorStop(0, 'rgba(0, 0, 0, 0.55)');
  g.addColorStop(0.58, 'rgba(0, 0, 0, 0.24)');
  g.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  return new THREE.CanvasTexture(canvas);
}

/**
 * 碁石（両凸石）の共有ジオメトリ・マテリアルセットを生成する。
 * @param {*} THREE
 * @param {{ radius?: number, squashY?: number, qualityConfig?: import('../quality.js').QualityConfig }} [opts]
 */
export function createGoStoneAssets(THREE, opts = {}) {
  const radius = opts.radius ?? 0.455;
  const squashY = opts.squashY ?? 0.43;
  const wSeg = opts.qualityConfig ? scaledSegments(28, opts.qualityConfig, 14) : 24;
  const hSeg = opts.qualityConfig ? scaledSegments(18, opts.qualityConfig, 10) : 16;

  const geometry = new THREE.SphereGeometry(radius, wSeg, hSeg);
  geometry.scale(1, squashY, 1);

  const contactGeometry = new THREE.PlaneGeometry(radius * 2.32, radius * 2.32).rotateX(-Math.PI / 2);
  const contactTexture = createContactShadowTexture(THREE);
  const contactMaterial = new THREE.MeshBasicMaterial({
    map: contactTexture,
    transparent: true,
    depthWrite: false,
    opacity: 0.84
  });

  const blackMaterial = new THREE.MeshStandardMaterial({ color: 0x1b202b, roughness: 0.30, metalness: 0.10 });
  const whiteMaterial = new THREE.MeshStandardMaterial({ color: 0xf4efe4, roughness: 0.22, metalness: 0.04 });
  const ghostBlackMaterial = new THREE.MeshStandardMaterial({
    color: 0x1e2536, roughness: 0.35, transparent: true, opacity: 0.56, depthWrite: false
  });
  const ghostWhiteMaterial = new THREE.MeshStandardMaterial({
    color: 0xffffff, roughness: 0.25, transparent: true, opacity: 0.62, depthWrite: false
  });

  return {
    radius,
    restY: radius * squashY,
    geometry,
    contactGeometry,
    contactTexture,
    contactMaterial,
    blackMaterial,
    whiteMaterial,
    ghostBlackMaterial,
    ghostWhiteMaterial
  };
}

/**
 * 単体の碁石グループ（落下アニメ中やショーケース用）を生成する。
 * @param {*} THREE
 * @param {ReturnType<typeof createGoStoneAssets>} assets
 * @param {'black' | 'white'} color
 */
export function createGoStoneMesh(THREE, assets, color = 'black') {
  const group = new THREE.Group();
  const contact = new THREE.Mesh(assets.contactGeometry, assets.contactMaterial);
  contact.position.y = 0.005;
  group.add(contact);

  const stone = new THREE.Mesh(assets.geometry, color === 'black' ? assets.blackMaterial : assets.whiteMaterial);
  stone.position.y = assets.restY;
  stone.castShadow = true;
  stone.receiveShadow = true;
  group.add(stone);

  group.userData = { color, stoneMesh: stone, contactMesh: contact };
  return group;
}

/**
 * オセロ用の黒白両面ディスク資産（LatheGeometry による角丸成形）を生成する。
 * @param {*} THREE
 * @param {{ radius?: number, height?: number, qualityConfig?: import('../quality.js').QualityConfig }} [opts]
 */
export function createOthelloDiscAssets(THREE, opts = {}) {
  const radius = opts.radius ?? 0.41;
  const height = opts.height ?? 0.145;
  const half = height / 2;
  const round = 0.045;
  const radialSeg = opts.qualityConfig ? scaledSegments(40, opts.qualityConfig, 20) : 36;

  const outline = [new THREE.Vector2(radius, 0)];
  for (let i = 0; i <= 6; i++) {
    const a = (i / 6) * (Math.PI / 2);
    outline.push(new THREE.Vector2(radius - round + Math.cos(a) * round, half - round + Math.sin(a) * round));
  }
  outline.push(new THREE.Vector2(0, half));

  const topGeo = new THREE.LatheGeometry(outline, radialSeg);
  const bottomGeo = topGeo.clone().rotateX(Math.PI);

  const blackMaterial = new THREE.MeshStandardMaterial({ color: 0x161922, roughness: 0.32, metalness: 0.08 });
  const whiteMaterial = new THREE.MeshStandardMaterial({ color: 0xf4f2ea, roughness: 0.28, metalness: 0.04 });

  return {
    radius,
    height,
    restY: half,
    topGeo,
    bottomGeo,
    blackMaterial,
    whiteMaterial
  };
}

/**
 * 両面オセロ石メッシュを生成（X軸回転 0 = 黒上、Math.PI = 白上）。
 * @param {*} THREE
 * @param {ReturnType<typeof createOthelloDiscAssets>} assets
 * @param {'black' | 'white'} [face='black']
 */
export function createOthelloDiscMesh(THREE, assets, face = 'black') {
  const group = new THREE.Group();
  const top = new THREE.Mesh(assets.topGeo, assets.blackMaterial);
  top.castShadow = true;
  top.receiveShadow = true;
  const bottom = new THREE.Mesh(assets.bottomGeo, assets.whiteMaterial);
  bottom.castShadow = true;
  bottom.receiveShadow = true;
  group.add(top, bottom);

  group.position.y = assets.restY;
  group.rotation.x = face === 'black' ? 0 : Math.PI;
  group.userData = { face };
  return group;
}
