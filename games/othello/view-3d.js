// オセロの 3D の盤（Three.js で描く）。カメラは固定。ルールは知らず、渡された内容を見せるだけ。
// 2D の盤（view-dom.js）と同じ show() と onAction を持つので、差し替えて使える。
//
// 座標：盤の中心が原点。1マスの幅が 1。x は列（右が正）、z は行（手前が正）、y は高さ。
import * as THREE from 'https://unpkg.com/three@0.180.0/build/three.module.min.js';
import { EMPTY, BLACK } from './rules.js';

const DISC_RADIUS = 0.41, DISC_HEIGHT = 0.14;
const DROP_MS = 260;          // 石が落ちてくる時間
const FLIP_MS = 340;          // 石が返る時間
const WAVE_MS = 55;           // 置いた場所から1マス離れるごとに、返り始めを遅らせる時間
const cellX = c => c - 3.5, cellZ = r => r - 3.5;
const REST_Y = DISC_HEIGHT / 2;   // 盤に置かれた石の中心の高さ

// container：3D の画面を入れる要素　　onAction(action)：置けるマスがクリックされたとき
// onLost()：3D を表示できなくなったとき
// WebGL が使えない環境では、ここでエラーになる（呼ぶ側で 2D に戻す）
export function createView3d({ container, onAction, onLost }) {
  // preserveDrawingBuffer … 観戦（画面を画像にして送る機能）で、盤が真っ黒にならないために必要
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  const canvas = renderer.domElement;
  container.appendChild(canvas);

  const scene = new THREE.Scene();
  const camera = createCamera();
  addLights(scene);
  addBoard(scene);

  // ---------- 石 ----------
  const discParts = createDiscParts();
  const discs = Array.from({ length: 8 }, () => Array(8).fill(null));   // { mesh, color }
  let moves = [];             // 動いている途中のもの。{ start, duration, update(0〜1) }

  function addDisc(r, c, color) {
    const mesh = new THREE.Group();
    for (const { geometry, material } of discParts) {
      const part = new THREE.Mesh(geometry, material);
      part.castShadow = part.receiveShadow = true;
      mesh.add(part);
    }
    mesh.position.set(cellX(c), REST_Y, cellZ(r));
    scene.add(mesh);
    discs[r][c] = { mesh };
    setColor(discs[r][c], color);
  }
  // 石は片面が黒、もう片面が白。上を向ける面を変えて色を表す
  function setColor(disc, color) {
    disc.color = color;
    disc.mesh.position.y = REST_Y;
    disc.mesh.quaternion.setFromAxisAngle(new THREE.Vector3(1, 0, 0), color === BLACK ? 0 : Math.PI);
  }

  // 動きを使わず、盤を今の状態にそろえる
  function syncBoard(board) {
    moves = [];
    for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) {
      const value = board[r][c], disc = discs[r][c];
      if (value === EMPTY) {
        if (disc) { scene.remove(disc.mesh); discs[r][c] = null; }
      } else if (!disc) addDisc(r, c, value);
      else setColor(disc, value);
    }
  }

  // ---------- 演出 ----------
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

  // 「置いた」「返した」を動きにする。最後の形は syncBoard で合わせてあるので、途中で止めても盤は正しい
  function playEvents(events) {
    const place = events.find(e => e.type === 'place');
    const flip = events.find(e => e.type === 'flip');
    if (!place || reducedMotion.matches) return;
    const now = performance.now();

    const placed = discs[place.r][place.c].mesh;
    addMove(now, DROP_MS, t => { placed.position.y = REST_Y + 1.6 * (1 - t * t); });

    for (const [r, c] of flip ? flip.cells : []) {
      const { mesh } = discs[r][c];
      const dr = r - place.r, dc = c - place.c;
      const distance = Math.max(Math.abs(dr), Math.abs(dc));
      // 置いた石から見て、向こう側へめくれるように回す
      const axis = new THREE.Vector3(dr, 0, -dc).normalize();
      const end = mesh.quaternion.clone();
      const turn = new THREE.Quaternion();
      addMove(now + DROP_MS + (distance - 1) * WAVE_MS, FLIP_MS, t => {
        const eased = t * t * (3 - 2 * t);
        mesh.quaternion.copy(end).premultiply(turn.setFromAxisAngle(axis, (eased - 1) * Math.PI));
        mesh.position.y = REST_Y + Math.sin(eased * Math.PI) * 0.75;
      });
    }
  }
  function addMove(start, duration, update) {
    update(0);
    moves.push({ start, duration, update });
  }

  // ---------- 置ける場所の目印とクリック ----------
  let actions = [];
  let hints = [];             // actions と同じ順の目印
  let hovered = null;         // 指している操作
  const hintGeometry = new THREE.CircleGeometry(0.15, 32).rotateX(-Math.PI / 2);
  const hintMaterial = new THREE.MeshBasicMaterial({ color: 0xffe066, transparent: true, opacity: 0.7 });

  function drawHints() {
    for (const mesh of hints) scene.remove(mesh);
    hints = actions.map(({ r, c }) => {
      const mesh = new THREE.Mesh(hintGeometry, hintMaterial);
      mesh.position.set(cellX(c), 0.012, cellZ(r));
      scene.add(mesh);
      return mesh;
    });
    setHovered(null);
  }
  function setHovered(action) {
    hovered = action;
    canvas.style.cursor = action ? 'pointer' : '';
    hints.forEach((mesh, i) => mesh.scale.setScalar(actions[i] === action ? 1.6 : 1));
    requestRender();
  }

  // 画面の位置から、その下にあるマスの操作を探す。置けないマスなら null
  const raycaster = new THREE.Raycaster();
  const boardPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  function actionAt(event) {
    const box = canvas.getBoundingClientRect();
    const point = new THREE.Vector2(
      (event.clientX - box.left) / box.width * 2 - 1,
      1 - (event.clientY - box.top) / box.height * 2
    );
    raycaster.setFromCamera(point, camera);
    const hit = raycaster.ray.intersectPlane(boardPlane, new THREE.Vector3());
    if (!hit) return null;
    const r = Math.floor(hit.z + 4), c = Math.floor(hit.x + 4);
    return actions.find(a => a.r === r && a.c === c) || null;
  }
  canvas.addEventListener('pointermove', event => {
    const action = actionAt(event);
    if (action !== hovered) setHovered(action);
  });
  canvas.addEventListener('pointerleave', () => { if (hovered) setHovered(null); });
  canvas.addEventListener('click', event => {
    const action = actionAt(event);
    if (action) onAction(action);
  });

  // ---------- 描画 ----------
  // 動きがあるときと、何か変わったときだけ描く（止まっている間はパソコンに負担をかけない）
  let visible = false, frame = null;
  function requestRender() {
    if (visible && frame === null) frame = requestAnimationFrame(render);
  }
  function render() {
    frame = null;
    if (!visible) return;
    const now = performance.now();
    moves = moves.filter(move => {
      const t = Math.min(Math.max((now - move.start) / move.duration, 0), 1);
      move.update(t);
      return t < 1;
    });
    renderer.render(scene, camera);
    if (moves.length > 0) requestRender();
  }

  // 表示する大きさが変わったら合わせる
  new ResizeObserver(() => {
    const { clientWidth, clientHeight } = container;
    if (!clientWidth || !clientHeight) return;
    renderer.setSize(clientWidth, clientHeight, false);
    camera.aspect = clientWidth / clientHeight;
    camera.updateProjectionMatrix();
    requestRender();
  }).observe(container);

  canvas.addEventListener('webglcontextlost', () => { if (visible) onLost(); });

  return {
    // 盤を今の内容に合わせる。view / events / actions は進行役の update と同じ
    show({ view, events, actions: nextActions }) {
      actions = nextActions;
      syncBoard(view.board);
      playEvents(events);
      drawHints();
      requestRender();
    },
    setVisible(value) {
      visible = value;
      container.hidden = !value;
      requestRender();
    }
  };
}

// ---------- 場面の部品 ----------

// 手前の少し高いところから、盤全体を見下ろす固定カメラ
function createCamera() {
  const camera = new THREE.PerspectiveCamera(33, 1, 0.1, 100);
  camera.position.set(0, 15.5, 9);
  camera.lookAt(0, 0, 0.25);
  return camera;
}

function addLights(scene) {
  scene.add(new THREE.HemisphereLight(0xdfe6ff, 0x24304a, 1.2));
  const sun = new THREE.DirectionalLight(0xffffff, 1.9);
  sun.position.set(-5, 11, 4);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -6, right: 6, top: 6, bottom: -6, near: 1, far: 25 });
  sun.shadow.normalBias = 0.02;
  scene.add(sun);
}

// 緑の盤面と、まわりの枠
function addBoard(scene) {
  const felt = new THREE.Mesh(
    new THREE.PlaneGeometry(8, 8).rotateX(-Math.PI / 2),
    new THREE.MeshStandardMaterial({ map: createBoardTexture(), roughness: 0.9 })
  );
  felt.receiveShadow = true;
  scene.add(felt);

  const frameMaterial = new THREE.MeshStandardMaterial({ color: 0x3b2417, roughness: 0.55 });
  const addBox = (width, height, depth, x, y, z) => {
    const box = new THREE.Mesh(new THREE.BoxGeometry(width, height, depth), frameMaterial);
    box.position.set(x, y, z);
    box.castShadow = box.receiveShadow = true;
    scene.add(box);
  };
  const edge = 0.35, height = 0.6, y = 0.12 - height / 2;   // 枠は盤面より少しだけ高い
  addBox(8 + edge * 2, height, edge, 0, y, -4 - edge / 2);
  addBox(8 + edge * 2, height, edge, 0, y, 4 + edge / 2);
  addBox(edge, height, 8, -4 - edge / 2, y, 0);
  addBox(edge, height, 8, 4 + edge / 2, y, 0);
}

// 盤面の絵（マスの線と4つの点）
function createBoardTexture() {
  const size = 1024, cell = size / 8;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const g = canvas.getContext('2d');
  g.fillStyle = '#0c6a3b';
  g.fillRect(0, 0, size, size);
  g.strokeStyle = '#06351e';
  g.lineWidth = 5;
  g.beginPath();
  for (let i = 0; i <= 8; i++) {
    g.moveTo(i * cell, 0); g.lineTo(i * cell, size);
    g.moveTo(0, i * cell); g.lineTo(size, i * cell);
  }
  g.stroke();
  g.fillStyle = '#06351e';
  for (const x of [2, 6]) for (const y of [2, 6]) {
    g.beginPath(); g.arc(x * cell, y * cell, 11, 0, Math.PI * 2); g.fill();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

// 石の上半分（黒）と下半分（白）。角を丸めた形を回して作る
function createDiscParts() {
  const half = DISC_HEIGHT / 2, round = 0.045;
  const outline = [new THREE.Vector2(DISC_RADIUS, 0)];
  for (let i = 0; i <= 6; i++) {
    const a = i / 6 * Math.PI / 2;
    outline.push(new THREE.Vector2(DISC_RADIUS - round + Math.cos(a) * round, half - round + Math.sin(a) * round));
  }
  outline.push(new THREE.Vector2(0, half));
  const top = new THREE.LatheGeometry(outline, 48);
  const bottom = top.clone().rotateX(Math.PI);
  return [
    { geometry: top, material: new THREE.MeshStandardMaterial({ color: 0x16181d, roughness: 0.35 }) },
    { geometry: bottom, material: new THREE.MeshStandardMaterial({ color: 0xf4f4ef, roughness: 0.35 }) }
  ];
}
