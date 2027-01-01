// =====================================================================
//  共通 3D オブジェクト：トランプ（オリジナル手続き生成テクスチャ）
//  - 表（ランク＋スート）とオリジナル幾何学裏面、厚み付き 3D カード
//  - 観戦用マスキング対応：rank/suit 未指定または hidden 時は裏面テクスチャのみ生成し
//    非公開カードの値を GPU テクスチャへ一切書き込まない
// =====================================================================

const SUIT_META = Object.freeze({
  S: { symbol: '♠', color: '#181c28' },
  H: { symbol: '♥', color: '#c82834' },
  D: { symbol: '♦', color: '#c82834' },
  C: { symbol: '♣', color: '#181c28' },
  '♠': { symbol: '♠', color: '#181c28' },
  '♥': { symbol: '♥', color: '#c82834' },
  '♦': { symbol: '♦', color: '#c82834' },
  '♣': { symbol: '♣', color: '#181c28' }
});

export const CARD_DIMENSIONS = Object.freeze({
  width: 1.38,
  thickness: 0.036,
  depth: 1.96
});

function createCardBackTexture(THREE) {
  const w = 256;
  const h = 364;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');

  // 外枠（アイボリー）
  ctx.fillStyle = '#f6f3ea';
  ctx.fillRect(0, 0, w, h);

  // 内側（game-hub コズミックネイビー）
  const pad = 14;
  const g = ctx.createLinearGradient(pad, pad, w - pad, h - pad);
  g.addColorStop(0, '#222d63');
  g.addColorStop(0.5, '#151c42');
  g.addColorStop(1, '#263370');
  ctx.fillStyle = g;
  ctx.fillRect(pad, pad, w - pad * 2, h - pad * 2);

  // ゴールド幾何学ダイヤ格子（オリジナル模様）
  ctx.strokeStyle = 'rgba(255, 218, 118, 0.45)';
  ctx.lineWidth = 2;
  ctx.strokeRect(pad + 8, pad + 8, w - (pad + 8) * 2, h - (pad + 8) * 2);

  ctx.save();
  ctx.beginPath();
  ctx.rect(pad + 12, pad + 12, w - (pad + 12) * 2, h - (pad + 12) * 2);
  ctx.clip();
  ctx.strokeStyle = 'rgba(140, 176, 255, 0.28)';
  ctx.lineWidth = 1.5;
  for (let y = -h; y < h * 2; y += 26) {
    ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y + w); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(w, y); ctx.lineTo(0, y + w); ctx.stroke();
  }
  ctx.restore();

  // 中央エンブレム
  ctx.fillStyle = '#151c42';
  ctx.strokeStyle = '#ffd976';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(w / 2, h / 2 - 44);
  ctx.lineTo(w / 2 + 34, h / 2);
  ctx.lineTo(w / 2, h / 2 + 44);
  ctx.lineTo(w / 2 - 34, h / 2);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#ffe066';
  ctx.font = '700 22px "Segoe UI", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('GH', w / 2, h / 2 + 1);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function createCardFrontTexture(THREE, rank, suit) {
  const w = 256;
  const h = 364;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');

  const meta = SUIT_META[suit] || SUIT_META.S;

  ctx.fillStyle = '#fbfaf5';
  ctx.fillRect(0, 0, w, h);

  ctx.strokeStyle = '#d8d2c3';
  ctx.lineWidth = 6;
  ctx.strokeRect(5, 5, w - 10, h - 10);

  // 左上インデックス
  ctx.fillStyle = meta.color;
  ctx.font = '700 44px "Segoe UI", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(String(rank), 40, 44);
  ctx.font = '40px "Segoe UI", sans-serif';
  ctx.fillText(meta.symbol, 40, 88);

  // 右下反転インデックス
  ctx.save();
  ctx.translate(w, h);
  ctx.rotate(Math.PI);
  ctx.font = '700 44px "Segoe UI", sans-serif';
  ctx.fillText(String(rank), 40, 44);
  ctx.font = '40px "Segoe UI", sans-serif';
  ctx.fillText(meta.symbol, 40, 88);
  ctx.restore();

  // 中央フレーム＆大きなスート/絵札表示
  ctx.strokeStyle = 'rgba(24, 28, 40, 0.1)';
  ctx.lineWidth = 2;
  ctx.strokeRect(56, 72, w - 112, h - 144);

  const isCourt = rank === 'J' || rank === 'Q' || rank === 'K' || rank === 'A';
  ctx.fillStyle = meta.color;
  ctx.font = isCourt ? '700 96px "Segoe UI", sans-serif' : '112px "Segoe UI", sans-serif';
  ctx.fillText(isCourt ? `${rank}` : meta.symbol, w / 2, h / 2 - (isCourt ? 20 : 0));
  if (isCourt) {
    ctx.font = '56px "Segoe UI", sans-serif';
    ctx.fillText(meta.symbol, w / 2, h / 2 + 52);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/**
 * 3D トランプ資産マネージャ（共有ジオメトリ・テクスチャキャッシュ付き）。
 * @param {*} THREE
 */
export function createCardAssetFactory(THREE) {
  const { width, thickness, depth } = CARD_DIMENSIONS;
  const geometry = new THREE.BoxGeometry(width, thickness, depth);
  const edgeMaterial = new THREE.MeshStandardMaterial({ color: 0xeae5d9, roughness: 0.55 });
  const backTexture = createCardBackTexture(THREE);
  const backMaterial = new THREE.MeshStandardMaterial({ map: backTexture, roughness: 0.42, metalness: 0.05 });

  /** @type {Map<string, *>} */
  const frontCache = new Map();

  function getFrontMaterial(rank, suit) {
    const key = `${rank}_${suit}`;
    if (!frontCache.has(key)) {
      const tex = createCardFrontTexture(THREE, rank, suit);
      frontCache.set(key, new THREE.MeshStandardMaterial({ map: tex, roughness: 0.36, metalness: 0.03 }));
    }
    return frontCache.get(key);
  }

  /**
   * 3D カードメッシュを生成する。
   * rotation.z = 0 が表向き（+Y）、rotation.z = Math.PI が裏向き（-Y）。
   * @param {{ rank?: string, suit?: string, faceUp?: boolean, hidden?: boolean }} [opts]
   */
  function createCardMesh(opts = {}) {
    const masked = !!opts.hidden || !opts.rank || !opts.suit;
    const topMat = masked ? backMaterial : getFrontMaterial(opts.rank, opts.suit);
    const materials = [edgeMaterial, edgeMaterial, topMat, backMaterial, edgeMaterial, edgeMaterial];
    const mesh = new THREE.Mesh(geometry, materials);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.position.y = thickness / 2;
    mesh.rotation.z = opts.faceUp === false ? Math.PI : 0;
    mesh.userData = { rank: masked ? null : opts.rank, suit: masked ? null : opts.suit, faceUp: opts.faceUp !== false, hidden: masked };
    return mesh;
  }

  /** 既存カードメッシュの表示を安全に更新（裏→表公開時など） */
  function updateCardMesh(mesh, { rank, suit, faceUp, hidden }) {
    const masked = !!hidden || !rank || !suit;
    const topMat = masked ? backMaterial : getFrontMaterial(rank, suit);
    mesh.material[2] = topMat;
    mesh.userData.rank = masked ? null : rank;
    mesh.userData.suit = masked ? null : suit;
    mesh.userData.hidden = masked;
    mesh.userData.faceUp = faceUp !== false;
  }

  function dispose() {
    geometry.dispose();
    edgeMaterial.dispose();
    backTexture.dispose();
    backMaterial.dispose();
    for (const mat of frontCache.values()) {
      if (mat.map) mat.map.dispose();
      mat.dispose();
    }
    frontCache.clear();
  }

  return { geometry, createCardMesh, updateCardMesh, dispose };
}
