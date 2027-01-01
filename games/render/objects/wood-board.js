// =====================================================================
//  共通 3D オブジェクト：木製ボード & カジノ卓（オリジナル手続き生成）
//  対応スタイル：
//   - 'go'      : 榧（かや）木盤・交点罫線・星・座標（15路五目並べ / 9路囲碁等）
//   - 'othello' : 濃緑フェルト盤・8×8マス線・木製外枠（オセロ）
//   - 'felt'    : カジノ卓・木製リム・ベッティングサークル（ブラックジャック等）
// =====================================================================

/**
 * 榧木目＋交点罫線テクスチャを生成する。
 * @param {*} THREE
 * @param {{ gridSize: number, boardWidth: number, starPoints?: number[][], textureSize?: number }} opts
 */
function createGoBoardTopTexture(THREE, { gridSize, boardWidth, starPoints = [], textureSize = 1024 }) {
  const size = textureSize;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  const base = ctx.createLinearGradient(0, 0, size, size);
  base.addColorStop(0, '#e3ba76');
  base.addColorStop(0.5, '#d7a960');
  base.addColorStop(1, '#c8964c');
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, size, size);

  for (let y = 0; y < size; y += 2) {
    const w = Math.sin(y * 0.032) * 0.5 + Math.sin(y * 0.11 + 1.3) * 0.3 + Math.sin(y * 0.27) * 0.2;
    const a = 0.035 + (w + 1) * 0.025;
    ctx.fillStyle = w > 0 ? `rgba(115, 68, 18, ${a})` : `rgba(255, 232, 185, ${a * 0.7})`;
    ctx.fillRect(0, y, size, 2);
  }

  const edge = ctx.createRadialGradient(size / 2, size / 2, size * 0.38, size / 2, size / 2, size * 0.72);
  edge.addColorStop(0, 'rgba(0,0,0,0)');
  edge.addColorStop(1, 'rgba(65, 34, 8, 0.22)');
  ctx.fillStyle = edge;
  ctx.fillRect(0, 0, size, size);

  const half = (gridSize - 1) / 2;
  const toPx = v => ((v + boardWidth / 2) / boardWidth) * size;
  const minP = toPx(-half);
  const maxP = toPx(half);

  ctx.strokeStyle = 'rgba(42, 24, 8, 0.86)';
  for (let i = 0; i < gridSize; i++) {
    const p = toPx(i - half);
    ctx.lineWidth = (i === 0 || i === gridSize - 1) ? size * 0.0032 : size * 0.002;
    ctx.beginPath(); ctx.moveTo(p, minP); ctx.lineTo(p, maxP); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(minP, p); ctx.lineTo(maxP, p); ctx.stroke();
  }

  ctx.fillStyle = 'rgba(38, 20, 6, 0.92)';
  for (const [r, c] of starPoints) {
    ctx.beginPath();
    ctx.arc(toPx(c - half), toPx(r - half), size * 0.006, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.fillStyle = 'rgba(72, 42, 14, 0.74)';
  ctx.font = `600 ${Math.round(size * 0.0175)}px "Segoe UI", sans-serif`;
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
  for (const x of [2, 6]) {
    for (const y of [2, 6]) {
      ctx.beginPath();
      ctx.arc(x * cell, y * cell, size * 0.01, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/** ブラックジャック等のフェルト卓テクスチャ */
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

  // オリジナル装飾ライン（弧線＆ベッティングサークル）
  ctx.strokeStyle = 'rgba(240, 210, 128, 0.36)';
  ctx.lineWidth = Math.max(2, w * 0.003);
  ctx.beginPath();
  ctx.arc(w * 0.5, h * 0.14, w * 0.38, Math.PI * 0.18, Math.PI * 0.82);
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(w * 0.5, h * 0.14, w * 0.41, Math.PI * 0.2, Math.PI * 0.8);
  ctx.stroke();

  // ベッティングサークル
  ctx.strokeStyle = 'rgba(255, 224, 102, 0.55)';
  ctx.lineWidth = Math.max(2, w * 0.0035);
  ctx.beginPath();
  ctx.arc(w * 0.5, h * 0.78, w * 0.055, 0, Math.PI * 2);
  ctx.stroke();

  // 控えめなエリアラベル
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

/** 盤側面用木目テクスチャ */
function createWoodSideTexture(THREE) {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  const g = ctx.createLinearGradient(0, 0, 0, 128);
  g.addColorStop(0, '#b9833b');
  g.addColorStop(0.5, '#9d6828');
  g.addColorStop(1, '#784c18');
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
 * 共通木製ボード／フェルト卓を生成する。
 * 天面は常に y = 0 に揃う。
 * @param {*} THREE
 * @param {Object} [opts]
 * @param {'go' | 'othello' | 'felt'} [opts.style='go']
 * @param {number} [opts.width=16]
 * @param {number} [opts.depth=16]
 * @param {number} [opts.thickness=1.1]
 * @param {number} [opts.gridSize=15]
 * @param {number[][]} [opts.starPoints]
 * @param {number} [opts.textureSize=1024]
 * @param {boolean} [opts.withFeet=true]
 */
export function createWoodenBoard(THREE, opts = {}) {
  const style = opts.style || 'go';
  const width = opts.width ?? (style === 'othello' ? 8 : style === 'felt' ? 14 : 16);
  const depth = opts.depth ?? (style === 'othello' ? 8 : style === 'felt' ? 10 : 16);
  const thickness = opts.thickness ?? (style === 'othello' ? 0.65 : style === 'felt' ? 0.6 : 1.1);
  const textureSize = opts.textureSize ?? 1024;
  const withFeet = opts.withFeet !== false;

  const group = new THREE.Group();
  group.name = `wooden-board-${style}`;

  if (style === 'go') {
    const topTex = createGoBoardTopTexture(THREE, {
      gridSize: opts.gridSize ?? 15,
      boardWidth: width,
      starPoints: opts.starPoints || [],
      textureSize
    });
    const sideTex = createWoodSideTexture(THREE);
    const sideMat = new THREE.MeshStandardMaterial({ map: sideTex, roughness: 0.62, metalness: 0.04 });
    const topMat = new THREE.MeshStandardMaterial({ map: topTex, roughness: 0.48, metalness: 0.04 });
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
      new THREE.BoxGeometry(width + 0.55, 0.34, depth + 0.55),
      new THREE.MeshStandardMaterial({ color: 0x3b2412, roughness: 0.72, metalness: 0.06 })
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

    // ベース本体＋木製外枠リム
    const rimW = style === 'othello' ? 0.36 : 0.55;
    const rimH = thickness + 0.14;
    const rimY = 0.12 - rimH / 2;
    const woodMat = new THREE.MeshStandardMaterial({
      color: style === 'othello' ? 0x3b2417 : 0x4a2a16,
      roughness: 0.54,
      metalness: 0.06
    });

    const base = new THREE.Mesh(
      new THREE.BoxGeometry(width + rimW * 2, thickness, depth + rimW * 2),
      woodMat
    );
    base.position.y = -thickness / 2 - 0.01;
    base.receiveShadow = true;
    base.castShadow = true;
    group.add(base);

    const addRim = (rw, rh, rd, x, y, z) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(rw, rh, rd), woodMat);
      m.position.set(x, y, z);
      m.castShadow = true;
      m.receiveShadow = true;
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
    const fx = width * 0.4;
    const fz = depth * 0.4;
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const foot = new THREE.Mesh(footGeo, footMat);
        foot.position.set(sx * fx, -thickness - 0.44, sz * fz);
        foot.castShadow = true;
        group.add(foot);
      }
    }
  }

  // テーブル影受け面
  const shadowPlane = new THREE.Mesh(
    new THREE.PlaneGeometry(width * 2.2, depth * 2.2).rotateX(-Math.PI / 2),
    new THREE.ShadowMaterial({ opacity: 0.38 })
  );
  shadowPlane.position.y = -thickness - (withFeet ? 0.66 : 0.12);
  shadowPlane.receiveShadow = true;
  group.add(shadowPlane);

  return group;
}
