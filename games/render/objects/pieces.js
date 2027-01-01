// =====================================================================
//  共通 3D オブジェクト：汎用の駒（チェス・将棋・軍議・ルドー等に展開可能）
//  オリジナル幾何形状：
//   - 'pawn'      : 旋盤成形の汎用ポーン駒（チェス・すごろく・ルドー）
//   - 'wedge'     : 五角形傾斜タイル駒（将棋・和風盤面ゲーム、ラベル描画可）
//   - 'stackable' : 積み重ね対応円柱駒（軍議等の多段スタック対応）
// =====================================================================

import { scaledSegments } from '../quality.js';

function createLabelTexture(THREE, label, bgColor, textColor) {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = bgColor;
  ctx.fillRect(0, 0, size, size);

  ctx.strokeStyle = 'rgba(0,0,0,0.22)';
  ctx.lineWidth = 8;
  ctx.strokeRect(12, 12, size - 24, size - 24);

  if (label) {
    ctx.fillStyle = textColor;
    ctx.font = '700 132px "Hiragino Kaku Gothic ProN", "Yu Gothic", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, size / 2, size / 2 + 6);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * 汎用 3D 駒を生成する（底面は y = 0）。
 * @param {*} THREE
 * @param {Object} [opts]
 * @param {'pawn' | 'wedge' | 'stackable'} [opts.variant='pawn']
 * @param {number} [opts.color=0x4f78ff]
 * @param {string} [opts.label='']
 * @param {number} [opts.scale=1]
 * @param {import('../quality.js').QualityConfig} [opts.qualityConfig]
 */
export function createGenericPiece(THREE, opts = {}) {
  const variant = opts.variant || 'pawn';
  const color = opts.color ?? 0x4f78ff;
  const scale = opts.scale ?? 1;
  const radialSeg = opts.qualityConfig ? scaledSegments(28, opts.qualityConfig, 14) : 24;

  const group = new THREE.Group();
  group.name = `generic-piece-${variant}`;

  if (variant === 'pawn') {
    const profile = [
      new THREE.Vector2(0.001, 0),
      new THREE.Vector2(0.38, 0),
      new THREE.Vector2(0.38, 0.09),
      new THREE.Vector2(0.28, 0.16),
      new THREE.Vector2(0.16, 0.56),
      new THREE.Vector2(0.23, 0.64),
      new THREE.Vector2(0.14, 0.72),
      new THREE.Vector2(0.24, 0.90),
      new THREE.Vector2(0.21, 1.08),
      new THREE.Vector2(0.001, 1.15)
    ];
    const geo = new THREE.LatheGeometry(profile, radialSeg);
    const mat = new THREE.MeshStandardMaterial({ color, roughness: 0.32, metalness: 0.12 });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
  } else if (variant === 'wedge') {
    // 将棋・和風ボード向けのオリジナル傾斜五角駒
    const shape = new THREE.Shape();
    shape.moveTo(-0.36, -0.44);
    shape.lineTo(0.36, -0.44);
    shape.lineTo(0.31, 0.24);
    shape.lineTo(0, 0.46);
    shape.lineTo(-0.31, 0.24);
    shape.closePath();

    const geo = new THREE.ExtrudeGeometry(shape, {
      depth: 0.22,
      bevelEnabled: true,
      bevelThickness: 0.03,
      bevelSize: 0.025,
      bevelSegments: 2
    });
    geo.rotateX(-Math.PI / 2);
    const woodMat = new THREE.MeshStandardMaterial({ color: opts.color ?? 0xe8c488, roughness: 0.45, metalness: 0.04 });
    const mesh = new THREE.Mesh(geo, woodMat);
    mesh.position.y = 0.03;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);

    if (opts.label) {
      const lblTex = createLabelTexture(THREE, opts.label, '#ebd09a', '#1b140d');
      const plate = new THREE.Mesh(
        new THREE.PlaneGeometry(0.46, 0.56).rotateX(-Math.PI / 2),
        new THREE.MeshBasicMaterial({ map: lblTex, transparent: true })
      );
      plate.position.set(0, 0.285, 0.02);
      group.add(plate);
    }
  } else {
    // stackable（軍議などの多段積み駒）
    const height = 0.24;
    const cyl = new THREE.Mesh(
      new THREE.CylinderGeometry(0.40, 0.42, height, radialSeg),
      new THREE.MeshStandardMaterial({ color, roughness: 0.36, metalness: 0.08 })
    );
    cyl.position.y = height / 2;
    cyl.castShadow = true;
    cyl.receiveShadow = true;
    group.add(cyl);

    if (opts.label) {
      const hex = '#' + (color & 0xffffff).toString(16).padStart(6, '0');
      const lblTex = createLabelTexture(THREE, opts.label, hex, '#fff8e8');
      const cap = new THREE.Mesh(
        new THREE.CircleGeometry(0.35, radialSeg).rotateX(-Math.PI / 2),
        new THREE.MeshBasicMaterial({ map: lblTex })
      );
      cap.position.y = height + 0.005;
      group.add(cap);
    }
  }

  group.scale.setScalar(scale);
  return group;
}
