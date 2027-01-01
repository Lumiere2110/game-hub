// =====================================================================
//  共通 3D オブジェクト：将棋駒・チェス立体駒6種・多段積み駒（軍議）・ルドー駒・汎用駒
//  すべて市販作品の複製を行わないオリジナル幾何形状＆手続き生成テクスチャ。
// =====================================================================

import { scaledSegments } from '../quality.js';

export const SHOGI_LABELS = Object.freeze({
  k:  { normal: '玉', promoted: '王' },
  r:  { normal: '飛', promoted: '龍' },
  b:  { normal: '角', promoted: '馬' },
  g:  { normal: '金', promoted: '金' },
  s:  { normal: '銀', promoted: '全' },
  n:  { normal: '桂', promoted: '圭' },
  l:  { normal: '香', promoted: '杏' },
  p:  { normal: '歩', promoted: 'と' }
});

export const LUDO_COLORS = Object.freeze({
  red: 0xd93848,
  blue: 0x2f6ee8,
  green: 0x1ea15d,
  yellow: 0xe6b422
});

function createKanjiPlateTexture(THREE, label, { bg = '#ebd09a', fg = '#1b140d', border = 'rgba(0,0,0,0.2)', circular = false } = {}) {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, size, size);

  ctx.strokeStyle = border;
  ctx.lineWidth = 8;
  if (circular) {
    ctx.beginPath();
    ctx.arc(size / 2, size / 2, size * 0.44, 0, Math.PI * 2);
    ctx.stroke();
  } else {
    ctx.strokeRect(12, 12, size - 24, size - 24);
  }

  if (label) {
    ctx.fillStyle = fg;
    const fontSize = label.length > 1 ? 92 : 136;
    ctx.font = `700 ${fontSize}px "Hiragino Kaku Gothic ProN", "Yu Gothic", serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, size / 2, size / 2 + 6);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * 将棋の駒（先端に向かって薄くなる実物風テーパー五角駒＋成駒朱字対応）。
 * @param {*} THREE
 * @param {{ type?: 'k'|'r'|'b'|'g'|'s'|'n'|'l'|'p', label?: string, promoted?: boolean, side?: 's'|'g', scale?: number }} [opts]
 */
export function createShogiPiece(THREE, opts = {}) {
  const type = opts.type || 'p';
  const promoted = !!opts.promoted;
  const side = opts.side || 's';
  const scale = opts.scale ?? 1;
  const meta = SHOGI_LABELS[type] || SHOGI_LABELS.p;
  const label = opts.label || (promoted ? meta.promoted : (type === 'k' && side === 'g' ? '王' : meta.normal));

  const group = new THREE.Group();
  group.name = `shogi-piece-${type}`;

  // 五角形プロファイル（+Z 手前が広く、-Z 先端が尖る）
  const shape = new THREE.Shape();
  shape.moveTo(-0.36, -0.44);
  shape.lineTo(0.36, -0.44);
  shape.lineTo(0.30, 0.22);
  shape.lineTo(0, 0.46);
  shape.lineTo(-0.30, 0.22);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.24,
    bevelEnabled: true,
    bevelThickness: 0.028,
    bevelSize: 0.022,
    bevelSegments: 2
  });
  geo.rotateX(-Math.PI / 2);

  // 先端方向 (-Z) に向かって高さをわずかに薄くテーパー変形（実物将棋駒の傾斜）
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    const z = pos.getZ(i);
    if (y > 0.04) {
      const t = Math.max(0, Math.min(1, (0.46 - z) / 0.92)); // 先端ほど 1
      pos.setY(i, y * (1 - t * 0.34));
    }
  }
  geo.computeVertexNormals();

  const woodMat = new THREE.MeshStandardMaterial({ color: 0xe7c589, roughness: 0.42, metalness: 0.04 });
  const body = new THREE.Mesh(geo, woodMat);
  body.position.y = 0.028;
  body.castShadow = true;
  body.receiveShadow = true;
  group.add(body);

  // 天面傾斜に合わせた文字プレート
  const tex = createKanjiPlateTexture(THREE, label, {
    bg: '#ebd09a',
    fg: promoted ? '#b8242e' : '#1b140d',
    border: 'rgba(120, 74, 24, 0.14)'
  });
  const plate = new THREE.Mesh(
    new THREE.PlaneGeometry(0.46, 0.54).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ map: tex, transparent: true })
  );
  plate.position.set(0, 0.262, 0.02);
  plate.rotation.x = -0.10; // 手前(+Z)が高く先端(-Z)が低いテーパー傾斜角に合わせる
  group.add(plate);

  if (side === 'g') group.rotation.y = Math.PI;
  group.scale.setScalar(scale);
  return group;
}

/**
 * チェスの立体駒（全6種：king / queen / rook / bishop / knight / pawn のオリジナル幾何形状）。
 * @param {*} THREE
 * @param {{ type?: 'k'|'q'|'r'|'b'|'n'|'p', color?: 'w'|'b', scale?: number, qualityConfig?: import('../quality.js').QualityConfig }} [opts]
 */
export function createChessPiece(THREE, opts = {}) {
  const type = opts.type || 'p';
  const isWhite = opts.color !== 'b';
  const scale = opts.scale ?? 1;
  const seg = opts.qualityConfig ? scaledSegments(28, opts.qualityConfig, 14) : 24;

  const mat = new THREE.MeshStandardMaterial({
    color: isWhite ? 0xf3ede0 : 0x222736,
    roughness: isWhite ? 0.28 : 0.34,
    metalness: isWhite ? 0.06 : 0.14
  });
  const accentMat = new THREE.MeshStandardMaterial({
    color: isWhite ? 0xd8c398 : 0x6f7c9e,
    roughness: 0.32,
    metalness: 0.25
  });

  const group = new THREE.Group();
  group.name = `chess-piece-${type}-${isWhite ? 'w' : 'b'}`;

  const addLathe = (pts) => {
    const mesh = new THREE.Mesh(
      new THREE.LatheGeometry(pts.map(([x, y]) => new THREE.Vector2(x, y)), seg),
      mat
    );
    mesh.castShadow = mesh.receiveShadow = true;
    group.add(mesh);
  };

  if (type === 'p') {
    addLathe([[0.001,0],[0.34,0],[0.34,0.08],[0.24,0.16],[0.14,0.52],[0.21,0.58],[0.12,0.65],[0.22,0.82],[0.17,0.96],[0.001,1.02]]);
  } else if (type === 'r') {
    addLathe([[0.001,0],[0.38,0],[0.38,0.1],[0.28,0.2],[0.22,0.82],[0.30,0.92],[0.30,1.06],[0.001,1.06]]);
    // 城壁の胸壁（4基）
    const merlonGeo = new THREE.BoxGeometry(0.14, 0.14, 0.14);
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
      const m = new THREE.Mesh(merlonGeo, mat);
      m.position.set(Math.cos(a) * 0.22, 1.12, Math.sin(a) * 0.22);
      m.castShadow = true;
      group.add(m);
    }
  } else if (type === 'n') {
    // 台座＋オリジナル幾何学シルエットのナイト頭部
    addLathe([[0.001,0],[0.38,0],[0.38,0.1],[0.28,0.22],[0.22,0.44],[0.001,0.44]]);
    const neck = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.56, 0.34), mat);
    neck.position.set(0, 0.68, 0.04);
    neck.rotation.x = -0.18;
    neck.castShadow = true;
    const snout = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.22, 0.42), mat);
    snout.position.set(0, 0.94, -0.16);
    snout.rotation.x = 0.26;
    snout.castShadow = true;
    const crest = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.24, 6), accentMat);
    crest.position.set(0, 1.12, 0.04);
    crest.castShadow = true;
    group.add(neck, snout, crest);
  } else if (type === 'b') {
    addLathe([[0.001,0],[0.38,0],[0.38,0.1],[0.27,0.2],[0.17,0.72],[0.26,0.82],[0.22,1.08],[0.12,1.24],[0.001,1.30]]);
    const finial = new THREE.Mesh(new THREE.SphereGeometry(0.08, 12, 10), accentMat);
    finial.position.y = 1.34;
    finial.castShadow = true;
    group.add(finial);
  } else if (type === 'q') {
    addLathe([[0.001,0],[0.40,0],[0.40,0.1],[0.29,0.22],[0.18,0.86],[0.30,1.02],[0.26,1.24],[0.32,1.36],[0.001,1.32]]);
    const crown = new THREE.Mesh(new THREE.SphereGeometry(0.10, 14, 10), accentMat);
    crown.position.y = 1.44;
    crown.castShadow = true;
    group.add(crown);
  } else {
    // king
    addLathe([[0.001,0],[0.42,0],[0.42,0.11],[0.30,0.24],[0.19,0.92],[0.31,1.10],[0.28,1.34],[0.001,1.36]]);
    const vBar = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.30, 0.09), accentMat);
    vBar.position.y = 1.52;
    const hBar = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.08, 0.09), accentMat);
    hBar.position.y = 1.56;
    vBar.castShadow = hBar.castShadow = true;
    group.add(vBar, hBar);
  }

  group.scale.setScalar(scale);
  return group;
}

/**
 * 軍議などの多段積み駒（1〜3段の物理スタック生成）。
 * @param {*} THREE
 * @param {Array<{ color?: 's'|'g'|number, label?: string }>} stack - 下から上への駒配列（最大3段）
 * @param {{ tierHeight?: number, scale?: number, qualityConfig?: import('../quality.js').QualityConfig }} [opts]
 */
export function createStackedPieceGroup(THREE, stack, opts = {}) {
  const tierH = opts.tierHeight ?? 0.24;
  const seg = opts.qualityConfig ? scaledSegments(26, opts.qualityConfig, 14) : 24;
  const group = new THREE.Group();
  group.name = `stacked-piece-tier-${stack.length}`;

  stack.forEach((item, idx) => {
    const isTop = idx === stack.length - 1;
    const colorHex = typeof item.color === 'number'
      ? item.color
      : (item.color === 'g' ? 0x9e3244 : 0xe5d3b3);
    const fg = item.color === 'g' ? '#fff4e6' : '#261418';

    const disc = new THREE.Mesh(
      new THREE.CylinderGeometry(0.39 - idx * 0.015, 0.41 - idx * 0.015, tierH * 0.92, seg),
      new THREE.MeshStandardMaterial({ color: colorHex, roughness: 0.35, metalness: 0.08 })
    );
    disc.position.y = idx * tierH + (tierH * 0.46);
    disc.castShadow = disc.receiveShadow = true;
    group.add(disc);

    // 段差を視認しやすくする細い金縁リング
    const rim = new THREE.Mesh(
      new THREE.TorusGeometry(0.395 - idx * 0.015, 0.014, 8, seg).rotateX(Math.PI / 2),
      new THREE.MeshStandardMaterial({ color: 0xd9b36c, roughness: 0.3, metalness: 0.4 })
    );
    rim.position.y = (idx + 1) * tierH - 0.02;
    group.add(rim);

    if (isTop && item.label) {
      const bgHex = '#' + (colorHex & 0xffffff).toString(16).padStart(6, '0');
      const tex = createKanjiPlateTexture(THREE, item.label, { bg: bgHex, fg, border: 'rgba(217,179,108,0.5)', circular: true });
      const cap = new THREE.Mesh(
        new THREE.CircleGeometry(0.34, seg).rotateX(-Math.PI / 2),
        new THREE.MeshBasicMaterial({ map: tex })
      );
      cap.position.y = (idx + 1) * tierH + 0.004;
      group.add(cap);
    }
  });

  group.scale.setScalar(opts.scale ?? 1);
  return group;
}

/**
 * ルドー用の光沢 4 色ポーン駒。
 * @param {*} THREE
 * @param {{ team?: 'red'|'blue'|'green'|'yellow', color?: number, scale?: number, qualityConfig?: import('../quality.js').QualityConfig }} [opts]
 */
export function createLudoPawn(THREE, opts = {}) {
  const color = opts.color ?? LUDO_COLORS[opts.team || 'red'] ?? LUDO_COLORS.red;
  const seg = opts.qualityConfig ? scaledSegments(28, opts.qualityConfig, 14) : 24;
  const profile = [
    [0.001, 0], [0.36, 0], [0.36, 0.09], [0.27, 0.16],
    [0.15, 0.54], [0.22, 0.62], [0.13, 0.70], [0.24, 0.88], [0.19, 1.04], [0.001, 1.12]
  ].map(([x, y]) => new THREE.Vector2(x, y));

  const group = new THREE.Group();
  const body = new THREE.Mesh(
    new THREE.LatheGeometry(profile, seg),
    new THREE.MeshStandardMaterial({ color, roughness: 0.2, metalness: 0.12 })
  );
  body.castShadow = body.receiveShadow = true;
  const baseRing = new THREE.Mesh(
    new THREE.TorusGeometry(0.36, 0.025, 10, seg).rotateX(Math.PI / 2),
    new THREE.MeshStandardMaterial({ color: 0xfff8e6, roughness: 0.3, metalness: 0.25 })
  );
  baseRing.position.y = 0.04;
  group.add(body, baseRing);
  group.scale.setScalar(opts.scale ?? 1);
  return group;
}

/**
 * 汎用 3D 駒ファクトリ（後方互換＋新駒統合窓口）。
 * @param {*} THREE
 * @param {Object} [opts]
 */
export function createGenericPiece(THREE, opts = {}) {
  const variant = opts.variant || 'pawn';
  if (variant === 'wedge' || variant === 'shogi') {
    return createShogiPiece(THREE, { label: opts.label, promoted: opts.promoted, side: opts.side, scale: opts.scale });
  }
  if (variant === 'stackable') {
    return createStackedPieceGroup(THREE, [{ color: opts.color ?? 0xa63a4b, label: opts.label }], opts);
  }
  if (variant === 'chess') {
    return createChessPiece(THREE, opts);
  }
  if (variant === 'ludo') {
    return createLudoPawn(THREE, opts);
  }
  return createLudoPawn(THREE, { color: opts.color ?? 0x4f78ff, scale: opts.scale, qualityConfig: opts.qualityConfig });
}
