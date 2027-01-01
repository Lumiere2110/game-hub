# 共通 Renderer Adapter インターフェース仕様案（v1 Draft）

対象リポジトリ: `Lumiere2110/game-hub`
関連設計:
- Codex 共通ゲーム実行基盤: `docs/shared-runtime-v1.md`（`GameAdapterV1` / `SessionV1` / `publicView()` 観戦）および `games/core/session.js`（`{ view, events, actions, result }` 更新モデル）
- Gemini Table Shell: 外枠 UI シェル（ステージ領域・HUD・シート・カメラ/表示設定・オーバーレイ・通知・レスポンシブ管理）
- 描画システム方針: **Three.js（WebGL 3D）を主方式、CSS 2.5D を代替フォールバック方式**

---

## 1. 責務境界（3層分離）

描画層・シェル層・ゲーム実行基盤を以下のように疎結合に分離し、後から独立して統合できる構造とする。

```text
┌─────────────────────────────────────────────────────────────┐
│  Table Shell (Gemini 設計)                                   │
│  - ステージ DOM 枠 / HUD / 席表示 / モーダル / 設定バー        │
│  - 画面サイズ・テーマ・reduced-motion・品質設定の伝達          │
│  - 描画切替 UI・フォールバック通知表示                         │
└──────────────┬────────────────────────────────▲─────────────┘
               │ mount / resize / setOptions    │ onStatusChange / getMetrics
               ▼                                │
┌─────────────────────────────────────────────────────────────┐
│  Renderer Adapter (本仕様: Three.js 主 / CSS 2.5D 代替)       │
│  - 盤面・駒・合法手・アニメーションの描画のみを所有            │
│  - ルール判定・手番権威・通信・Undo履歴を一切持たない          │
│  - 入力（マウス/タッチ）を action 候補へ変換し通知するのみ     │
└──────────────▲────────────────────────────────┬─────────────┘
               │ render(frame)                  │ onAction(action)
               │ ({ view, events, actions,      │
               │    result, meta })             ▼
┌─────────────────────────────────────────────────────────────┐
│  共通ゲーム実行基盤 (Codex 設計: SessionV1 / GameAdapterV1)    │
│  - state / rules / AI / PeerJS 通信 / HubUndo                │
│  - playerView(seatId) / publicView() の生成と権威検証         │
└─────────────────────────────────────────────────────────────┘
```

### 厳守する設計原則
1. **単方向データフロー**: 描画層は `render(frame)` で渡された `view` / `events` / `actions` / `result` だけを描画する。
2. **無権威入力**: 描画層はクリック／タッチから `actions` に含まれる候補を解決し `onAction(action)` を発火するだけ（最終的な合法性・手番検証は実行基盤が担う）。
3. **DOM 侵食の禁止**: 描画層は `mount(container)` で渡されたステージコンテナ内部のみを操作する。Table Shell が管理する `#topbar`, `#hud`, `#overlay` や `common.js`（`HubKit` / `HubUndo`）には直接触れない。
4. **透過的な代替切替**: Three.js で WebGL 非対応・CDN 読込失敗・`webglcontextlost` が起きた場合、アダプターマネージャ（または Shell）が同一インターフェースの CSS 2.5D 実装へ差し替え、直前の `frame` を再適用するだけでゲーム状態を維持する。

---

## 2. インターフェース定義（JSDoc / TypeScript 形式）

`game-hub` はビルドレス方針のため、実装時は ES Modules + JSDoc で表現する。

```ts
export type EngineKind = 'three' | 'css25d';
export type RenderMode = 'ondemand' | 'continuous';
export type CameraPreset = 'standard' | 'low' | 'high';
export type LegalDisplayMode = 'candidates' | 'all' | 'none';
export type ParticipantRole = 'player' | 'spectator';

/**
 * 共通ゲーム実行基盤 (SessionV1 / games/core/session.js) から描画層へ渡される1更新フレーム。
 * - playerView() または publicView() の出力をそのまま受け取れる構造。
 */
export interface RenderFrame<TView = unknown, TEvent = unknown, TAction = unknown> {
  view: TView;                 // 公開または自席用の可視状態（盤面・手番・最終手など）
  events: TEvent[];            // 直前の遷移で起きた出来事（空配列ならアニメーションなしの即時同期）
  actions: TAction[];          // 現在この端末が実行可能な合法手一覧（観戦者・相手番は空配列）
  result: unknown | null;      // 勝敗・勝利ライン等（対局中は null）
  meta?: {
    sessionId?: string;
    revision?: number;
    role?: ParticipantRole;    // 'spectator' の場合は入力を強制無効化
    seatId?: string | number;
  };
}

/**
 * Table Shell から描画層へ渡される初期化・環境コンテキスト。
 */
export interface RendererMountContext<TAction = unknown> {
  /** ゲーム固有または共通の描画オプション */
  options?: {
    cameraPreset?: CameraPreset;
    legalDisplayMode?: LegalDisplayMode;
    touchAimMode?: boolean;
    renderMode?: RenderMode;              // 既定: 'ondemand'
    instancedPieces?: boolean;            // 既定: true
    preserveDrawingBuffer?: boolean;      // 既定: 現行HubParty互換時は true / publicView移行後は false
    reducedMotion?: boolean;
    themeTokens?: Record<string, string>; // Table Shell からのテーマトークン（盤色・ライト色等）
  };
  /** ユーザー操作を実行基盤へ橋渡しするコールバック */
  onAction?: (action: TAction) => void;
  /** ホバー／タッチ照準中の座標・対象を Table Shell の補助HUDへ通知 */
  onHover?: (target: { label?: string; action?: TAction } | null) => void;
  /** エンジン状態変化・WebGL喪失・自動フォールバックを Table Shell へ通知 */
  onStatusChange?: (status: {
    engine: EngineKind;
    state: 'ready' | 'fallback' | 'context-lost' | 'error';
    reason?: string;
  }) => void;
}

/**
 * 計測・アダプティブ品質制御用メトリクス。
 */
export interface RendererMetrics {
  engine: string;
  engineKind: EngineKind;
  renderMode: RenderMode;
  fps: number;
  rendersPerSec: number;
  totalRenders: number;
  avgFrameMs: number;
  p95FrameMs: number;
  drawCalls: number | string;
  triangles: number | string;
  domNodes: number;
  dpr: number;
  viewport: string;
  instancedPieces?: boolean;
  preserveDrawingBuffer?: boolean;
}

/**
 * すべての盤面ゲームレンダラー（Three.js / CSS 2.5D）が実装する共通契約。
 */
export interface BoardRendererAdapter<TView = unknown, TEvent = unknown, TAction = unknown> {
  readonly kind: EngineKind;

  /** Table Shell が提供するステージコンテナへマウント */
  mount(container: HTMLElement, context?: RendererMountContext<TAction>): Promise<void>;

  /** 実行基盤からの状態・イベント・合法手を受信して画面へ反映 */
  render(frame: RenderFrame<TView, TEvent, TAction>): void;

  /**
   * 観戦専用ショートカット（docs/shared-runtime-v1.md §6 対応）。
   * 内部的には actions: [], meta: { role: 'spectator' } として render() を呼ぶ。
   */
  renderSpectator?(publicView: TView, events?: TEvent[]): void;

  /** コンテナのリサイズ通知（ResizeObserver に加え Shell からの明示呼出も許容） */
  resize(rect?: { width: number; height: number }): void;

  /** カメラ角度・合法手表示・タッチ方式・省電力モード等の動的変更 */
  setOptions(partial: NonNullable<RendererMountContext<TAction>['options']>): void;

  /** Table Shell のタブ切替・オーバーレイ表示時などの可視制御 */
  setVisible?(visible: boolean): void;

  /** 現行 HubParty 互換用の静止画スナップショット（新観戦方式へ移行後は不要） */
  captureSnapshot?(mimeType?: string, quality?: number): string | null;

  /** 性能テレメトリ取得 */
  getMetrics(): RendererMetrics;

  /** WebGL コンテキスト・GPU バッファ・リスナーの完全解放 */
  dispose(): void;
}
```

---

## 3. 自動フォールバック付きファクトリ（Table Shell 統合窓口）

Table Shell は個別のエンジン実装を直接扱わず、以下のような統一ファクトリ経由でマウントする。

```js
// 統合イメージ（Table Shell + 共通ゲーム実行基盤）
const renderer = await createResilientRenderer({
  preferred: 'three',          // 主方式: Three.js
  fallback: 'css25d',          // 代替方式: CSS 2.5D
  createThree: () => new ThreeGomokuRenderer(),
  createCss25d: () => new Css25DGomokuRenderer(),
  container: tableShell.getStageElement(),
  context: {
    options: {
      cameraPreset: 'standard',
      renderMode: 'ondemand',
      instancedPieces: true,
      preserveDrawingBuffer: runtime.usesLegacyMirror() // 新観戦方式なら false
    },
    onAction: (action) => session.act(action),
    onHover: (info) => tableShell.setCoordBadge(info?.label ?? '—'),
    onStatusChange: (ev) => tableShell.showEngineStatus(ev)
  }
});

// 実行基盤の onUpdate をそのまま流し込む
session.onUpdate((frame) => renderer.render(frame));
```

---

## 4. ゲーム横断の拡張設計（他ボードゲームへの展開）

本インターフェースはゲーム固有のデータ型をジェネリクス（`TView`, `TEvent`, `TAction`）として抽象化しているため、`game-hub` 内の主要ボードゲームへそのまま適用できる。

| ゲーム | `TView` の主要項目 | `TEvent`（演出トリガ） | `TAction`（入力出力） |
|---|---|---|---|
| **五目並べ** | `15×15 board`, `turn`, `lastMove` | `place`, `win` | `{ r, c }` |
| **囲碁** | `9×9 board`, `captures`, `lastMove` | `place`, `capture`, `pass` | `{ r, c } \| { type: 'pass' }` |
| **オセロ** | `8×8 board`, `turn`, `scores` | `place`, `flip(cells)` | `{ r, c }` |
| **将棋 / チェス** | `board`, `hands(持ち駒)`, `selected`, `check` | `move`, `capture`, `promote`, `drop` | `{ from, to, promote? } \| { drop, to }` |
| **軍議** | `9×9 stacks(最大3段)`, `hands` | `place`, `stack`, `move`, `capture` | `{ from, to, tier? }` |
| **ルドー** | `tokens`, `dice`, `turn` | `rollDice`, `step`, `kick` | `{ type: 'roll' } \| { tokenId }` |

---

## 5. 現行 `HubParty` から新観戦方式（`publicView`）への移行パス

| フェーズ | 観戦データ経路 | `preserveDrawingBuffer` | 描画側の対応 |
|---|---|---|---|
| **現行互換期（Phase A）** | `common.js` が 500ms ごとに DOM + `canvas.toDataURL()` を配信 | **`true`（必須）** | 公開情報ゲーム（五目並べ・オセロ等）のみ許可。`captureSnapshot()` / `preserveDrawingBuffer: true` で黒画面を防止。 |
| **新観戦移行後（Phase B）** | `docs/shared-runtime-v1.md` に準拠し、ホストが `publicView()` のみ送信 | **`false`（推奨）** | 観戦者端末が自身の `BoardRendererAdapter` に対して `renderSpectator(publicView, events)` を実行。通信量削減・高画質化・非公開情報保護・GPU負荷軽減を同時達成。 |
