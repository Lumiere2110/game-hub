// ルドーの 3D の盤（Three.js で描く）。カメラは固定。渡された内容を見せるだけで、ルールも進行も知らない。
// 2D の盤（view-dom.js）と同じ draw() / roll() / setVisible() を持つので、差し替えて使える。
//
// 座標：盤の中心が原点。1マスの幅が 1。x は列（右が正）、z は行（手前が正）、y は高さ。
import * as THREE from 'https://unpkg.com/three@0.180.0/build/three.module.min.js';
import { trackCell } from './rules.js';
import { SIZE, COLORS, PIPS, TRACK, HOME_COLUMN, BASE_ORIGIN, baseSpot, layoutTokens } from './board.js';

const SEATS = [0, 1, 2, 3], TOKENS = [0, 1, 2, 3];
const HOP_MS = 200, SLIDE_MS = 200, RETURN_MS = 380;    // 1マス進む、場所をゆずる、取られて陣地へ戻る
const SPREAD = 1.35;          // 重なったコマのずらし方（2D より少し広げる）
const DICE_SIZE = 0.8;       // 大きいと、後ろにある緑のゴールのコマが隠れる
const toX = c => c - SIZE / 2, toZ = r => r - SIZE / 2;
const UP = new THREE.Vector3(0, 1, 0);

// container：3D の画面を入れる要素　　onToken(seat, token)：動かせるコマが押されたとき
// onDice()：振れるときに、さいころが押されたとき　　onLost()：3D を表示できなくなったとき
// WebGL が使えない環境では、ここでエラーになる（呼ぶ側で 2D に戻す）
export function createBoard3d({ container, onToken, onDice, onLost }) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  const canvas = renderer.domElement;
  container.appendChild(canvas);

  const scene = new THREE.Scene();
  const camera = createCamera();
  addLights(scene);
  addBoard(scene);
  const turnMarks = BASE_ORIGIN.map(origin => addTurnMark(scene, origin));

  // 動くもの … { object, ring（押せるときの光る輪）, hit（押せる範囲）, motion（動いている途中のもの） }
  const pawnBase = createPawnBase(), pawnParts = createPawnParts();
  const white = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.5 });
  const pawns = COLORS.map(color => {
    const material = new THREE.MeshStandardMaterial({ color: color.hex, roughness: 0.35 });
    return TOKENS.map(() => {
      const pawn = createPiece(0.5, 1);
      pawn.object.add(shadowed(new THREE.Mesh(pawnBase, white)));
      for (const geometry of pawnParts) pawn.object.add(shadowed(new THREE.Mesh(geometry, material)));
      return { ...pawn, target: null };
    });
  });
  const dice = createPiece(0.72, 0.9);
  const cube = shadowed(createDice());
  cube.position.y = DICE_SIZE / 2;
  dice.object.add(cube);           // さいころは中央に置く。輪は回さないように、立方体だけを回す
  const pieces = [dice, ...pawns.flat()];

  // radius と height … 押せる範囲（見た目より少し大きい円柱）
  function createPiece(radius, height) {
    const object = new THREE.Group();
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(radius - 0.1, radius, 40).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0xffe066 })
    );
    ring.position.y = 0.02;
    ring.visible = false;
    const hit = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, height, 12).translate(0, height / 2, 0));
    hit.visible = false;           // 見えないが、押した場所を調べるのには使える
    object.add(ring, hit);
    scene.add(object);
    return { object, ring, hit, motion: null };
  }

  // ---------- 動き ----------
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

  // コマを置く場所を変える。離れていれば動かして見せる
  // 行き先は先に決まっているので、途中で次の行き先に変わっても、最後は必ず正しい場所に着く
  function movePawn(pawn, x, z, scale, isMoving, instant) {
    const old = pawn.target;
    if (old && !instant && old.x === x && old.z === z && old.scale === scale) return;
    pawn.target = { x, z, scale };
    const { object } = pawn;
    const from = object.position.clone(), fromScale = object.scale.x;
    const distance = Math.hypot(x - from.x, z - from.z);
    const isReturn = !isMoving && distance > 1.5;
    const height = isMoving ? 0.55 : isReturn ? 2 : 0;
    const update = t => {
      const eased = t * t * (3 - 2 * t);
      object.position.set(from.x + (x - from.x) * eased, from.y * (1 - t) + Math.sin(t * Math.PI) * height, from.z + (z - from.z) * eased);
      object.scale.setScalar(fromScale + (scale - fromScale) * eased);
    };
    startMotion(pawn, isMoving ? HOP_MS : isReturn ? RETURN_MS : SLIDE_MS, update, !old || instant);
  }
  function startMotion(piece, duration, update, instant) {
    if (instant || reducedMotion.matches) {
      piece.motion = null;
      update(1);
      return;
    }
    update(0);
    piece.motion = { start: performance.now(), duration, update };
  }

  // さいころを、value の目が上になる向きに置く
  function setDice(value) {
    dice.motion = null;
    cube.quaternion.copy(faceUp(value));
    cube.position.y = DICE_SIZE / 2;
  }

  // ---------- 押す ----------
  let content = null;         // 今見せている内容
  let hovered = null;         // 指しているもの
  const raycaster = new THREE.Raycaster();

  // 今押せるもの。[{ piece, press }]
  function pressable() {
    if (!content) return [];
    const { state, movable, canRoll } = content;
    return [
      ...movable.map(token => ({ piece: pawns[state.turn][token], press: () => onToken(state.turn, token) })),
      ...(canRoll ? [{ piece: dice, press: onDice }] : [])
    ];
  }
  function targetAt(event) {
    // まだ描いていない変更があっても、今の場所で調べられるようにする
    camera.updateMatrixWorld();
    scene.updateMatrixWorld();
    const box = canvas.getBoundingClientRect();
    raycaster.setFromCamera(new THREE.Vector2(
      (event.clientX - box.left) / box.width * 2 - 1,
      1 - (event.clientY - box.top) / box.height * 2
    ), camera);
    const targets = pressable();
    const [hit] = raycaster.intersectObjects(targets.map(target => target.piece.hit));
    return hit ? targets.find(target => target.piece.hit === hit.object) : null;
  }
  function setHovered(piece) {
    hovered = piece;
    canvas.style.cursor = piece ? 'pointer' : '';
    for (const { ring } of pieces) ring.scale.setScalar(1);
    if (piece) piece.ring.scale.setScalar(1.2);
    requestRender();
  }
  canvas.addEventListener('pointermove', event => {
    const target = targetAt(event), piece = target ? target.piece : null;
    if (piece !== hovered) setHovered(piece);
  });
  canvas.addEventListener('pointerleave', () => { if (hovered) setHovered(null); });
  canvas.addEventListener('click', event => {
    const target = targetAt(event);
    if (target) target.press();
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
    for (const piece of pieces) {
      if (!piece.motion) continue;
      const { start, duration, update } = piece.motion;
      const t = Math.min(Math.max((now - start) / duration, 0), 1);
      update(t);
      if (t === 1) piece.motion = null;
    }
    renderer.render(scene, camera);
    if (pieces.some(piece => piece.motion)) requestRender();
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
    // state / turn / movable / moving は 2D の盤と同じ。dice：さいころの目　rolling：振っている途中か
    // canRoll：今さいころを振れるか　instant：動きをつけずに、すぐ今の形にする
    draw(next) {
      content = next;
      const { state, turn, movable, moving, canRoll, instant } = content;
      for (const seat of SEATS) {
        turnMarks[seat].visible = turn === seat;
        pawns[seat].forEach((pawn, token) => {
          pawn.object.visible = state.active.includes(seat);
          if (!pawn.object.visible) pawn.target = pawn.motion = null;
          pawn.ring.visible = seat === state.turn && movable.includes(token);
        });
      }
      for (const { seat, token, spot: [r, c], shift: [dr, dc], scale } of layoutTokens(state)) {
        const isMoving = !!moving && moving.seat === seat && moving.token === token;
        movePawn(pawns[seat][token], toX(c + dc * SPREAD), toZ(r + dr * SPREAD), scale, isMoving, instant);
      }
      dice.ring.visible = canRoll;
      if (!content.rolling) setDice(content.dice);
      if (hovered && !pressable().some(target => target.piece === hovered)) setHovered(null);
      requestRender();
    },
    // さいころを振る動き。終わると value の目が上になる
    roll(value, duration) {
      const end = faceUp(value), turn = new THREE.Quaternion(), matrix = new THREE.Matrix4();
      const axis = new THREE.Vector3(Math.random() - 0.5, 0.3, Math.random() - 0.5).normalize();
      startMotion(dice, duration, t => {
        const left = 1 - t;
        cube.quaternion.copy(end).premultiply(turn.setFromAxisAngle(axis, left * left * Math.PI * 5));
        // 傾いているときに盤へめり込まないよう、いちばん低い角の分だけ持ち上げる
        const e = matrix.makeRotationFromQuaternion(cube.quaternion).elements;
        const lowest = (Math.abs(e[1]) + Math.abs(e[5]) + Math.abs(e[9])) * DICE_SIZE / 2;
        cube.position.y = lowest + Math.abs(Math.cos(t * Math.PI * 2.5)) * left * 1.6;
      });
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
function shadowed(mesh) {
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}

// 手前の高いところから、盤全体を見下ろす固定カメラ
function createCamera() {
  const camera = new THREE.PerspectiveCamera(24, 1, 1, 100);
  camera.position.set(0, 36.5, 18);
  camera.lookAt(0, 0, 0.2);
  return camera;
}

function addLights(scene) {
  scene.add(new THREE.HemisphereLight(0xffffff, 0x8890b0, 1.9));
  const sun = new THREE.DirectionalLight(0xffffff, 1.7);
  sun.position.set(-8, 18, 6);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -11, right: 11, top: 11, bottom: -11, near: 1, far: 40 });
  sun.shadow.normalBias = 0.03;
  scene.add(sun);
}

// 盤面と、まわりの枠
function addBoard(scene) {
  const face = new THREE.Mesh(
    new THREE.PlaneGeometry(SIZE, SIZE).rotateX(-Math.PI / 2),
    new THREE.MeshStandardMaterial({ map: createBoardTexture(), roughness: 0.9 })
  );
  face.receiveShadow = true;
  scene.add(face);

  const material = new THREE.MeshStandardMaterial({ color: 0x2c3566, roughness: 0.6 });
  const addBox = (width, depth, x, z) => {
    const box = shadowed(new THREE.Mesh(new THREE.BoxGeometry(width, 0.8, depth), material));
    box.position.set(x, 0.15 - 0.4, z);           // 枠は盤面より少しだけ高い
    scene.add(box);
  };
  const edge = 0.4, side = SIZE / 2 + edge / 2;
  addBox(SIZE + edge * 2, edge, 0, -side);
  addBox(SIZE + edge * 2, edge, 0, side);
  addBox(edge, SIZE, -side, 0);
  addBox(edge, SIZE, side, 0);
}

// 手番の色の陣地を囲む、白い四角の線
function addTurnMark(scene, [r, c]) {
  const outer = 2.9, inner = 2.68;
  const shape = new THREE.Shape([[-outer, -outer], [outer, -outer], [outer, outer], [-outer, outer]].map(([x, y]) => new THREE.Vector2(x, y)));
  shape.holes.push(new THREE.Path([[-inner, -inner], [-inner, inner], [inner, inner], [inner, -inner]].map(([x, y]) => new THREE.Vector2(x, y))));
  const mark = new THREE.Mesh(new THREE.ShapeGeometry(shape).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffffff }));
  mark.position.set(toX(c + 3), 0.015, toZ(r + 3));
  mark.visible = false;
  scene.add(mark);
  return mark;
}

// 盤面の絵。マスの場所と色は 2D の盤と同じ
function createBoardTexture() {
  const cell = 128, size = cell * SIZE;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const g = canvas.getContext('2d');
  const square = (r, c, n, color) => {
    g.fillStyle = color;
    g.fillRect(c * cell, r * cell, n * cell, n * cell);
    g.strokeStyle = 'rgba(40,40,70,0.4)';
    g.lineWidth = 4;
    g.strokeRect(c * cell, r * cell, n * cell, n * cell);
  };
  // マスの中心を原点にして、点をつないだ形を塗る（大きさの単位は1マス）
  const shape = (r, c, angle, color, points) => {
    g.save();
    g.translate((c + 0.5) * cell, (r + 0.5) * cell);
    g.rotate(angle);
    g.fillStyle = color;
    g.beginPath();
    for (const [x, y] of points) g.lineTo(x * cell, y * cell);
    g.fill();
    g.restore();
  };
  const ARROW = [[-0.28, -0.07], [0.04, -0.07], [0.04, -0.23], [0.3, 0], [0.04, 0.23], [0.04, 0.07], [-0.28, 0.07]];
  const STAR = Array.from({ length: 10 }, (_, i) => {
    const angle = i * Math.PI / 5 - Math.PI / 2, radius = i % 2 ? 0.13 : 0.32;
    return [Math.cos(angle) * radius, Math.sin(angle) * radius];
  });

  g.fillStyle = '#f4f1e8';
  g.fillRect(0, 0, size, size);
  const starts = SEATS.map(seat => trackCell(seat, 0)), stars = SEATS.map(seat => trackCell(seat, 8));
  TRACK.forEach(([r, c], index) => {
    const seat = starts.indexOf(index);
    square(r, c, 1, seat >= 0 ? COLORS[seat].hex : '#f4f1e8');
    if (seat >= 0) shape(r, c, seat * Math.PI / 2, '#ffffff', ARROW);      // 進む向き
    else if (stars.includes(index)) shape(r, c, 0, '#8b8b98', STAR);
  });
  HOME_COLUMN.forEach((cells, seat) => cells.forEach(([r, c]) => square(r, c, 1, COLORS[seat].hex)));
  BASE_ORIGIN.forEach(([r, c], seat) => {
    square(r, c, 6, COLORS[seat].hex);
    g.fillStyle = '#fbfaf6';
    g.beginPath();
    g.roundRect((c + 1) * cell, (r + 1) * cell, 4 * cell, 4 * cell, 0.45 * cell);
    g.fill();
    for (const token of TOKENS) {
      const [sr, sc] = baseSpot(seat, token);
      g.fillStyle = COLORS[seat].light;
      g.beginPath();
      g.arc(sc * cell, sr * cell, 0.65 * cell, 0, Math.PI * 2);
      g.fill();
    }
  });
  // 中央のゴール。席ごとの三角（赤は左、緑は上、黄は右、青は下）
  COLORS.forEach((color, seat) => shape(7, 7, seat * Math.PI / 2, color.hex, [[0, 0], [-1.5, -1.5], [-1.5, 1.5]]));

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

// コマの足元の白い台。同じ色のマスに乗っても、コマの場所が分かるようにする
function createPawnBase() {
  return new THREE.CylinderGeometry(0.38, 0.38, 0.08, 32).translate(0, 0.04, 0);
}
// コマの形。すそが広がった胴と、丸い頭
function createPawnParts() {
  const outline = [[0, 0.08], [0.3, 0.08], [0.3, 0.14], [0.17, 0.3], [0.12, 0.52], [0.2, 0.57], [0.2, 0.61], [0, 0.64]];
  return [
    new THREE.LatheGeometry(outline.map(([x, y]) => new THREE.Vector2(x, y)), 32),
    new THREE.SphereGeometry(0.22, 28, 20).translate(0, 0.78, 0)
  ];
}

// さいころ。面の順番は Three.js の箱と同じ（右・左・上・下・手前・奥）で、向かい合う面の合計は 7
const DICE_FACES = [
  { value: 3, normal: [1, 0, 0] }, { value: 4, normal: [-1, 0, 0] },
  { value: 1, normal: [0, 1, 0] }, { value: 6, normal: [0, -1, 0] },
  { value: 2, normal: [0, 0, 1] }, { value: 5, normal: [0, 0, -1] }
];
// その目の面を真上に向ける回し方
function faceUp(value) {
  const { normal } = DICE_FACES.find(face => face.value === value);
  return new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(...normal), UP);
}
function createDice() {
  // 箱の角を丸める。角から round だけ内側の点を求め、そこから round の長さだけ外へ出す
  const geometry = new THREE.BoxGeometry(DICE_SIZE, DICE_SIZE, DICE_SIZE, 12, 12, 12);
  const { position, normal } = geometry.attributes;
  const round = 0.14, limit = DICE_SIZE / 2 - round;
  const point = new THREE.Vector3(), inner = new THREE.Vector3();
  for (let i = 0; i < position.count; i++) {
    point.fromBufferAttribute(position, i);
    inner.copy(point).clampScalar(-limit, limit);
    point.sub(inner).normalize();
    normal.setXYZ(i, point.x, point.y, point.z);
    point.multiplyScalar(round).add(inner);
    position.setXYZ(i, point.x, point.y, point.z);
  }
  return new THREE.Mesh(geometry, DICE_FACES.map(({ value }) =>
    new THREE.MeshStandardMaterial({ map: createPipTexture(value), roughness: 0.4 })));
}
function createPipTexture(value) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const g = canvas.getContext('2d');
  g.fillStyle = '#fbfaf6';
  g.fillRect(0, 0, 128, 128);
  g.fillStyle = value === 1 ? '#d8343a' : '#1c2040';
  for (const place of PIPS[value]) {
    g.beginPath();
    g.arc(34 + place % 3 * 30, 34 + Math.floor(place / 3) * 30, value === 1 ? 17 : 11, 0, Math.PI * 2);
    g.fill();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}
