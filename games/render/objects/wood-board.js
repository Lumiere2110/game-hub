// =====================================================================
//  共通 3D オブジェクト：木製ボード & ゲーム盤（オリジナル手続き生成）
//  対応スタイル：
//   - 'go'      : 榧（かや）木盤・交点罫線・星・座標（9路囲碁 / 13路 / 15路五目並べ / 19路）
//   - 'shogi'   : 将棋盤（9×9 マス・4星・榧木目・漢数字/算用数字座標）
//   - 'chess'   : チェス盤（8×8 ウォールナット＆メープル寄木・A-H/1-8座標）
//   - 'gungi'   : 軍議盤（9×9 漆調ダーククリムゾン盤面・金縁）
//   - 'ludo'    : ルドー盤（4色ホーム・十字トラック・安全スター・中央ゴール）
//   - 'othello' : 濃緑フェルト盤・8×8マス線・木製外枠
//   - 'felt'    : カジノ卓・木製リム・ベッティングサークル（ブラックジャック等）
// =====================================================================

export const GO_STAR_PRESETS = Object.freeze({
  9:  [[2, 2], [2, 6], [4, 4], [6, 2], [6, 6]],
  13: [[3, 3], [3, 9], [6, 6], [9, 3], [9, 9]],
  15: [[3, 3], [3, 7], [3, 11], [7, 3], [7, 7], [7, 11], [11, 3], [11, 7], [11, 11]],
  19: [[3, 3], [3, 9], [3, 15], [9, 3], [9, 9], [9, 15], [15, 3], [15, 9], [15, 15]]
});

function paintKayaWood(ctx, size) {
  const base = ctx.createLinearGradient(0, 0, size, size);
  base.addColorStop(0, '#e6be7a');
  base.addColorStop(0.5, '#d8aa60');
  base.addColorStop(1, '#c59247');
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, size, size);

  for (let y = 0; y < size; y += 2) {
    const w = Math.sin(y * 0.032) * 0.5 + Math.sin(y * 0.11 + 1.3) * 0.3 + Math.sin(y * 0.27) * 0.2;
    const a = 0.035 + (w + 1) * 0.025;
    ctx.fillStyle = w > 0 ? `rgba(115, 68, 18, ${a})` : `rgba(255, 234, 188, ${a * 0.7})`;
    ctx.fillRect(0, y, size, 2);
  }
  ctx.strokeStyle = 'rgba(105, 62, 16, 0.06)';
  ctx.lineWidth = 1;
  for (let i = 0; i < 84; i++) {
    const y0 = (i / 84) * size;
    ctx.beginPath();
    ctx.moveTo(0, y0);
    for (let x = 0; x <= size; x += 64) {
      ctx.lineTo(x, y0 + Math.sin(x * 0.008 + i * 0.7) * 4.5);
    }
    ctx.stroke();
  }
  const edge = ctx.createRadialGradient(size / 2, size / 2, size * 0.36, size / 2, size / 2, size * 0.74);
  edge.addColorStop(0, 'rgba(0,0,0,0)');
  edge.addColorStop(1, 'rgba(65, 34, 8, 0.24)');
  ctx.fillStyle = edge;
  ctx.fillRect(0, 0, size, size);
}

/** 囲碁・五目並べ 交点盤テクスチャ */
function createGoBoardTopTexture(THREE, { gridSize, boardWidth, starPoints, textureSize = 1024 }) {
  const size = textureSize;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  paintKayaWood(ctx, size);

  const half = (gridSize - 1) / 2;
  const toPx = v => ((v + boardWidth / 2) / boardWidth) * size;
  const minP = toPx(-half);
  const maxP = toPx(half);

  ctx.strokeStyle = 'rgba(42, 24, 8, 0.86)';
  for (let i = 0; i < gridSize; i++) {
    const p = toPx(i - half);
    ctx.lineWidth = (i === 0 || i === gridSize - 1) ? size * 0.0034 : size * 0.0021;
    ctx.beginPath(); ctx.moveTo(p, minP); ctx.lineTo(p, maxP); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(minP, p); ctx.lineTo(maxP, p); ctx.stroke();
  }

  const stars = starPoints && starPoints.length ? starPoints : (GO_STAR_PRESETS[gridSize] || []);
  ctx.fillStyle = 'rgba(38, 20, 6, 0.92)';
  for (const [r, c] of stars) {
    ctx.beginPath();
    ctx.arc(toPx(c - half), toPx(r - half), size * (gridSize <= 9 ? 0.0085 : 0.006), 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.fillStyle = 'rgba(72, 42, 14, 0.74)';
  ctx.font = `600 ${Math.round(size * (gridSize <= 9 ? 0.022 : 0.0175))}px "Segoe UI", sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const m = minP * 0.46;
  for (let i = 0; i < gridSize; i++) {
    const p = toPx(i - half);
    const colCh = String.fromCharCode(65 + i);
    const rowNum = String(gridSize - i);
    ctx.fillText(colCh, p, size - m);
    ctx.fillText(colCh, p, m);
    ctx.fillText(rowNum, m, p);
    ctx.fillText(rowNum, size - m, p);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/** 将棋 9×9 マス盤テクスチャ */
function createShogiBoardTexture(THREE, { textureSize = 1024 }) {
  const size = textureSize;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  paintKayaWood(ctx, size);

  const pad = size * 0.075;
  const inner = size - pad * 2;
  const step = inner / 9;

  ctx.strokeStyle = 'rgba(38, 20, 6, 0.88)';
  for (let i = 0; i <= 9; i++) {
    const p = pad + i * step;
    ctx.lineWidth = (i === 0 || i === 9) ? size * 0.004 : size * 0.0022;
    ctx.beginPath(); ctx.moveTo(p, pad); ctx.lineTo(p, size - pad); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(pad, p); ctx.lineTo(size - pad, p); ctx.stroke();
  }
  // 将棋盤の 4 星（3・6 交点）
  ctx.fillStyle = 'rgba(38, 20, 6, 0.92)';
  for (const gx of [3, 6]) for (const gy of [3, 6]) {
    ctx.beginPath();
    ctx.arc(pad + gx * step, pad + gy * step, size * 0.007, 0, Math.PI * 2);
    ctx.fill();
  }
  // 筋（9..1）と段（一..九）
  const kanji = ['一', '二', '三', '四', '五', '六', '七', '八', '九'];
  ctx.fillStyle = 'rgba(65, 36, 12, 0.78)';
  ctx.font = `600 ${Math.round(size * 0.022)}px "Hiragino Kaku Gothic ProN", "Yu Gothic", sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (let i = 0; i < 9; i++) {
    const center = pad + (i + 0.5) * step;
    ctx.fillText(String(9 - i), center, pad * 0.48);
    ctx.fillText(kanji[i], size - pad * 0.48, center);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/** チェス 8×8 寄木細工テクスチャ */
function createChessBoardTexture(THREE, { textureSize = 1024 }) {
  const size = textureSize;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#3c2415';
  ctx.fillRect(0, 0, size, size);
  const pad = size * 0.065;
  const cell = (size - pad * 2) / 8;

  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const light = (r + c) % 2 === 0;
      ctx.fillStyle = light ? '#ead7b4' : '#7b5233';
      ctx.fillRect(pad + c * cell, pad + r * cell, cell, cell);
      // 控えめな木目筋
      ctx.fillStyle = light ? 'rgba(130, 88, 35, 0.06)' : 'rgba(255, 224, 180, 0.05)';
      for (let k = 0; k < 5; k++) {
        ctx.fillRect(pad + c * cell, pad + r * cell + (k * cell) / 5, cell, 2);
      }
    }
  }
  ctx.strokeStyle = '#c8a165';
  ctx.lineWidth = size * 0.004;
  ctx.strokeRect(pad, pad, size - pad * 2, size - pad * 2);

  ctx.fillStyle = 'rgba(236, 214, 174, 0.78)';
  ctx.font = `600 ${Math.round(size * 0.022)}px "Segoe UI", sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (let i = 0; i < 8; i++) {
    const p = pad + (i + 0.5) * cell;
    ctx.fillText(String.fromCharCode(65 + i), p, size - pad * 0.48);
    ctx.fillText(String(8 - i), pad * 0.48, p);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/** 軍議 9×9 漆調ダーク盤テクスチャ */
function createGungiBoardTexture(THREE, { textureSize = 1024 }) {
  const size = textureSize;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');

  const g = ctx.createRadialGradient(size / 2, size / 2, size * 0.08, size / 2, size / 2, size * 0.72);
  g.addColorStop(0, '#361a20');
  g.addColorStop(1, '#1b0c10');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);

  const pad = size * 0.06;
  const step = (size - pad * 2) / 9;
  ctx.strokeStyle = 'rgba(218, 176, 108, 0.45)';
  for (let i = 0; i <= 9; i++) {
    const p = pad + i * step;
    ctx.lineWidth = (i === 0 || i === 9 || i === 3 || i === 6) ? size * 0.0036 : size * 0.002;
    ctx.beginPath(); ctx.moveTo(p, pad); ctx.lineTo(p, size - pad); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(pad, p); ctx.lineTo(size - pad, p); ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/** ルドー 15×15 トラック盤テクスチャ */
function createLudoBoardTexture(THREE, { textureSize = 1024 }) {
  const size = textureSize;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#f5f1e6';
  ctx.fillRect(0, 0, size, size);
  const pad = size * 0.035;
  const cell = (size - pad * 2) / 15;

  const paintRect = (c0, r0, w, h, color) => {
    ctx.fillStyle = color;
    ctx.fillRect(pad + c0 * cell, pad + r0 * cell, w * cell, h * cell);
  };
  // 4色ホームヤード
  paintRect(0, 0, 6, 6, '#d93848');
  paintRect(9, 0, 6, 6, '#1ea15d');
  paintRect(0, 9, 6, 6, '#2f6ee8');
  paintRect(9, 9, 6, 6, '#e6b422');
  // ホーム内白枠
  paintRect(1, 1, 4, 4, '#fffaf0');
  paintRect(10, 1, 4, 4, '#fffaf0');
  paintRect(1, 10, 4, 4, '#fffaf0');
  paintRect(10, 10, 4, 4, '#fffaf0');
  // ゴールレーン
  paintRect(1, 7, 5, 1, '#f499a2');
  paintRect(7, 1, 1, 5, '#8ee0b4');
  paintRect(7, 9, 1, 5, '#96baf8');
  paintRect(9, 7, 5, 1, '#fae089');
  // 中央ゴール
  paintRect(6, 6, 3, 3, '#2b2f45');

  // トラック枠線
  ctx.strokeStyle = 'rgba(30, 34, 48, 0.35)';
  ctx.lineWidth = Math.max(1.5, size * 0.002);
  for (let i = 0; i <= 15; i++) {
    const p = pad + i * cell;
    ctx.beginPath(); ctx.moveTo(p, pad); ctx.lineTo(p, size - pad); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(pad, p); ctx.lineTo(size - pad, p); ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/** オセロ用 8×8 緑フェルト盤テクスチャ */
function createOthelloFeltTexture(THREE, { textureSize = 1024 }) {
  const size = textureSize;
  const cell = size / 8;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');

  const g = ctx.createRadialGradient(size / 2, size / 2, size * 0.08, size / 2, size / 2, size * 0.75);
  g.addColorStop(0, '#137c46');
  g.addColorStop(1, '#0a552f');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);

  ctx.strokeStyle = 'rgba(5, 36, 18, 0.85)';
  ctx.lineWidth = Math.max(2, size * 0.0045);
  for (let i = 0; i <= 8; i++) {
    const p = i * cell;
    ctx.beginPath(); ctx.moveTo(p, 0); ctx.lineTo(p, size); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, p); ctx.lineTo(size, p); ctx.stroke();
  }
  ctx.fillStyle = 'rgba(5, 36, 18, 0.9)';
  for (const x of [2, 6]) for (const y of [2, 6]) {
    ctx.beginPath(); ctx.arc(x * cell, y * cell, size * 0.01, 0, Math.PI * 2); ctx.fill();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/** カジノ卓フェルトテクスチャ */
function createCasinoFeltTexture(THREE, { textureSize = 1024 }) {
  const w = textureSize;
  const h = Math.round(textureSize * 0.72);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');

  const g = ctx.createRadialGradient(w * 0.5, h * 0.42, w * 0.06, w * 0.5, h * 0.5, w * 0.65);
  g.addColorStop(0, '#166b46');
  g.addColorStop(0.65, '#0e4c32');
  g.addColorStop(1, '#082d1e');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);

  ctx.strokeStyle = 'rgba(240, 210, 128, 0.36)';
  ctx.lineWidth = Math.max(2, w * 0.003);
  ctx.beginPath(); ctx.arc(w * 0.5, h * 0.14, w * 0.38, Math.PI * 0.18, Math.PI * 0.82); ctx.stroke();
  ctx.beginPath(); ctx.arc(w * 0.5, h * 0.14, w * 0.41, Math.PI * 0.2, Math.PI * 0.8); ctx.stroke();

  ctx.strokeStyle = 'rgba(255, 224, 102, 0.55)';
  ctx.lineWidth = Math.max(2, w * 0.0035);
  ctx.beginPath(); ctx.arc(w * 0.5, h * 0.78, w * 0.055, 0, Math.PI * 2); ctx.stroke();

  ctx.fillStyle = 'rgba(255, 232, 168, 0.45)';
  ctx.font = `700 ${Math.round(w * 0.02)}px "Segoe UI", sans-serif`;
  ctx.textAlign = 'center';
  ctx.fillText('DEALER', w * 0.5, h * 0.14);
  ctx.fillText('BET', w * 0.5, h * 0.785);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

function createWoodSideTexture(THREE) {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  const g = ctx.createLinearGradient(0, 0, 0, 128);
  g.addColorStop(0, '#be873d');
  g.addColorStop(0.5, '#9d6828');
  g.addColorStop(1, '#744816');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 512, 128);
  for (let y = 0; y < 128; y += 2) {
    ctx.fillStyle = `rgba(45, 22, 5, ${0.05 + Math.abs(Math.sin(y * 0.16)) * 0.08})`;
    ctx.fillRect(0, y, 512, 1.5);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * 囲碁の碁笥（ごけ：木製石入れボウル）を生成する。
 * @param {*} THREE
 * @param {{ color?: number, scale?: number }} [opts]
 */
export function createGokeBowl(THREE, opts = {}) {
  const profile = [
    new THREE.Vector2(0.001, 0),
    new THREE.Vector2(0.62, 0),
    new THREE.Vector2(0.86, 0.28),
    new THREE.Vector2(0.92, 0.62),
    new THREE.Vector2(0.76, 0.92),
    new THREE.Vector2(0.66, 0.92),
    new THREE.Vector2(0.76, 0.56),
    new THREE.Vector2(0.52, 0.18),
    new THREE.Vector2(0.001, 0.16)
  ];
  const geo = new THREE.LatheGeometry(profile, 28);
  const mat = new THREE.MeshStandardMaterial({ color: opts.color ?? 0x6b3e1b, roughness: 0.36, metalness: 0.06 });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.scale.setScalar(opts.scale ?? 1);
  return mesh;
}

/**
 * 共通木製ボード／ゲーム盤を生成する（天面 y = 0）。
 * @param {*} THREE
 * @param {Object} [opts]
 * @param {'go' | 'shogi' | 'chess' | 'gungi' | 'ludo' | 'othello' | 'felt'} [opts.style='go']
 * @param {number} [opts.width]
 * @param {number} [opts.depth]
 * @param {number} [opts.thickness]
 * @param {number} [opts.gridSize=15]
 * @param {number[][]} [opts.starPoints]
 * @param {number} [opts.textureSize=1024]
 * @param {boolean} [opts.withFeet=true]
 */
export function createWoodenBoard(THREE, opts = {}) {
  const style = opts.style || 'go';
  const gridSize = opts.gridSize ?? (style === 'go' ? 15 : style === 'shogi' || style === 'gungi' ? 9 : 8);
  const width = opts.width ?? (style === 'othello' || style === 'chess' ? 8.5 : style === 'felt' ? 14 : style === 'go' ? gridSize + 1 : 10);
  const depth = opts.depth ?? (style === 'othello' || style === 'chess' ? 8.5 : style === 'felt' ? 10 : style === 'go' ? gridSize + 1 : 10);
  const thickness = opts.thickness ?? (style === 'othello' || style === 'felt' ? 0.65 : 1.05);
  const textureSize = opts.textureSize ?? 1024;
  const withFeet = opts.withFeet !== false;

  const group = new THREE.Group();
  group.name = `wooden-board-${style}`;

  const slabStyles = new Set(['go', 'shogi', 'chess', 'gungi', 'ludo']);
  if (slabStyles.has(style)) {
    let topTex;
    if (style === 'go') topTex = createGoBoardTopTexture(THREE, { gridSize, boardWidth: width, starPoints: opts.starPoints, textureSize });
    else if (style === 'shogi') topTex = createShogiBoardTexture(THREE, { textureSize });
    else if (style === 'chess') topTex = createChessBoardTexture(THREE, { textureSize });
    else if (style === 'gungi') topTex = createGungiBoardTexture(THREE, { textureSize });
    else topTex = createLudoBoardTexture(THREE, { textureSize });

    const sideTex = createWoodSideTexture(THREE);
    const sideMat = style === 'gungi'
      ? new THREE.MeshStandardMaterial({ color: 0x3b171f, roughness: 0.48, metalness: 0.08 })
      : new THREE.MeshStandardMaterial({ map: sideTex, roughness: 0.58, metalness: 0.05 });
    const topMat = new THREE.MeshStandardMaterial({ map: topTex, roughness: style === 'gungi' ? 0.36 : 0.46, metalness: 0.04 });
    const botMat = new THREE.MeshStandardMaterial({ color: 0x4b2f12, roughness: 0.85 });

    const slab = new THREE.Mesh(
      new THREE.BoxGeometry(width, thickness, depth),
      [sideMat, sideMat, topMat, botMat, sideMat, sideMat]
    );
    slab.position.y = -thickness / 2;
    slab.receiveShadow = true;
    slab.castShadow = true;
    group.add(slab);

    const plinth = new THREE.Mesh(
      new THREE.BoxGeometry(width + 0.52, 0.32, depth + 0.52),
      new THREE.MeshStandardMaterial({ color: style === 'gungi' ? 0x220c10 : 0x3b2412, roughness: 0.7, metalness: 0.06 })
    );
    plinth.position.y = -thickness - 0.14;
    plinth.receiveShadow = true;
    plinth.castShadow = true;
    group.add(plinth);
  } else {
    const topTex = style === 'othello'
      ? createOthelloFeltTexture(THREE, { textureSize })
      : createCasinoFeltTexture(THREE, { textureSize });

    const felt = new THREE.Mesh(
      new THREE.PlaneGeometry(width, depth).rotateX(-Math.PI / 2),
      new THREE.MeshStandardMaterial({ map: topTex, roughness: 0.88, metalness: 0.02 })
    );
    felt.receiveShadow = true;
    group.add(felt);

    const rimW = style === 'othello' ? 0.36 : 0.55;
    const rimH = thickness + 0.14;
    const rimY = 0.12 - rimH / 2;
    const woodMat = new THREE.MeshStandardMaterial({
      color: style === 'othello' ? 0x3b2417 : 0x4a2a16,
      roughness: 0.54,
      metalness: 0.06
    });
    const base = new THREE.Mesh(new THREE.BoxGeometry(width + rimW * 2, thickness, depth + rimW * 2), woodMat);
    base.position.y = -thickness / 2 - 0.01;
    base.receiveShadow = true;
    base.castShadow = true;
    group.add(base);

    const addRim = (rw, rh, rd, x, y, z) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(rw, rh, rd), woodMat);
      m.position.set(x, y, z);
      m.castShadow = m.receiveShadow = true;
      group.add(m);
    };
    addRim(width + rimW * 2, rimH, rimW, 0, rimY, -depth / 2 - rimW / 2);
    addRim(width + rimW * 2, rimH, rimW, 0, rimY, depth / 2 + rimW / 2);
    addRim(rimW, rimH, depth, -width / 2 - rimW / 2, rimY, 0);
    addRim(rimW, rimH, depth, width / 2 + rimW / 2, rimY, 0);
  }

  if (withFeet) {
    const footGeo = new THREE.CylinderGeometry(0.38, 0.30, 0.44, 12);
    const footMat = new THREE.MeshStandardMaterial({ color: 0x28160a, roughness: 0.78 });
    const fx = width * 0.4, fz = depth * 0.4;
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      const foot = new THREE.Mesh(footGeo, footMat);
      foot.position.set(sx * fx, -thickness - 0.44, sz * fz);
      foot.castShadow = true;
      group.add(foot);
    }
  }

  const shadowPlane = new THREE.Mesh(
    new THREE.PlaneGeometry(width * 2.2, depth * 2.2).rotateX(-Math.PI / 2),
    new THREE.ShadowMaterial({ opacity: 0.38 })
  );
  shadowPlane.position.y = -thickness - (withFeet ? 0.66 : 0.12);
  shadowPlane.receiveShadow = true;
  group.add(shadowPlane);

  return group;
}
