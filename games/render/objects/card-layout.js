// =====================================================================
//  トランプゲーム共通レイアウト計算（手札扇状配置・卓上列・チップスタック）
//  ブラックジャック・大富豪・UNO・七並べ・スピード等で共有可能な純粋計算モジュール。
// =====================================================================

/**
 * プレイヤー手札の扇状（ファン）3D 配置座標を計算する。
 * 選択カードは手前＆上方向へ浮き上がり、ホバー時は隣接カードをわずかに開く。
 * @param {number} count - 手札枚数
 * @param {Object} [opts]
 * @param {number} [opts.centerX=0]
 * @param {number} [opts.centerZ=3.4]
 * @param {number} [opts.baseY=0.14]
 * @param {number} [opts.maxWidth=8.6]
 * @param {number} [opts.idealSpacing=1.18]
 * @param {number} [opts.maxFanDeg=24]
 * @param {number} [opts.arcDepth=0.45]
 * @param {number} [opts.selectedIndex=-1]
 * @param {number} [opts.hoveredIndex=-1]
 * @returns {Array<{ index: number, x: number, y: number, z: number, rotY: number, rotX: number, selected: boolean, hovered: boolean }>}
 */
export function computeHandFanLayout(count, opts = {}) {
  if (count <= 0) return [];
  const centerX = opts.centerX ?? 0;
  const centerZ = opts.centerZ ?? 3.4;
  const baseY = opts.baseY ?? 0.14;
  const maxWidth = opts.maxWidth ?? 8.6;
  const idealSpacing = opts.idealSpacing ?? 1.18;
  const maxFanRad = ((opts.maxFanDeg ?? 24) * Math.PI) / 180;
  const arcDepth = opts.arcDepth ?? 0.45;
  const selectedIndex = opts.selectedIndex ?? -1;
  const hoveredIndex = opts.hoveredIndex ?? -1;

  const spacing = count > 1 ? Math.min(idealSpacing, maxWidth / (count - 1)) : 0;
  const mid = (count - 1) / 2;

  const slots = [];
  for (let i = 0; i < count; i++) {
    const norm = count > 1 ? (i - mid) / mid : 0; // -1 .. +1
    let spreadX = 0;
    if (hoveredIndex >= 0 && i !== hoveredIndex) {
      const dist = i - hoveredIndex;
      if (Math.abs(dist) <= 2) spreadX = Math.sign(dist) * (0.22 / Math.abs(dist));
    }

    const isSelected = i === selectedIndex;
    const isHovered = i === hoveredIndex;
    const liftY = (isSelected ? 0.42 : 0) + (isHovered ? 0.22 : 0);
    const pullZ = (isSelected ? -0.32 : 0) + (isHovered ? -0.14 : 0);

    slots.push({
      index: i,
      x: centerX + (i - mid) * spacing + spreadX,
      y: baseY + i * 0.012 + liftY,
      z: centerZ + (norm * norm) * arcDepth + pullZ,
      rotY: -norm * maxFanRad * 0.5,
      rotX: isSelected ? -0.22 : -0.08,
      selected: isSelected,
      hovered: isHovered
    });
  }
  return slots;
}

/**
 * 卓上カード列（ブラックジャックのディーラー／プレイヤー札など）の自動圧縮配置を計算する。
 * @param {number} count
 * @param {{ centerX?: number, rowZ?: number, baseY?: number, idealSpacing?: number, maxWidth?: number }} [opts]
 * @returns {Array<{ index: number, x: number, y: number, z: number }>}
 */
export function computeTableRowLayout(count, opts = {}) {
  if (count <= 0) return [];
  const centerX = opts.centerX ?? 0;
  const rowZ = opts.rowZ ?? 0;
  const baseY = opts.baseY ?? 0.02;
  const idealSpacing = opts.idealSpacing ?? 1.62;
  const maxWidth = opts.maxWidth ?? 9.2;

  const spacing = count > 1 ? Math.min(idealSpacing, maxWidth / (count - 1)) : 0;
  const startX = centerX - ((count - 1) * spacing) / 2;

  const out = [];
  for (let i = 0; i < count; i++) {
    out.push({
      index: i,
      x: startX + i * spacing,
      y: baseY + i * 0.008,
      z: rowZ
    });
  }
  return out;
}

/**
 * カジノチップ配列を複数カラムの立体スタック座標へ整理する。
 * @param {number[]} values
 * @param {{ baseX?: number, baseZ?: number, chipHeight?: number, maxPerStack?: number, columnGap?: number }} [opts]
 * @returns {Array<{ value: number, x: number, y: number, z: number, col: number, tier: number }>}
 */
export function computeChipStacksLayout(values, opts = {}) {
  const baseX = opts.baseX ?? 0;
  const baseZ = opts.baseZ ?? 0;
  const chipHeight = opts.chipHeight ?? 0.123;
  const maxPerStack = opts.maxPerStack ?? 8;
  const columnGap = opts.columnGap ?? 1.02;

  const out = [];
  values.forEach((value, idx) => {
    const col = Math.floor(idx / maxPerStack);
    const tier = idx % maxPerStack;
    out.push({
      value,
      x: baseX + col * columnGap,
      y: chipHeight * 0.5 + tier * chipHeight,
      z: baseZ,
      col,
      tier
    });
  });
  return out;
}
