// =====================================================================
//  Three.js (WebGL) 固定カメラ 3D レンダラー（Phase 2 最適化・共通契約準拠）
//  - 静止駒の InstancedMesh 化（黒石1 / 白石1 / 接地影1 = 計3 DrawCalls）
//    ※比較検証用に instancedPieces: false（個別Mesh）モードも切替可能
//  - オンデマンド描画（renderMode: 'ondemand'）により静止時は rAF 完全停止（0 renders/s）
//  - WebGL 利用不可検知＋webglcontextlost 検知による CSS 2.5D 自動フォールバック連携
//  - preserveDrawingBuffer の ON/OFF 切替＆非同期観戦キャプチャ検証対応
//  - BoardRendererAdapter 契約（mount / render / renderSpectator / setOptions / dispose）準拠
// =====================================================================

import { SIZE, EMPTY, BLACK, WHITE, STAR_POINTS, CAMERA_PRESETS, coordLabel, inBounds } from './gomoku-core.js';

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
      throw lastErr || new Error('Three.js CDN の読み込みに失敗しました');
    })();
  }
  return cachedThreePromise;
}

const HALF = (SIZE - 1) / 2; // 7
const BOARD_W = 16.0;
const BOARD_H = 1.1;
const STONE_R = 0.455;
const STONE_SY = 0.43;
const STONE_Y = STONE_R * STONE_SY;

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

function probeWebGLSupport() {
  try {
    const c = document.createElement('canvas');
    const gl = c.getContext('webgl2') || c.getContext('webgl') || c.getContext('experimental-webgl');
    if (!gl) return false;
    const ext = gl.getExtension('WEBGL_lose_context');
    if (ext) ext.loseContext();
    return true;
  } catch (_) {
    return false;
  }
}

function createBoardTopTexture(THREE) {
  const size = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  const baseGrad = ctx.createLinearGradient(0, 0, size, size);
  baseGrad.addColorStop(0, '#e3ba76');
  baseGrad.addColorStop(0.5, '#d7a960');
  baseGrad.addColorStop(1, '#c8964c');
  ctx.fillStyle = baseGrad;
  ctx.fillRect(0, 0, size, size);

  for (let y = 0; y < size; y += 2) {
    const wave = Math.sin(y * 0.032) * 0.5 + Math.sin(y * 0.11 + 1.3) * 0.3 + Math.sin(y * 0.27) * 0.2;
    const alpha = 0.035 + (wave + 1) * 0.025;
    ctx.fillStyle = wave > 0 ? `rgba(115, 68, 18, ${alpha})` : `rgba(255, 232, 185, ${alpha * 0.7})`;
    ctx.fillRect(0, y, size, 2);
  }
  ctx.strokeStyle = 'rgba(105, 62, 16, 0.06)';
  ctx.lineWidth = 1;
  for (let i = 0; i < 90; i++) {
    const y0 = (i / 90) * size;
    ctx.beginPath();
    ctx.moveTo(0, y0);
    for (let x = 0; x <= size; x += 64) {
      ctx.lineTo(x, y0 + Math.sin(x * 0.008 + i * 0.7) * 5);
    }
    ctx.stroke();
  }

  const edgeGrad = ctx.createRadialGradient(size / 2, size / 2, size * 0.38, size / 2, size / 2, size * 0.72);
  edgeGrad.addColorStop(0, 'rgba(0,0,0,0)');
  edgeGrad.addColorStop(1, 'rgba(65, 34, 8, 0.22)');
  ctx.fillStyle = edgeGrad;
  ctx.fillRect(0, 0, size, size);

  const toPx = w => ((w + BOARD_W / 2) / BOARD_W) * size;
  const minP = toPx(-HALF);
  const maxP = toPx(HALF);

  ctx.strokeStyle = 'rgba(42, 24, 8, 0.85)';
  for (let i = 0; i < SIZE; i++) {
    const p = toPx(i - HALF);
    ctx.lineWidth = (i === 0 || i === SIZE - 1) ? 3.2 : 2.0;
    ctx.beginPath(); ctx.moveTo(p, minP); ctx.lineTo(p, maxP); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(minP, p); ctx.lineTo(maxP, p); ctx.stroke();
  }

  ctx.fillStyle = 'rgba(38, 20, 6, 0.92)';
  for (const [r, c] of STAR_POINTS) {
    ctx.beginPath();
    ctx.arc(toPx(c - HALF), toPx(r - HALF), 6.2, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.fillStyle = 'rgba(72, 42, 14, 0.72)';
  ctx.font = '600 18px "Segoe UI", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const m = minP * 0.46;
  for (let i = 0; i < SIZE; i++) {
    const p = toPx(i - HALF);
    const colCh = String.fromCharCode(65 + i);
    const rowNum = String(SIZE - i);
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
    this.kind = 'three';
    this.THREE = null;
    this.container = null;
    this.renderer = null;
    this.scene = null;
    this.camera = null;
    this.context = {};

    // 設定オプション
    this.cameraPreset = 'standard';
    this.legalDisplayMode = 'candidates';
    this.touchAimMode = true;
    this.renderMode = 'ondemand'; // 'ondemand' | 'continuous'
    this.instancedPieces = true;
    this.preserveDrawingBuffer = true;
    this.reducedMotion = false;

    // 状態
    this.interactive = true;
    this.currentTurnColor = BLACK;
    this.boardState = null;
    this.legalActions = [];
    this.legalActionMap = new Map();
    this.hoveredCell = null;
    this.aimingPointerId = null;
    this.lastMove = null;
    this.winLine = null;

    // 個別Meshモード用（A/B比較用）
    this.individualMeshes = Array.from({ length: SIZE }, () => Array(SIZE).fill(null));
    // アニメーション中の石（着地後に InstancedMesh へ統合）
    this.animatingKeys = new Set();
    this.activeDrops = [];
    this.activeRipples = [];
    this.winRings = [];

    // 描画スケジュール・計測
    this.rafId = null;
    this.needsRender = false;
    this.lastFrameTs = 0;
    this.frameTimes = [];
    this.renderTimestamps = [];
    this.totalRenders = 0;
    this.fps = 0;
    this.avgFrameMs = 0;
    this.p95FrameMs = 0;
    this.clockStart = performance.now();
    this.disposed = false;
  }

  static isWebGLAvailable() {
    return probeWebGLSupport();
  }

  async mount(container, context = {}) {
    this.container = container;
    this.context = context || {};
    const opt = this.context.options || {};

    this.cameraPreset = opt.cameraPreset || 'standard';
    this.legalDisplayMode = opt.legalDisplayMode || 'candidates';
    this.touchAimMode = opt.touchAimMode !== false;
    this.renderMode = opt.renderMode === 'continuous' ? 'continuous' : 'ondemand';
    this.instancedPieces = opt.instancedPieces !== false;
    this.preserveDrawingBuffer = opt.preserveDrawingBuffer !== false;
    this.reducedMotion = opt.reducedMotion ?? (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

    if (opt.simulateWebGLUnavailable) {
      throw new Error('WebGL 非対応シミュレーション（意図的なフォールバック検証）');
    }
    if (!probeWebGLSupport()) {
      throw new Error('このブラウザ環境では WebGL が利用できません');
    }

    const THREE = await loadThree();
    if (this.disposed) return;
    this.THREE = THREE;

    container.innerHTML = '';
    const rect = container.getBoundingClientRect();
    const width = Math.max(240, rect.width || 560);
    const height = Math.max(240, rect.height || 480);

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: true,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: this.preserveDrawingBuffer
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
    const preset = CAMERA_PRESETS[this.cameraPreset] || CAMERA_PRESETS.standard;
    this.camera = new THREE.PerspectiveCamera(preset.threeFov, width / height, 0.5, 120);
    this.cameraTarget = new THREE.Vector3(0, -0.25, 0.15);

    this._setupLights();
    this._setupBoardAndAssets();
    this._fitCamera(width, height);
    this._bindEvents(canvas);

    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(container);

    this._requestRender(true);
  }

  _setupLights() {
    const { THREE, scene } = this;
    scene.add(new THREE.HemisphereLight(0xdfe8ff, 0x261f38, 0.85));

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
    const sideMat = new THREE.MeshStandardMaterial({ map: this.textures.woodSide, roughness: 0.62, metalness: 0.04 });
    const topMat = new THREE.MeshStandardMaterial({ map: this.textures.boardTop, roughness: 0.48, metalness: 0.04 });
    const botMat = new THREE.MeshStandardMaterial({ color: 0x4b2f12, roughness: 0.85 });
    const boardMesh = new THREE.Mesh(boardGeo, [sideMat, sideMat, topMat, botMat, sideMat, sideMat]);
    boardMesh.position.y = -BOARD_H / 2;
    boardMesh.receiveShadow = true;
    boardMesh.castShadow = true;
    scene.add(boardMesh);

    const plinth = new THREE.Mesh(
      new THREE.BoxGeometry(BOARD_W + 0.55, 0.34, BOARD_W + 0.55),
      new THREE.MeshStandardMaterial({ color: 0x3b2412, roughness: 0.72, metalness: 0.06 })
    );
    plinth.position.y = -BOARD_H - 0.14;
    plinth.receiveShadow = true;
    plinth.castShadow = true;
    scene.add(plinth);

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

    const tablePlane = new THREE.Mesh(
      new THREE.PlaneGeometry(36, 36),
      new THREE.ShadowMaterial({ opacity: 0.42 })
    );
    tablePlane.rotation.x = -Math.PI / 2;
    tablePlane.position.y = -BOARD_H - 0.72;
    tablePlane.receiveShadow = true;
    scene.add(tablePlane);

    // 共有石ジオメトリ・マテリアル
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

    this.matBlack = new THREE.MeshStandardMaterial({ color: 0x1b202b, roughness: 0.3, metalness: 0.1 });
    this.matWhite = new THREE.MeshStandardMaterial({ color: 0xf4efe4, roughness: 0.22, metalness: 0.04 });

    // --- 静止石用 InstancedMesh（満盤225石でも計3 DrawCallsのみ） ---
    const maxStones = SIZE * SIZE;
    this.instBlack = new THREE.InstancedMesh(this.stoneGeo, this.matBlack, maxStones);
    this.instBlack.castShadow = true;
    this.instBlack.receiveShadow = true;
    this.instBlack.count = 0;
    this.instBlack.frustumCulled = false;
    scene.add(this.instBlack);

    this.instWhite = new THREE.InstancedMesh(this.stoneGeo, this.matWhite, maxStones);
    this.instWhite.castShadow = true;
    this.instWhite.receiveShadow = true;
    this.instWhite.count = 0;
    this.instWhite.frustumCulled = false;
    scene.add(this.instWhite);

    this.instShadows = new THREE.InstancedMesh(this.contactGeo, this.contactMat, maxStones);
    this.instShadows.count = 0;
    this.instShadows.frustumCulled = false;
    scene.add(this.instShadows);

    // 個別Mesh＆落下中の一時石グループ
    this.individualGroup = new THREE.Group();
    scene.add(this.individualGroup);

    this.animatingGroup = new THREE.Group();
    scene.add(this.animatingGroup);

    // ホバー／タッチ照準ゴースト＋レティクル
    this.ghostMatBlack = new THREE.MeshStandardMaterial({
      color: 0x1e2536, roughness: 0.35, transparent: true, opacity: 0.56, depthWrite: false
    });
    this.ghostMatWhite = new THREE.MeshStandardMaterial({
      color: 0xffffff, roughness: 0.25, transparent: true, opacity: 0.62, depthWrite: false
    });
    this.ghostMesh = new THREE.Mesh(this.stoneGeo, this.ghostMatBlack);
    this.ghostMesh.visible = false;
    scene.add(this.ghostMesh);

    const reticleGeo = new THREE.RingGeometry(0.28, 0.44, 32);
    reticleGeo.rotateX(-Math.PI / 2);
    this.reticleMat = new THREE.MeshBasicMaterial({ color: 0x6ea8ff, transparent: true, opacity: 0.9, depthWrite: false });
    this.reticleMesh = new THREE.Mesh(reticleGeo, this.reticleMat);
    this.reticleMesh.position.y = 0.015;
    this.reticleMesh.visible = false;
    scene.add(this.reticleMesh);

    // 合法手マーカー（InstancedMesh: 1 DrawCall）
    const legalGeo = new THREE.RingGeometry(0.11, 0.19, 20);
    legalGeo.rotateX(-Math.PI / 2);
    this.legalMat = new THREE.MeshBasicMaterial({ color: 0x3ad6ff, transparent: true, opacity: 0.58, depthWrite: false });
    this.legalInstanced = new THREE.InstancedMesh(legalGeo, this.legalMat, maxStones);
    this.legalInstanced.count = 0;
    this.legalInstanced.position.y = 0.01;
    this.legalInstanced.renderOrder = 2;
    this.legalInstanced.frustumCulled = false;
    scene.add(this.legalInstanced);

    // 最終手リング
    const lastGeo = new THREE.RingGeometry(0.14, 0.22, 28);
    lastGeo.rotateX(-Math.PI / 2);
    this.lastMoveMat = new THREE.MeshBasicMaterial({ color: 0xffe066, transparent: true, opacity: 0.95, depthWrite: false });
    this.lastMoveMesh = new THREE.Mesh(lastGeo, this.lastMoveMat);
    this.lastMoveMesh.visible = false;
    this.lastMoveMesh.renderOrder = 5;
    scene.add(this.lastMoveMesh);

    // 勝利リング・波紋
    this.winRingGeo = new THREE.RingGeometry(0.42, 0.58, 32);
    this.winRingGeo.rotateX(-Math.PI / 2);
    this.winRingMat = new THREE.MeshBasicMaterial({ color: 0xffe066, transparent: true, opacity: 0.92, depthWrite: false });

    this.rippleGeo = new THREE.RingGeometry(0.32, 0.44, 32);
    this.rippleGeo.rotateX(-Math.PI / 2);

    this.raycaster = new THREE.Raycaster();
    this.boardPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    this.ndc = new THREE.Vector2();
    this.hitPoint = new THREE.Vector3();
    this.dummyObj = new THREE.Object3D();
  }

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
          const zC = p.dot(dir);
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
    const pickAction = (e, touchOffsetPx = 0) => {
      const rect = canvas.getBoundingClientRect();
      if (!rect.width || !rect.height) return null;
      this.ndc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      this.ndc.y = -(((e.clientY - touchOffsetPx) - rect.top) / rect.height) * 2 + 1;
      this.raycaster.setFromCamera(this.ndc, this.camera);
      const hit = this.raycaster.ray.intersectPlane(this.boardPlane, this.hitPoint);
      if (!hit) return null;
      const rc = xzToRC(this.hitPoint.x, this.hitPoint.z);
      if (!rc) return null;
      return this.legalActionMap.get(`${rc.r},${rc.c}`) || null;
    };

    const emitHover = (action) => {
      const changed = (this.hoveredCell?.r !== action?.r) || (this.hoveredCell?.c !== action?.c);
      if (!changed) return;
      this._setHoveredCell(action ? { r: action.r, c: action.c } : null);
      if (this.context.onHover) {
        this.context.onHover(action ? { label: coordLabel(action.r, action.c), action } : null);
      }
    };

    this._onPointerMove = (e) => {
      if (!this.interactive) return;
      if (e.pointerType === 'touch') {
        if (this.aimingPointerId !== e.pointerId || !this.touchAimMode) return;
        emitHover(pickAction(e, 28));
        return;
      }
      emitHover(pickAction(e, 0));
    };

    this._onPointerDown = (e) => {
      if (!this.interactive) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      if (e.pointerType === 'touch' && this.touchAimMode) {
        this.aimingPointerId = e.pointerId;
        try { canvas.setPointerCapture(e.pointerId); } catch (_) {}
        emitHover(pickAction(e, 28));
      }
    };

    this._onPointerUp = (e) => {
      if (!this.interactive) return;
      if (e.pointerType === 'touch' && this.touchAimMode) {
        if (this.aimingPointerId !== e.pointerId) return;
        this.aimingPointerId = null;
        const action = pickAction(e, 28);
        emitHover(null);
        if (action && this.context.onAction) this.context.onAction(action);
        return;
      }
      const action = pickAction(e, 0);
      if (action && this.context.onAction) this.context.onAction(action);
    };

    this._onPointerCancel = () => {
      this.aimingPointerId = null;
      emitHover(null);
    };

    this._onContextLost = (e) => {
      if (e && e.preventDefault) e.preventDefault();
      if (this.context.onStatusChange) {
        this.context.onStatusChange({
          engine: 'three',
          state: 'context-lost',
          reason: 'WebGL コンテキストが喪失しました（webglcontextlost）'
        });
      }
    };

    canvas.addEventListener('pointermove', this._onPointerMove);
    canvas.addEventListener('pointerdown', this._onPointerDown);
    canvas.addEventListener('pointerup', this._onPointerUp);
    canvas.addEventListener('pointerleave', this._onPointerCancel);
    canvas.addEventListener('pointercancel', this._onPointerCancel);
    canvas.addEventListener('webglcontextlost', this._onContextLost, false);
  }

  // ---------- 共通 BoardRendererAdapter メソッド ----------

  render(frame) {
    if (!frame || !frame.view || this.disposed) return;
    const { view, events = [], actions = [], result = null, meta = {} } = frame;

    this.boardState = view.board;
    this.currentTurnColor = view.turn || BLACK;
    this.lastMove = view.lastMove || null;
    this.winLine = (result && result.winLine) ? result.winLine : (view.winLine || null);

    const isSpectator = meta.role === 'spectator';
    this.legalActions = isSpectator ? [] : actions;
    this.legalActionMap.clear();
    for (const a of this.legalActions) {
      this.legalActionMap.set(`${a.r},${a.c}`, a);
    }

    this.interactive = !isSpectator && this.legalActions.length > 0;
    if (this.renderer) {
      this.renderer.domElement.style.cursor = this.interactive ? 'pointer' : 'default';
    }
    if (!this.interactive) this._setHoveredCell(null);

    // 1. イベントから配置アニメーションをスケジュール
    const placeEvents = this.reducedMotion ? [] : events.filter(ev => ev.type === 'place');
    for (const ev of placeEvents) {
      this._startDropAnimation(ev.r, ev.c, ev.color);
    }

    // 2. 静止石を InstancedMesh（または個別Mesh）へ反映
    this._syncStaticStones();

    // 3. 合法手・最終手・勝利リングを更新
    this._updateLegalMarkers(view.candidateMoves || this.legalActions);
    this._updateLastMoveMarker();
    this._updateWinRings();

    this._requestRender(true);
  }

  renderSpectator(publicView, events = []) {
    this.render({
      view: publicView,
      events,
      actions: [],
      result: publicView && publicView.result ? publicView.result : null,
      meta: { role: 'spectator' }
    });
  }

  setOptions(partial = {}) {
    let dirty = false;
    if (partial.cameraPreset && CAMERA_PRESETS[partial.cameraPreset]) {
      this.cameraPreset = partial.cameraPreset;
      this.resize();
      dirty = true;
    }
    if (partial.legalDisplayMode !== undefined) {
      this.legalDisplayMode = partial.legalDisplayMode;
      this._updateLegalMarkers(this.lastLegalDisplaySource || this.legalActions);
      dirty = true;
    }
    if (partial.touchAimMode !== undefined) {
      this.touchAimMode = !!partial.touchAimMode;
    }
    if (partial.reducedMotion !== undefined) {
      this.reducedMotion = !!partial.reducedMotion;
    }
    if (partial.instancedPieces !== undefined && partial.instancedPieces !== this.instancedPieces) {
      this.instancedPieces = !!partial.instancedPieces;
      this._syncStaticStones();
      dirty = true;
    }
    if (partial.renderMode !== undefined && partial.renderMode !== this.renderMode) {
      this.renderMode = partial.renderMode === 'continuous' ? 'continuous' : 'ondemand';
      dirty = true;
    }
    if (dirty) this._requestRender(true);
  }

  setVisible(visible) {
    if (this.renderer && this.renderer.domElement) {
      this.renderer.domElement.style.display = visible ? 'block' : 'none';
    }
    if (visible) this._requestRender(true);
  }

  resize(explicitRect) {
    if (!this.container || !this.renderer || this.disposed) return;
    const rect = explicitRect || this.container.getBoundingClientRect();
    const width = Math.max(240, Math.floor(rect.width));
    const height = Math.max(240, Math.floor(rect.height));
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(width, height, false);
    this._fitCamera(width, height);
    this._requestRender(true);
  }

  captureSnapshot(mimeType = 'image/jpeg', quality = 0.6) {
    if (!this.renderer || !this.renderer.domElement) return null;
    try {
      return this.renderer.domElement.toDataURL(mimeType, quality);
    } catch (_) {
      return null;
    }
  }

  simulateContextLost() {
    if (!this.renderer || !this.renderer.domElement) return;
    const canvas = this.renderer.domElement;
    const gl = this.renderer.getContext();
    const ext = gl && gl.getExtension ? gl.getExtension('WEBGL_lose_context') : null;
    if (ext) {
      ext.loseContext();
    } else {
      canvas.dispatchEvent(new Event('webglcontextlost'));
    }
  }

  // ---------- 内部描画同期 ----------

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

  _clearIndividualMeshes() {
    for (let r = 0; r < SIZE; r++) {
      for (let c = 0; c < SIZE; c++) {
        if (this.individualMeshes[r][c]) {
          this.individualGroup.remove(this.individualMeshes[r][c]);
          this.individualMeshes[r][c] = null;
        }
      }
    }
  }

  _syncStaticStones() {
    if (!this.boardState || !this.instBlack) return;

    if (this.instancedPieces) {
      this._clearIndividualMeshes();
      let bIdx = 0;
      let wIdx = 0;
      let sIdx = 0;
      for (let r = 0; r < SIZE; r++) {
        for (let c = 0; c < SIZE; c++) {
          const val = this.boardState[r][c];
          if (val === EMPTY) continue;
          if (this.animatingKeys.has(`${r},${c}`)) continue;

          const { x, z } = rcToXZ(r, c);
          this.dummyObj.position.set(x, STONE_Y, z);
          this.dummyObj.scale.set(1, 1, 1);
          this.dummyObj.rotation.set(0, 0, 0);
          this.dummyObj.updateMatrix();
          if (val === BLACK) this.instBlack.setMatrixAt(bIdx++, this.dummyObj.matrix);
          else this.instWhite.setMatrixAt(wIdx++, this.dummyObj.matrix);

          this.dummyObj.position.set(x, 0.005, z);
          this.dummyObj.updateMatrix();
          this.instShadows.setMatrixAt(sIdx++, this.dummyObj.matrix);
        }
      }
      this.instBlack.count = bIdx;
      this.instWhite.count = wIdx;
      this.instShadows.count = sIdx;
      this.instBlack.instanceMatrix.needsUpdate = true;
      this.instWhite.instanceMatrix.needsUpdate = true;
      this.instShadows.instanceMatrix.needsUpdate = true;
    } else {
      // 個別Meshモード（InstancedMesh との A/B 性能比較用）
      this.instBlack.count = 0;
      this.instWhite.count = 0;
      this.instShadows.count = 0;
      for (let r = 0; r < SIZE; r++) {
        for (let c = 0; c < SIZE; c++) {
          const val = this.boardState[r][c];
          const existing = this.individualMeshes[r][c];
          if (val === EMPTY || this.animatingKeys.has(`${r},${c}`)) {
            if (existing) {
              this.individualGroup.remove(existing);
              this.individualMeshes[r][c] = null;
            }
            continue;
          }
          if (existing && existing.userData.color !== val) {
            this.individualGroup.remove(existing);
            this.individualMeshes[r][c] = null;
          }
          if (!this.individualMeshes[r][c]) {
            const g = this._createStoneGroup(val);
            const { x, z } = rcToXZ(r, c);
            g.position.set(x, 0, z);
            this.individualGroup.add(g);
            this.individualMeshes[r][c] = g;
          }
        }
      }
    }
  }

  _startDropAnimation(r, c, color) {
    const key = `${r},${c}`;
    // 既存アニメがあれば置き換え
    for (let i = this.activeDrops.length - 1; i >= 0; i--) {
      if (this.activeDrops[i].key === key) {
        this.animatingGroup.remove(this.activeDrops[i].group);
        this.activeDrops.splice(i, 1);
      }
    }
    this.animatingKeys.add(key);

    const group = this._createStoneGroup(color);
    const { x, z } = rcToXZ(r, c);
    group.position.set(x, 0, z);
    const { stoneMesh, contactMesh } = group.userData;
    stoneMesh.position.y = 2.65;
    stoneMesh.scale.set(0.92, 0.92, 0.92);
    contactMesh.scale.set(0.25, 0.25, 0.25);
    this.animatingGroup.add(group);

    this.activeDrops.push({
      key,
      r,
      c,
      group,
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
    const mat = new THREE.MeshBasicMaterial({ color: 0xffe066, transparent: true, opacity: 0.72, depthWrite: false });
    const mesh = new THREE.Mesh(this.rippleGeo, mat);
    mesh.position.set(x, 0.018, z);
    mesh.scale.set(0.65, 0.65, 0.65);
    scene.add(mesh);
    this.activeRipples.push({ mesh, mat, elapsed: 0, duration: 0.34 });
  }

  _updateLegalMarkers(candidateList) {
    this.lastLegalDisplaySource = candidateList;
    if (!this.legalInstanced) return;
    if (!this.interactive || this.legalDisplayMode === 'none') {
      this.legalInstanced.count = 0;
      this.legalInstanced.instanceMatrix.needsUpdate = true;
      return;
    }

    const list = this.legalDisplayMode === 'all' ? this.legalActions : (candidateList || this.legalActions);
    this.legalMat.opacity = this.legalDisplayMode === 'all' ? 0.34 : 0.64;
    this.legalMat.color.setHex(this.legalDisplayMode === 'all' ? 0x56d4ff : 0x79f2c0);

    let idx = 0;
    for (const m of list) {
      const { x, z } = rcToXZ(m.r, m.c);
      this.dummyObj.position.set(x, 0, z);
      this.dummyObj.scale.setScalar(this.legalDisplayMode === 'all' ? 0.78 : 1.0);
      this.dummyObj.rotation.set(0, 0, 0);
      this.dummyObj.updateMatrix();
      this.legalInstanced.setMatrixAt(idx++, this.dummyObj.matrix);
    }
    this.legalInstanced.count = idx;
    this.legalInstanced.instanceMatrix.needsUpdate = true;
  }

  _setHoveredCell(cell) {
    this.hoveredCell = cell;
    if (!this.ghostMesh || !this.reticleMesh) return;
    if (!cell || !this.interactive) {
      this.ghostMesh.visible = false;
      this.reticleMesh.visible = false;
      this._requestRender(true);
      return;
    }
    const { x, z } = rcToXZ(cell.r, cell.c);
    this.ghostMesh.material = this.currentTurnColor === BLACK ? this.ghostMatBlack : this.ghostMatWhite;
    this.ghostMesh.position.set(x, STONE_Y + 0.11, z);
    this.ghostMesh.visible = true;
    this.reticleMesh.position.set(x, 0.016, z);
    this.reticleMesh.scale.set(1, 1, 1);
    this.reticleMesh.visible = true;
    this._requestRender(true);
  }

  _updateLastMoveMarker() {
    if (!this.lastMoveMesh) return;
    if (!this.lastMove) {
      this.lastMoveMesh.visible = false;
      return;
    }
    const { x, z } = rcToXZ(this.lastMove.r, this.lastMove.c);
    this.lastMoveMesh.position.set(x, STONE_Y * 2 + 0.025, z);
    this.lastMoveMesh.visible = true;
  }

  _updateWinRings() {
    for (const ring of this.winRings) {
      if (this.scene) this.scene.remove(ring);
    }
    this.winRings = [];
    if (!this.winLine || !this.scene) return;
    const { THREE } = this;
    for (const [r, c] of this.winLine) {
      const { x, z } = rcToXZ(r, c);
      const ring = new THREE.Mesh(this.winRingGeo, this.winRingMat);
      ring.position.set(x, 0.022, z);
      this.scene.add(ring);
      this.winRings.push(ring);
    }
  }

  // ---------- オンデマンド描画スケジューラ ----------

  _hasActiveAnimations() {
    return this.activeDrops.length > 0 || this.activeRipples.length > 0 || (!this.reducedMotion && this.winRings.length > 0);
  }

  _requestRender(markDirty = true) {
    if (this.disposed || !this.renderer) return;
    if (markDirty) this.needsRender = true;
    if (this.rafId !== null) return;
    this.lastFrameTs = performance.now();
    this.rafId = requestAnimationFrame(this._tick);
  }

  _tick = (now) => {
    this.rafId = null;
    if (this.disposed || !this.renderer) return;

    const rawMs = now - this.lastFrameTs;
    const dt = Math.min(0.05, Math.max(0.001, rawMs / 1000));
    this.lastFrameTs = now;

    const animating = this._hasActiveAnimations();
    const shouldDraw = this.renderMode === 'continuous' || this.needsRender || animating;

    if (shouldDraw) {
      this.needsRender = false;
      this._updateAnimations(dt, (now - this.clockStart) / 1000);
      this.renderer.render(this.scene, this.camera);
      this._recordRender(now, rawMs);
    }

    // オンデマンド描画：アニメも連続モードもなければ rAF を完全停止して負荷を 0 に落とす
    if (this.renderMode === 'continuous' || this.needsRender || this._hasActiveAnimations()) {
      this.rafId = requestAnimationFrame(this._tick);
    }
  };

  _updateAnimations(dt, t) {
    let finishedAnyDrop = false;

    for (let i = this.activeDrops.length - 1; i >= 0; i--) {
      const d = this.activeDrops[i];
      d.elapsed += dt;
      const p = Math.min(1, d.elapsed / d.duration);

      if (p < 0.65) {
        const u = p / 0.65;
        const ease = u * u * u;
        d.stoneMesh.position.y = 2.65 * (1 - ease) + STONE_Y;
        const sc = 0.92 + 0.08 * ease;
        d.stoneMesh.scale.set(sc, sc, sc);
        const cs = 0.25 + 0.75 * ease;
        d.contactMesh.scale.set(cs, cs, cs);
      } else {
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
        this.animatingGroup.remove(d.group);
        this.animatingKeys.delete(d.key);
        this.activeDrops.splice(i, 1);
        finishedAnyDrop = true;
      }
    }

    if (finishedAnyDrop) {
      // 着地完了した石を静止 InstancedMesh へ統合
      this._syncStaticStones();
    }

    for (let i = this.activeRipples.length - 1; i >= 0; i--) {
      const rp = this.activeRipples[i];
      rp.elapsed += dt;
      const p = Math.min(1, rp.elapsed / rp.duration);
      const sc = 0.65 + (1 - Math.pow(1 - p, 2)) * 1.55;
      rp.mesh.scale.set(sc, sc, sc);
      rp.mat.opacity = (1 - p) * 0.68;
      if (p >= 1) {
        this.scene.remove(rp.mesh);
        rp.mat.dispose();
        this.activeRipples.splice(i, 1);
      }
    }

    if (this.renderMode === 'continuous' && this.ghostMesh && this.ghostMesh.visible) {
      this.ghostMesh.position.y = STONE_Y + 0.11 + Math.sin(t * 5.0) * 0.04;
      const pulse = 1 + Math.sin(t * 6.0) * 0.07;
      this.reticleMesh.scale.set(pulse, pulse, pulse);
    }

    if (this.winRings.length && !this.reducedMotion) {
      const pulse = 1 + Math.sin(t * 5.5) * 0.12;
      for (const ring of this.winRings) ring.scale.set(pulse, pulse, pulse);
    }
  }

  _recordRender(now, rawMs) {
    this.totalRenders++;
    this.renderTimestamps.push(now);
    const cutoff = now - 1000;
    while (this.renderTimestamps.length && this.renderTimestamps[0] < cutoff) {
      this.renderTimestamps.shift();
    }

    if (rawMs > 0 && rawMs < 200) {
      this.frameTimes.push(rawMs);
      if (this.frameTimes.length > 60) this.frameTimes.shift();
      const sum = this.frameTimes.reduce((a, b) => a + b, 0);
      this.avgFrameMs = sum / this.frameTimes.length;
      this.fps = Math.min(120, 1000 / Math.max(1, this.avgFrameMs));
      const sorted = this.frameTimes.slice().sort((a, b) => a - b);
      this.p95FrameMs = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))];
    }
  }

  getMetrics() {
    const now = performance.now();
    const cutoff = now - 1000;
    while (this.renderTimestamps.length && this.renderTimestamps[0] < cutoff) {
      this.renderTimestamps.shift();
    }
    const info = this.renderer ? this.renderer.info : null;
    const rect = this.container ? this.container.getBoundingClientRect() : { width: 0, height: 0 };
    return {
      engine: this.instancedPieces ? 'Three.js (InstancedMesh)' : 'Three.js (個別Mesh)',
      engineKind: 'three',
      renderMode: this.renderMode,
      fps: this.renderTimestamps.length > 0 ? Math.round(this.fps) : 0,
      rendersPerSec: this.renderTimestamps.length,
      totalRenders: this.totalRenders,
      avgFrameMs: Number(this.avgFrameMs.toFixed(2)),
      p95FrameMs: Number(this.p95FrameMs.toFixed(2)),
      drawCalls: info ? info.render.calls : 0,
      triangles: info ? info.render.triangles : 0,
      domNodes: this.container ? this.container.querySelectorAll('*').length : 0,
      dpr: this.renderer ? Number(this.renderer.getPixelRatio().toFixed(2)) : 1,
      viewport: `${Math.round(rect.width)}×${Math.round(rect.height)}`,
      instancedPieces: this.instancedPieces,
      preserveDrawingBuffer: this.preserveDrawingBuffer
    };
  }

  dispose() {
    this.disposed = true;
    if (this.rafId !== null) cancelAnimationFrame(this.rafId);
    if (this.resizeObserver) this.resizeObserver.disconnect();
    if (this.renderer && this.renderer.domElement) {
      const c = this.renderer.domElement;
      c.removeEventListener('pointermove', this._onPointerMove);
      c.removeEventListener('pointerdown', this._onPointerDown);
      c.removeEventListener('pointerup', this._onPointerUp);
      c.removeEventListener('pointerleave', this._onPointerCancel);
      c.removeEventListener('pointercancel', this._onPointerCancel);
      c.removeEventListener('webglcontextlost', this._onContextLost);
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
    if (this.textures) Object.values(this.textures).forEach(t => t && t.dispose());
    if (this.renderer) this.renderer.dispose();
    if (this.container) this.container.innerHTML = '';
  }
}
