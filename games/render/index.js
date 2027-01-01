// =====================================================================
//  game-hub 共通描画基盤 エントリポイント（games/render/index.js）
//  Table Shell（Gemini）および共通ゲーム実行基盤（Codex）から利用する公開 API。
// =====================================================================

export { RENDER_CONTRACT_VERSION } from './types.js';
export { QUALITY_PRESETS, resolveQualityConfig, computeEffectiveDpr, scaledSegments } from './quality.js';
export { CAMERA_PRESETS, computeFixedCameraPose, computeCssStageMetrics } from './camera.js';
export { DEFAULT_THREE_CDNS, probeWebGLSupport, loadThreeModule, resetThreeLoaderCache } from './three-loader.js';
export { ANIMATION_SPEED_PRESETS, Easing, DICE_FACE_ROTATIONS, Trajectories, AnimationQueue } from './animator.js';
export { ResourceTracker, ThreeStage } from './three-stage.js';
export { createRendererManager } from './renderer-manager.js';

// 共通 3D オブジェクト＆レイアウト・CSS 2.5D キット
export { GO_STAR_PRESETS, createGokeBowl, createWoodenBoard } from './objects/wood-board.js';
export { createContactShadowTexture, createGoStoneAssets, createGoStoneMesh, createOthelloDiscAssets, createOthelloDiscMesh } from './objects/stones.js';
export { SHOGI_LABELS, LUDO_COLORS, createShogiPiece, createChessPiece, createStackedPieceGroup, createLudoPawn, createGenericPiece } from './objects/pieces.js';
export { CARD_DIMENSIONS, createCardAssetFactory } from './objects/cards.js';
export { computeHandFanLayout, computeTableRowLayout, computeChipStacksLayout } from './objects/card-layout.js';
export { createDiceMesh } from './objects/dice.js';
export { CHIP_STYLES, CHIP_DIMENSIONS, createChipAssetFactory } from './objects/chips.js';
export { ensureCss25dKitStyles, applyCss25dStageLayout, createCss25dCardEl, createCss25dChipEl } from './objects/css25d-kit.js';

// ゲーム適用アダプタ
export { GomokuThreeAdapter, GomokuCss25dAdapter, createGomokuRenderer } from './adapters/gomoku-adapter.js';
export { OthelloThreeAdapter, OthelloCss25dAdapter, createOthelloCompatView } from './adapters/othello-adapter.js';
export { projectBlackjackPublicView, BlackjackThreeAdapter, BlackjackCss25dAdapter, createBlackjackRenderer } from './adapters/blackjack-adapter.js';
export { ShowcaseThreeAdapter, ShowcaseCss25dAdapter, createShowcaseRenderer } from './adapters/sandbox-showcase.js';
