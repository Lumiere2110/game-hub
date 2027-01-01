// =====================================================================
//  共通描画基盤 JSDoc 型境界定義（静的 ES Modules / ビルド不要）
//  - Draft PR #1 (docs/design/table-shell-spec.md) の Table Shell 仕様
//  - docs/shared-runtime-v1.md / games/core/session.js の共通実行基盤契約
//  と整合する描画領域内部の共通インターフェース定義。
// =====================================================================

/**
 * @typedef {'three' | 'css25d'} EngineKind
 * @typedef {'high' | 'medium' | 'low'} QualityPreset
 * @typedef {'standard' | 'low' | 'high'} CameraPreset
 * @typedef {'ondemand' | 'continuous'} RenderMode
 * @typedef {'candidates' | 'all' | 'none'} LegalDisplayMode
 * @typedef {'player' | 'spectator'} ParticipantRole
 */

/**
 * Table Shell 仕様（Draft PR #1）の TableEntityDescriptor 互換記述子。
 * @typedef {Object} TableEntityDescriptor
 * @property {string} id
 * @property {'board_cell' | 'piece' | 'card' | 'die' | 'chip'} kind
 * @property {?string} [ownerSeatId]
 * @property {'public' | 'owner_only' | 'hidden'} visibility
 * @property {{ x: number, y: number, z: number, rotY?: number, faceUp?: boolean }} transform
 * @property {boolean} [interactable]
 * @property {Object<string, *>} [data]
 */

/**
 * 共通ゲーム実行基盤（SessionV1 / core/session.js）から受け取る 1 更新フレーム。
 * @typedef {Object} RenderFrame
 * @property {Object<string, *>} view - playerView() または publicView() の可視状態
 * @property {Array<Object<string, *>>} [events] - 演出トリガ用イベント列（空なら即時同期）
 * @property {Array<Object<string, *>>} [actions] - 現在の合法手一覧（観戦・相手番は空配列）
 * @property {?Object<string, *>} [result] - 勝敗結果（対局中は null）
 * @property {{ sessionId?: string, revision?: number, role?: ParticipantRole, seatId?: string | number }} [meta]
 */

/**
 * 描画オプション（Table Shell から動的変更可能）。
 * @typedef {Object} RenderOptions
 * @property {CameraPreset} [cameraPreset]
 * @property {QualityPreset} [quality]
 * @property {RenderMode} [renderMode]
 * @property {number} [animationSpeed] - 0.5 / 1 / 2 / 4、0 は即時完了
 * @property {boolean} [reducedMotion]
 * @property {LegalDisplayMode} [legalDisplayMode]
 * @property {boolean} [touchAimMode]
 * @property {boolean} [instancedPieces]
 * @property {boolean} [preserveDrawingBuffer] - 既定 false（公開ビュー観戦を基本方針とする）
 * @property {number} [cdnTimeoutMs]
 * @property {boolean} [simulateCdnBlocked]
 * @property {boolean} [simulateWebGLUnavailable]
 */

/**
 * エンジン状態変化・フォールバック通知イベント。
 * @typedef {Object} EngineStatusEvent
 * @property {EngineKind} engine
 * @property {'ready' | 'fallback' | 'context-lost' | 'error'} state
 * @property {string} [reason]
 */

/**
 * RendererAdapter マウント時のコンテキスト。
 * @typedef {Object} RendererMountContext
 * @property {RenderOptions} [options]
 * @property {function(Object<string, *>): void} [onAction]
 * @property {function(?{ label?: string, action?: Object<string, *> }): void} [onHover]
 * @property {function(EngineStatusEvent): void} [onStatusChange]
 */

/**
 * 計測・品質制御用メトリクス。
 * @typedef {Object} RendererMetrics
 * @property {string} engine
 * @property {EngineKind} engineKind
 * @property {QualityPreset} quality
 * @property {RenderMode} renderMode
 * @property {number} animationSpeed
 * @property {number} fps
 * @property {number} rendersPerSec
 * @property {number} totalRenders
 * @property {number} avgFrameMs
 * @property {number} p95FrameMs
 * @property {number | string} drawCalls
 * @property {number | string} triangles
 * @property {number} domNodes
 * @property {number} trackedResources
 * @property {number} dpr
 * @property {string} viewport
 * @property {boolean} preserveDrawingBuffer
 */

/**
 * 共通 Renderer Adapter 契約。
 * Three.js 実装・CSS 2.5D 実装の双方がこの契約を実装する。
 * @typedef {Object} BoardRendererAdapter
 * @property {EngineKind} kind
 * @property {function(HTMLElement, RendererMountContext=): Promise<void>} mount
 * @property {function(RenderFrame): void} render
 * @property {function(Object<string, *>, Array<Object<string, *>>=): void} renderSpectator
 * @property {function(Array<Object<string, *>>): Promise<void>} [enqueueAnimations]
 * @property {function({ width: number, height: number }=): void} resize
 * @property {function(RenderOptions): (void | Promise<void>)} setOptions
 * @property {function(boolean): void} [setVisible]
 * @property {function(): RendererMetrics} getMetrics
 * @property {function(): void} dispose
 */

export const RENDER_CONTRACT_VERSION = 1;
