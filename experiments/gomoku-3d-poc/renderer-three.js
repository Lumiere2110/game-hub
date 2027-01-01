// =====================================================================
//  Three.js (WebGL) 固定カメラ 3D レンダラー（五目並べ技術検証用）
//  - 立体的な木製碁盤（榧木目・側面・台座・影）と両凸碁石
//  - 固定カメラ + アスペクト比に応じた自動フレーミング
//  - PointerEvent + Raycaster によるマウス・タッチ操作（スライド照準対応）
//  - 落下・着地バウンス・波紋アニメーション
//  - InstancedMesh による低負荷な合法手マーカー表示
//  - preserveDrawingBuffer: true で common.js (HubParty) の画面中継に対応
// =====================================================================

import { SIZE, EMPTY, BLACK, WHITE, STAR_POINTS, CAMERA_PRESETS, inBounds } from './gomoku-core.js';

const THREE_CDN_URLS = [
  'https://unpkg.com/three@0.170.0/build/three.module.js',
  'https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js'
];

let cachedThreePromise = null;
async function loadThree() {
  if (!cachedThreePromise) {
    cachedThreePromise = (async () => {
      let lastErr = null;
      for (const url of THREE_CDN_URLS) {
        try {
          return await import(url);
        } catch (err) {
          lastErr = err;
        }
      }
      throw lastErr || new Error('Three.js の読み込みに失敗しました');
    })();
  }
  return cachedThreePromise;
}

// 座標変換: (r, c) -> 盤面上のワールド座標 (x, z)
const HALF = (SIZE - 1) / 2; // 7
const BOARD_W = 16.0;        // 14間隔 + 左右各1.0の余白
const BOARD_H = 1.1;         // 盤面の厚み
const STONE_R = 0.455;
const STONE_SY = 0.43;       // 碁石の扁平率
const STONE_Y = STONE_R * STONE_SY; // 盤面 y=0 上での石中心高さ

function rcToXZ(r, c) {
  return { x: c - HALF, z: r - HALF };
}

function xzToRC(x, z) {
  const c = Math.round(x + HALF);
  const r = Math.round(z + HALF);
  if (!inBounds(r, c)) return null;
  if (Math.abs(x - (c - HALF)) > 0.56 || Math.abs(z - (r - HALF)) > 0.56) return null;
  return { r, c };
}

// 手続き生成：榧（かや）盤の天面テクスチャ（木目 + 15路罫線 + 星 + 座標）
function createBoardTopTexture(THREE) {
  const size = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  // ベースの木色グラデーション
  const baseGrad = ctx.createLinearGradient(0, 0, size, size);
  baseGrad.addColorStop(0, '#e3ba76');
  baseGrad.addColorStop(0.5, '#d7a960');
  baseGrad.addColorStop(1, '#c8964c');
  ctx.fillStyle = baseGrad;
  ctx.fillRect(0, 0, size, size);

  // 繊細な木目（横方向の年輪揺らぎ）
  for (let y = 0; y < size; y += 2) {
    const wave = Math.sin(y * 0.032) * 0.5 + Math.sin(y * 0.11 + 1.3) * 0.3 + Math.sin(y * 0.27) * 0.2;
    const alpha = 0.035 + (wave + 1) * 0.025;
    ctx.fillStyle = wave > 0 ? `rgba(115, 68, 18, ${alpha})` : `rgba(255, 232, 185, ${alpha * 0.7})`;
    ctx.fillRect(0, y, size, 2);
  }
  // わずかな繊維筋
  ctx.strokeStyle = 'rgba(105, 62, 16, 0.06)';
  ctx.lineWidth = 1;
  for (let i = 0; i < 90; i++) {
    const y0 = (i / 90) * size;
    ctx.beginPath();
    ctx.moveTo(0, y0);
    for (let x = 0; x <= size; x += 64) {
      const dy = Math.sin(x * 0.008 + i * 0.7) * 5;
      ctx.lineTo(x, y0 + dy);
    }
    ctx.stroke();
  }

  // 外周の微細なビネット（縁の立体感）
  const edgeGrad = ctx.createRadialGradient(size / 2, size / 2, size * 0.38, size / 2, size / 2, size * 0.72);
  edgeGrad.addColorStop(0, 'rgba(0,0,0,0)');
  edgeGrad.addColorStop(1, 'rgba(65, 34, 8, 0.22)');
  ctx.fillStyle = edgeGrad;
  ctx.fillRect(0, 0, size, size);

  // UV対応: ワールド座標 [-BOARD_W/2, +BOARD_W/2] -> [0, size]
  const toPx = w => ((w + BOARD_W / 2) / BOARD_W) * size;

  // 15×15 の罫線
  const minP = toPx(-HALF);
  const maxP = toPx(HALF);
  ctx.strokeStyle = 'rgba(42, 24, 8, 0.85)';
  for (let i = 0; i < SIZE; i++) {
    const p = toPx(i - HALF);
    const isOuter = i === 0 || i === SIZE - 1;
    ctx.lineWidth = isOuter ? 3.2 : 2.0;

    // 縦線
    ctx.beginPath();
    ctx.moveTo(p, minP);
    ctx.lineTo(p, maxP);
    ctx.stroke();

    // 横線
    ctx.beginPath();
    ctx.moveTo(minP, p);
    ctx.lineTo(maxP, p);
    ctx.stroke();
  }

  // 星（9点）
  ctx.fillStyle = 'rgba(38, 20, 6, 0.92)';
  for (const [r, c] of STAR_POINTS) {
    const cx = toPx(c - HALF);
    const cy = toPx(r - HALF);
    ctx.beginPath();
    ctx.arc(cx, cy, 6.2, 0, Math.PI * 2);
    ctx.fill();
  }

  // 盤端の座標ラベル（A-O / 1-15）
  ctx.fillStyle = 'rgba(72, 42, 14, 0.72)';
  ctx.font = '600 18px "Segoe UI", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const topLabelY = minP * 0.46;
  const botLabelY = size - minP * 0.46;
  const leftLabelX = minP * 0.46;
  const rightLabelX = size - minP * 0.46;
  for (let i = 0; i < SIZE; i++) {
    const p = toPx(i - HALF);
    const colCh = String.fromCharCode(65 + i);
    const rowNum = String(SIZE - i);
    ctx.fillText(colCh, p, botLabelY);
    ctx.fillText(colCh, p, topLabelY);
    ctx.fillText(rowNum, leftLabelX, p);
    ctx.fillText(rowNum, rightLabelX, p);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

// 手続き生成：盤の側面木目テクスチャ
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
    const a = 0.05 + Math.abs(Math.sin(y * 0.16)) * 0.08;
    ctx.fillStyle = `rgba(45, 22, 5, ${a})`;
    ctx.fillRect(0, y, 512, 1.5);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// 石直下のやわらかな接地影テクスチャ
function createContactShadowTexture(THREE) {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const g = ctx.createRadialGradient(size / 2, size / 2, size * 0.1, size / 2, size / 2, size * 0.5);
  g.addColorStop(0, 'rgba(0, 0, 0, 0.55)');
  g.addColorStop(0.58, 'rgba(0, 0, 0, 0.25)');
  g.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  return new THREE.CanvasTexture(canvas);
}

export class ThreeGomokuRenderer {
  constructor() {
    this.THREE = null;
    this.container = null;
    this.renderer = null;
    this.scene = null;
    this.camera = null;
    this.callbacks = {};

    this.cameraPreset = 'standard';
    this.touchAimMode = true;
    this.interactive = true;
    this.currentTurnColor = BLACK;

    this.boardState = null;
    this.stoneMeshes = Array.from({ length: SIZE }, () => Array(SIZE).fill(null));
    this.winRings = [];
    this.activeDrops = [];   // 落下アニメーション中リスト
    this.activeRipples = []; // 着地波紋リスト

    this.hoveredCell = null;
    this.aimingPointerId = null;
    this.pointerDownPos = null;
    this.lastMove = null;
    this.legalMoves = [];

    // 計測用
    this.rafId = null;
    this.lastFrameTs = 0;
    this.frameTimes = [];
    this.fps = 60;
    this.avgFrameMs = 16.6;
    this.p95FrameMs = 16.6;
    this.clockStart = performance.now();
    this.disposed = false;
  }

  async init(container, options = {}) {
    const THREE = await loadThree();
    if (this.disposed) return;
    this.THREE = THREE;
    this.container = container;
    this.callbacks = options.callbacks || {};
    this.cameraPreset = options.cameraPreset || 'standard';
    this.touchAimMode = options.touchAimMode !== false;

    container.innerHTML = '';
    const rect = container.getBoundingClientRect();
    const width = Math.max(240, rect.width || 560);
    const height = Math.max(240, rect.height || 500);

    // WebGLRenderer（preserveDrawingBuffer: true で common.js の HubParty 観戦中継に対応）
    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: true,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: true
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(width, height, false);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.06;

    const canvas = this.renderer.domElement;
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.style.display = 'block';
    canvas.style.touchAction = 'none';
    canvas.style.cursor = 'pointer';
    canvas.setAttribute('aria-label', 'Three.js 3D 五目並べ盤面');
    container.appendChild(canvas);

    this.scene = new THREE.Scene();

    // 固定カメラ
    const preset = CAMERA_PRESETS[this.cameraPreset] || CAMERA_PRESETS.standard;
    this.camera = new THREE.PerspectiveCamera(preset.threeFov, width / height, 0.5, 120);
    this.cameraTarget = new THREE.Vector3(0, -0.25, 0.15);

    this._setupLights();
    this._setupBoardAndAssets();
    this._fitCamera(width, height);
    this._bindEvents(canvas);

    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(container);

    this.lastFrameTs = performance.now();
    const loop = (now) => {
      if (this.disposed) return;
      this.rafId = requestAnimationFrame(loop);
      const dt = Math.min(0.05, Math.max(0.001, (now - this.lastFrameTs) / 1000));
      const frameMs = now - this.lastFrameTs;
      this.lastFrameTs = now;
      this._recordFrameTime(frameMs);
      this._updateAnimations(dt, (now - this.clockStart) / 1000);
      this.renderer.render(this.scene, this.camera);
    };
    this.rafId = requestAnimationFrame(loop);
  }

  _setupLights() {
    const { THREE, scene } = this;
    const hemi = new THREE.HemisphereLight(0xdfe8ff, 0x261f38, 0.85);
    scene.add(hemi);

    const key = new THREE.DirectionalLight(0xfff4e0, 1.55);
    key.position.set(8.5, 18.5, 10.5);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    key.shadow.camera.near = 4;
    key.shadow.camera.far = 42;
    const s = 11.2;
    key.shadow.camera.left = -s;
    key.shadow.camera.right = s;
    key.shadow.camera.top = s;
    key.shadow.camera.bottom = -s;
    key.shadow.bias = -0.0005;
    key.shadow.radius = 2.6;
    scene.add(key);

    const rim = new THREE.DirectionalLight(0x8bb2ff, 0.48);
    rim.position.set(-10, 9, -12);
    scene.add(rim);
  }

  _setupBoardAndAssets() {
    const { THREE, scene } = this;

    this.textures = {
      boardTop: createBoardTopTexture(THREE),
      woodSide: createWoodSideTexture(THREE),
      contactShadow: createContactShadowTexture(THREE)
    };

    // 碁盤本体
    const boardGeo = new THREE.BoxGeometry(BOARD_W, BOARD_H, BOARD_W);
    const sideMat = new THREE.MeshStandardMaterial({
      map: this.textures.woodSide,
      roughness: 0.62,
      metalness: 0.04
    });
    const topMat = new THREE.MeshStandardMaterial({
      map: this.textures.boardTop,
      roughness: 0.48,
      metalness: 0.04
    });
    const botMat = new THREE.MeshStandardMaterial({ color: 0x4b2f12, roughness: 0.85 });
    const boardMesh = new THREE.Mesh(boardGeo, [sideMat, sideMat, topMat, botMat, sideMat, sideMat]);
    boardMesh.position.y = -BOARD_H / 2;
    boardMesh.receiveShadow = true;
    boardMesh.castShadow = true;
    scene.add(boardMesh);

    // 盤下のダーク木製縁台（立体感・重厚感）
    const plinthGeo = new THREE.BoxGeometry(BOARD_W + 0.55, 0.34, BOARD_W + 0.55);
    const plinthMat = new THREE.MeshStandardMaterial({ color: 0x3b2412, roughness: 0.72, metalness: 0.06 });
    const plinth = new THREE.Mesh(plinthGeo, plinthMat);
    plinth.position.y = -BOARD_H - 0.14;
    plinth.receiveShadow = true;
    plinth.castShadow = true;
    scene.add(plinth);

    // 4本の足
    const footGeo = new THREE.CylinderGeometry(0.42, 0.34, 0.48, 12);
    const footMat = new THREE.MeshStandardMaterial({ color: 0x2a180b, roughness: 0.78 });
    const footOffset = BOARD_W * 0.4;
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const foot = new THREE.Mesh(footGeo, footMat);
        foot.position.set(sx * footOffset, -BOARD_H - 0.48, sz * footOffset);
        foot.castShadow = true;
        scene.add(foot);
      }
    }

    // テーブル影受け面
    const tablePlane = new THREE.Mesh(
      new THREE.PlaneGeometry(36, 36),
      new THREE.ShadowMaterial({ opacity: 0.42 })
    );
    tablePlane.rotation.x = -Math.PI / 2;
    tablePlane.position.y = -BOARD_H - 0.72;
    tablePlane.receiveShadow = true;
    scene.add(tablePlane);

    // 共有ジオメトリ & マテリアル（石）
    this.stoneGeo = new THREE.SphereGeometry(STONE_R, 28, 18);
    this.stoneGeo.scale(1, STONE_SY, 1);

    this.contactGeo = new THREE.PlaneGeometry(1.06, 1.06);
    this.contactGeo.rotateX(-Math.PI / 2);
    this.contactMat = new THREE.MeshBasicMaterial({
      map: this.textures.contactShadow,
      transparent: true,
      depthWrite: false,
      opacity: 0.85
    });

    this.matBlack = new THREE.MeshStandardMaterial({
      color: 0x1b202b,
      roughness: 0.3,
      metalness: 0.1
    });
    this.matWhite = new THREE.MeshStandardMaterial({
      color: 0xf4efe4,
      roughness: 0.22,
      metalness: 0.04
    });

    // ホバー／タッチ照準用ゴースト石＋レティクル
    this.ghostMatBlack = new THREE.MeshStandardMaterial({
      color: 0x1e2536,
      roughness: 0.35,
      transparent: true,
      opacity: 0.56,
      depthWrite: false
    });
    this.ghostMatWhite = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.25,
      transparent: true,
      opacity: 0.62,
      depthWrite: false
    });
    this.ghostMesh = new THREE.Mesh(this.stoneGeo, this.ghostMatBlack);
    this.ghostMesh.visible = false;
    scene.add(this.ghostMesh);

    const reticleGeo = new THREE.RingGeometry(0.28, 0.44, 32);
    reticleGeo.rotateX(-Math.PI / 2);
    this.reticleMat = new THREE.MeshBasicMaterial({
      color: 0x6ea8ff,
      transparent: true,
      opacity: 0.9,
      depthWrite: false
    });
    this.reticleMesh = new THREE.Mesh(reticleGeo, this.reticleMat);
    this.reticleMesh.position.y = 0.015;
    this.reticleMesh.visible = false;
    scene.add(this.reticleMesh);

    // 合法手マーカー（InstancedMesh: 最大225個を1ドローコールで描画）
    const legalGeo = new THREE.RingGeometry(0.11, 0.19, 20);
    legalGeo.rotateX(-Math.PI / 2);
    this.legalMat = new THREE.MeshBasicMaterial({
      color: 0x3ad6ff,
      transparent: true,
      opacity: 0.58,
      depthWrite: false
    });
    this.legalInstanced = new THREE.InstancedMesh(legalGeo, this.legalMat, SIZE * SIZE);
    this.legalInstanced.count = 0;
    this.legalInstanced.position.y = 0.01;
    this.legalInstanced.renderOrder = 2;
    scene.add(this.legalInstanced);

    // 最終手マーカー（石の頂上に載るリング）
    const lastGeo = new THREE.RingGeometry(0.14, 0.22, 28);
    lastGeo.rotateX(-Math.PI / 2);
    this.lastMoveMat = new THREE.MeshBasicMaterial({
      color: 0xffe066,
      transparent: true,
      opacity: 0.95,
      depthWrite: false
    });
    this.lastMoveMesh = new THREE.Mesh(lastGeo, this.lastMoveMat);
    this.lastMoveMesh.visible = false;
    this.lastMoveMesh.renderOrder = 5;
    scene.add(this.lastMoveMesh);

    // 勝利ライン用リングのジオメトリ
    this.winRingGeo = new THREE.RingGeometry(0.42, 0.58, 32);
    this.winRingGeo.rotateX(-Math.PI / 2);
    this.winRingMat = new THREE.MeshBasicMaterial({
      color: 0xffe066,
      transparent: true,
      opacity: 0.92,
      depthWrite: false
    });

    // 着地波紋ジオメトリ
    this.rippleGeo = new THREE.RingGeometry(0.32, 0.44, 32);
    this.rippleGeo.rotateX(-Math.PI / 2);

    // レイキャスト用の盤面平面（y = 0）
    this.raycaster = new THREE.Raycaster();
    this.boardPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    this.ndc = new THREE.Vector2();
    this.hitPoint = new THREE.Vector3();
    this.dummyObj = new THREE.Object3D();

    this.stonesGroup = new THREE.Group();
    scene.add(this.stonesGroup);
  }

  // 固定カメラの自動フレーミング（どの画面サイズ・縦横比でも盤全体が収まる）
  _fitCamera(width, height) {
    if (!this.camera) return;
    const { THREE } = this;
    const preset = CAMERA_PRESETS[this.cameraPreset] || CAMERA_PRESETS.standard;
    const aspect = Math.max(0.35, width / Math.max(1, height));

    this.camera.fov = preset.threeFov;
    this.camera.aspect = aspect;

    const elevRad = THREE.MathUtils.degToRad(preset.threeElevDeg);
    const dir = new THREE.Vector3(0, Math.sin(elevRad), Math.cos(elevRad)).normalize();
    const right = new THREE.Vector3(1, 0, 0);
    const up = new THREE.Vector3().crossVectors(dir, right).normalize();

    const target = new THREE.Vector3(0, -0.35, preset.threeElevDeg < 45 ? 0.25 : 0.08);
    this.cameraTarget.copy(target);

    const vFov = THREE.MathUtils.degToRad(this.camera.fov);
    const tanV = Math.tan(vFov / 2);
    const tanH = tanV * aspect;
    const margin = 0.90;

    // 盤＋縁台のバウンディングボックス8頂点
    const halfX = BOARD_W / 2 + 0.55;
    const halfZ = BOARD_W / 2 + 0.55;
    const minY = -BOARD_H - 0.55;
    const maxY = 0.55;

    let minDist = 14;
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        for (const y of [minY, maxY]) {
          const p = new THREE.Vector3(sx * halfX, y, sz * halfZ).sub(target);
          const xC = Math.abs(p.dot(right));
          const yC = Math.abs(p.dot(up));
          const zC = p.dot(dir); // カメラ側へ出っ張るほど正
          const dH = xC / (margin * tanH) + zC;
          const dV = yC / (margin * tanV) + zC;
          if (dH > minDist) minDist = dH;
          if (dV > minDist) minDist = dV;
        }
      }
    }

    this.camera.position.copy(target).addScaledVector(dir, minDist);
    this.camera.lookAt(target);
    this.camera.updateProjectionMatrix();
  }

  _bindEvents(canvas) {
    const pickCell = (e, touchVerticalOffsetPx = 0) => {
      const rect = canvas.getBoundingClientRect();
      if (!rect.width || !rect.height) return null;
      const clientX = e.clientX;
      const clientY = e.clientY - touchVerticalOffsetPx;
      this.ndc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      this.ndc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
      this.raycaster.setFromCamera(this.ndc, this.camera);
      const hit = this.raycaster.ray.intersectPlane(this.boardPlane, this.hitPoint);
      if (!hit) return null;
      return xzToRC(this.hitPoint.x, this.hitPoint.z);
    };

    const isLegalCell = (cell) => {
      if (!cell || !this.boardState) return false;
      return this.boardState[cell.r][cell.c] === EMPTY;
    };

    this._onPointerMove = (e) => {
      if (!this.interactive) return;
      if (e.pointerType === 'touch') {
        if (this.aimingPointerId !== e.pointerId || !this.touchAimMode) return;
        const cell = pickCell(e, 28);
        this.setHoveredCell(isLegalCell(cell) ? cell : null);
        if (this.callbacks.onHover) this.callbacks.onHover(isLegalCell(cell) ? cell : null);
        return;
      }
      const cell = pickCell(e, 0);
      const valid = isLegalCell(cell) ? cell : null;
      this.setHoveredCell(valid);
      if (this.callbacks.onHover) this.callbacks.onHover(valid);
    };

    this._onPointerDown = (e) => {
      if (!this.interactive) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      this.pointerDownPos = { x: e.clientX, y: e.clientY };

      if (e.pointerType === 'touch' && this.touchAimMode) {
        this.aimingPointerId = e.pointerId;
        try { canvas.setPointerCapture(e.pointerId); } catch (_) {}
        const cell = pickCell(e, 28);
        const valid = isLegalCell(cell) ? cell : null;
        this.setHoveredCell(valid);
        if (this.callbacks.onHover) this.callbacks.onHover(valid);
      }
    };

    this._onPointerUp = (e) => {
      if (!this.interactive) return;
      if (e.pointerType === 'touch' && this.touchAimMode) {
        if (this.aimingPointerId !== e.pointerId) return;
        this.aimingPointerId = null;
        const cell = pickCell(e, 28);
        this.setHoveredCell(null);
        if (this.callbacks.onHover) this.callbacks.onHover(null);
        if (isLegalCell(cell) && this.callbacks.onSelect) {
          this.callbacks.onSelect(cell.r, cell.c);
        }
        return;
      }
      const cell = pickCell(e, 0);
      if (isLegalCell(cell) && this.callbacks.onSelect) {
        this.callbacks.onSelect(cell.r, cell.c);
      }
    };

    this._onPointerCancel = () => {
      this.aimingPointerId = null;
      this.setHoveredCell(null);
      if (this.callbacks.onHover) this.callbacks.onHover(null);
    };

    canvas.addEventListener('pointermove', this._onPointerMove);
    canvas.addEventListener('pointerdown', this._onPointerDown);
    canvas.addEventListener('pointerup', this._onPointerUp);
    canvas.addEventListener('pointerleave', this._onPointerCancel);
    canvas.addEventListener('pointercancel', this._onPointerCancel);
  }

  resize() {
    if (!this.container || !this.renderer || this.disposed) return;
    const rect = this.container.getBoundingClientRect();
    const width = Math.max(240, Math.floor(rect.width));
    const height = Math.max(240, Math.floor(rect.height));
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(width, height, false);
    this._fitCamera(width, height);
  }

  setCameraPreset(presetKey) {
    this.cameraPreset = CAMERA_PRESETS[presetKey] ? presetKey : 'standard';
    this.resize();
  }

  setTouchAimMode(enabled) {
    this.touchAimMode = !!enabled;
  }

  setInteractive(enabled) {
    this.interactive = !!enabled;
    if (!enabled) this.setHoveredCell(null);
    if (this.renderer) {
      this.renderer.domElement.style.cursor = enabled ? 'pointer' : 'default';
    }
  }

  setTurnColor(color) {
    this.currentTurnColor = color;
    if (this.ghostMesh) {
      this.ghostMesh.material = color === BLACK ? this.ghostMatBlack : this.ghostMatWhite;
    }
  }

  _createStoneGroup(color) {
    const { THREE } = this;
    const group = new THREE.Group();

    const contact = new THREE.Mesh(this.contactGeo, this.contactMat);
    contact.position.y = 0.005;
    group.add(contact);

    const mesh = new THREE.Mesh(this.stoneGeo, color === BLACK ? this.matBlack : this.matWhite);
    mesh.position.y = STONE_Y;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);

    group.userData = { color, stoneMesh: mesh, contactMesh: contact };
    return group;
  }

  syncBoard(board) {
    this.boardState = board;
    if (!this.stonesGroup) return;

    for (let r = 0; r < SIZE; r++) {
      for (let c = 0; c < SIZE; c++) {
        const val = board[r][c];
        const existing = this.stoneMeshes[r][c];
        if (val === EMPTY) {
          if (existing) {
            this.stonesGroup.remove(existing);
            this.stoneMeshes[r][c] = null;
          }
          continue;
        }
        if (existing && existing.userData.color !== val) {
          this.stonesGroup.remove(existing);
          this.stoneMeshes[r][c] = null;
        }
        if (!this.stoneMeshes[r][c]) {
          const g = this._createStoneGroup(val);
          const { x, z } = rcToXZ(r, c);
          g.position.set(x, 0, z);
          this.stonesGroup.add(g);
          this.stoneMeshes[r][c] = g;
        }
      }
    }
  }

  placePieceAnimated(r, c, color) {
    if (!this.stonesGroup) return;
    const existing = this.stoneMeshes[r][c];
    if (existing) {
      this.stonesGroup.remove(existing);
      this.stoneMeshes[r][c] = null;
    }

    const group = this._createStoneGroup(color);
    const { x, z } = rcToXZ(r, c);
    group.position.set(x, 0, z);
    const stoneMesh = group.userData.stoneMesh;
    const contactMesh = group.userData.contactMesh;

    stoneMesh.position.y = 2.65;
    stoneMesh.scale.set(0.92, 0.92, 0.92);
    contactMesh.scale.set(0.25, 0.25, 0.25);

    this.stonesGroup.add(group);
    this.stoneMeshes[r][c] = group;

    this.activeDrops.push({
      stoneMesh,
      contactMesh,
      x,
      z,
      elapsed: 0,
      duration: 0.26,
      rippled: false
    });
  }

  _spawnRipple(x, z) {
    const { THREE, scene } = this;
    const mat = new THREE.MeshBasicMaterial({
      color: 0xffe066,
      transparent: true,
      opacity: 0.72,
      depthWrite: false
    });
    const mesh = new THREE.Mesh(this.rippleGeo, mat);
    mesh.position.set(x, 0.018, z);
    mesh.scale.set(0.65, 0.65, 0.65);
    scene.add(mesh);
    this.activeRipples.push({ mesh, mat, elapsed: 0, duration: 0.34 });
  }

  setLegalMoves(moves, mode = 'candidates') {
    this.legalMoves = moves || [];
    if (!this.legalInstanced) return;
    if (mode === 'none' || !this.legalMoves.length) {
      this.legalInstanced.count = 0;
      this.legalInstanced.instanceMatrix.needsUpdate = true;
      return;
    }
    this.legalMat.opacity = mode === 'all' ? 0.34 : 0.64;
    this.legalMat.color.setHex(mode === 'all' ? 0x56d4ff : 0x79f2c0);

    let idx = 0;
    for (const m of this.legalMoves) {
      const { x, z } = rcToXZ(m.r, m.c);
      this.dummyObj.position.set(x, 0, z);
      this.dummyObj.scale.setScalar(mode === 'all' ? 0.78 : 1.0);
      this.dummyObj.updateMatrix();
      this.legalInstanced.setMatrixAt(idx++, this.dummyObj.matrix);
    }
    this.legalInstanced.count = idx;
    this.legalInstanced.instanceMatrix.needsUpdate = true;
  }

  setHoveredCell(cell) {
    this.hoveredCell = cell;
    if (!this.ghostMesh || !this.reticleMesh) return;
    if (!cell || !this.interactive) {
      this.ghostMesh.visible = false;
      this.reticleMesh.visible = false;
      return;
    }
    const { x, z } = rcToXZ(cell.r, cell.c);
    this.ghostMesh.material = this.currentTurnColor === BLACK ? this.ghostMatBlack : this.ghostMatWhite;
    this.ghostMesh.position.set(x, STONE_Y + 0.08, z);
    this.ghostMesh.visible = true;
    this.reticleMesh.position.set(x, 0.016, z);
    this.reticleMesh.visible = true;
  }

  setLastMove(cell) {
    this.lastMove = cell;
    if (!this.lastMoveMesh) return;
    if (!cell) {
      this.lastMoveMesh.visible = false;
      return;
    }
    const { x, z } = rcToXZ(cell.r, cell.c);
    this.lastMoveMesh.position.set(x, STONE_Y * 2 + 0.025, z);
    this.lastMoveMesh.visible = true;
  }

  highlightWin(line) {
    this._clearWinRings();
    if (!line || !this.scene) return;
    const { THREE } = this;
    for (const [r, c] of line) {
      const { x, z } = rcToXZ(r, c);
      const ring = new THREE.Mesh(this.winRingGeo, this.winRingMat);
      ring.position.set(x, 0.022, z);
      ring.userData = { r, c };
      this.scene.add(ring);
      this.winRings.push(ring);
    }
  }

  _clearWinRings() {
    for (const ring of this.winRings) {
      if (this.scene) this.scene.remove(ring);
    }
    this.winRings = [];
  }

  _updateAnimations(dt, t) {
    // 1. 落下＋着地バウンスアニメーション
    for (let i = this.activeDrops.length - 1; i >= 0; i--) {
      const d = this.activeDrops[i];
      d.elapsed += dt;
      const p = Math.min(1, d.elapsed / d.duration);

      if (p < 0.65) {
        // 自由落下加速
        const u = p / 0.65;
        const ease = u * u * u;
        d.stoneMesh.position.y = 2.65 * (1 - ease) + STONE_Y;
        const sc = 0.92 + 0.08 * ease;
        d.stoneMesh.scale.set(sc, sc, sc);
        const cs = 0.25 + 0.75 * ease;
        d.contactMesh.scale.set(cs, cs, cs);
      } else {
        // 着地と微細なバウンス収束
        if (!d.rippled) {
          d.rippled = true;
          this._spawnRipple(d.x, d.z);
        }
        const u = (p - 0.65) / 0.35;
        const bounce = Math.sin(u * Math.PI) * 0.14 * (1 - u);
        d.stoneMesh.position.y = STONE_Y + bounce;
        const squash = Math.sin(u * Math.PI) * 0.07 * (1 - u);
        d.stoneMesh.scale.set(1 + squash, 1 - squash * 1.4, 1 + squash);
        d.contactMesh.scale.set(1, 1, 1);
      }

      if (p >= 1) {
        d.stoneMesh.position.y = STONE_Y;
        d.stoneMesh.scale.set(1, 1, 1);
        d.contactMesh.scale.set(1, 1, 1);
        this.activeDrops.splice(i, 1);
      }
    }

    // 2. 着地波紋
    for (let i = this.activeRipples.length - 1; i >= 0; i--) {
      const rp = this.activeRipples[i];
      rp.elapsed += dt;
      const p = Math.min(1, rp.elapsed / rp.duration);
      const easeOut = 1 - Math.pow(1 - p, 2);
      const sc = 0.65 + easeOut * 1.55;
      rp.mesh.scale.set(sc, sc, sc);
      rp.mat.opacity = (1 - p) * 0.68;
      if (p >= 1) {
        this.scene.remove(rp.mesh);
        rp.mat.dispose();
        this.activeRipples.splice(i, 1);
      }
    }

    // 3. ホバーゴーストの浮遊感
    if (this.ghostMesh && this.ghostMesh.visible) {
      this.ghostMesh.position.y = STONE_Y + 0.11 + Math.sin(t * 5.0) * 0.04;
      const pulse = 1 + Math.sin(t * 6.0) * 0.07;
      this.reticleMesh.scale.set(pulse, pulse, pulse);
    }

    // 4. 勝利ラインの鼓動演出
    if (this.winRings.length) {
      const pulse = 1 + Math.sin(t * 5.5) * 0.12;
      for (const ring of this.winRings) {
        ring.scale.set(pulse, pulse, pulse);
      }
    }
  }

  _recordFrameTime(ms) {
    if (ms <= 0 || ms > 250) return;
    this.frameTimes.push(ms);
    if (this.frameTimes.length > 60) this.frameTimes.shift();
    if (this.frameTimes.length >= 6) {
      const sum = this.frameTimes.reduce((a, b) => a + b, 0);
      this.avgFrameMs = sum / this.frameTimes.length;
      this.fps = Math.min(120, 1000 / Math.max(1, this.avgFrameMs));
      const sorted = this.frameTimes.slice().sort((a, b) => a - b);
      this.p95FrameMs = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))];
    }
  }

  getMetrics() {
    const info = this.renderer ? this.renderer.info : null;
    const rect = this.container ? this.container.getBoundingClientRect() : { width: 0, height: 0 };
    return {
      engine: 'Three.js (WebGL)',
      fps: Math.round(this.fps),
      avgFrameMs: Number(this.avgFrameMs.toFixed(2)),
      p95FrameMs: Number(this.p95FrameMs.toFixed(2)),
      drawCalls: info ? info.render.calls : 0,
      triangles: info ? info.render.triangles : 0,
      domNodes: this.container ? this.container.querySelectorAll('*').length : 0,
      dpr: this.renderer ? Number(this.renderer.getPixelRatio().toFixed(2)) : 1,
      viewport: `${Math.round(rect.width)}×${Math.round(rect.height)}`,
      hubPartyMirrorReady: true
    };
  }

  dispose() {
    this.disposed = true;
    if (this.rafId) cancelAnimationFrame(this.rafId);
    if (this.resizeObserver) this.resizeObserver.disconnect();
    if (this.renderer && this.renderer.domElement) {
      const c = this.renderer.domElement;
      c.removeEventListener('pointermove', this._onPointerMove);
      c.removeEventListener('pointerdown', this._onPointerDown);
      c.removeEventListener('pointerup', this._onPointerUp);
      c.removeEventListener('pointerleave', this._onPointerCancel);
      c.removeEventListener('pointercancel', this._onPointerCancel);
    }
    if (this.scene) {
      this.scene.traverse(obj => {
        if (obj.geometry) obj.geometry.dispose();
        if (obj.material) {
          if (Array.isArray(obj.material)) obj.material.forEach(m => m.dispose());
          else obj.material.dispose();
        }
      });
    }
    if (this.textures) {
      Object.values(this.textures).forEach(t => t && t.dispose());
    }
    if (this.renderer) {
      this.renderer.dispose();
    }
    if (this.container) {
      this.container.innerHTML = '';
    }
  }
}
