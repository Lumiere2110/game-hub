# game-hub 共通描画基盤（`games/render/`）利用ガイド・検証結果

- **ブランチ**: `feat/shared-render-engine`（基準: `origin/main`）
- **担当範囲**: 描画領域内部（Three.js 主方式 / CSS 2.5D 代替方式）、共通 3D オブジェクト、共通アニメーション、品質・省電力・フォールバック・リソース解放管理
- **非変更保証**: 既存ゲーム（`games/*.html`, `games/othello/*`）、`games/common.js`、`games/core/*`、`index.html` は一切変更していません。

---

## 1. モジュール構成

### 共通描画基盤（`games/render/`）
| ファイル | 役割 |
|---|---|
| `games/render/index.js` | 公開エントリポイント（Table Shell・共通実行基盤から参照） |
| `games/render/types.js` | JSDoc `@typedef` 契約（PR #1 `TableEntityDescriptor`・`docs/shared-runtime-v1.md` 準拠） |
| `games/render/renderer-manager.js` | `createRendererManager`（Three.js ⇔ CSS 2.5D 切替・状態維持・CDN 遮断／WebGL 喪失自動フォールバック・公開ビュー観戦） |
| `games/render/three-stage.js` | `ThreeStage` + `ResourceTracker`（固定カメラ・照明・影・品質・オンデマンド描画・GPU/WebGL コンテキスト完全解放） |
| `games/render/camera.js` | 固定カメラ自動フレーミング計算（PC 横長〜スマホ縦長で見切れゼロ） |
| `games/render/quality.js` | 品質プリセット（`high` / `medium` / `low` 低負荷モード） |
| `games/render/three-loader.js` | 複数 CDN フォールバック・タイムアウト付き Three.js ローダー・WebGL 事前検知 |
| `games/render/animator.js` | `AnimationQueue`・速度倍率（`0.5x / 1x / 2x / 0x即時`）・`reducedMotion`・全 7 種軌道関数 |

### 共通 3D オブジェクト & CSS 2.5D 部品（`games/render/objects/`）
| ファイル | 部品 |
|---|---|
| `wood-board.js` | 木製ボード（榧 15路／9路、オセロ濃緑フェルト＋木枠、カジノ卓フェルト） |
| `stones.js` | 白黒の石（両凸碁石＋接地影、オセロ角丸両面ディスク） |
| `pieces.js` | 汎用駒（`pawn` / `wedge` 五角傾斜タイル / `stackable` 多段積み駒） |
| `cards.js` | 3D トランプ（表ランク＆スート・オリジナル裏面・非公開カードマスク対応） |
| `dice.js` | 3D サイコロ（1〜6 出目面テクスチャ・`DICE_FACE_ROTATIONS` 厳密収束） |
| `chips.js` | 3D カジノチップ（額面 `10 / 25 / 100 / 500` 別カラー＆ストライプリム） |
| `css25d-kit.js` | 上記すべてに対応する外部依存ゼロの CSS 2.5D 代替部品キット |

### ゲーム適用アダプタ＆検証ワークベンチ
| ファイル | 内容 |
|---|---|
| `games/render/adapters/gomoku-adapter.js` | 五目並べ（15×15・静止石 `InstancedMesh`・タッチスライド照準・CSS 2.5D 代替） |
| `games/render/adapters/othello-adapter.js` | オセロ（既存 `games/othello/view-3d.js` と同一 `show({ view, events, actions })` / `setVisible` 契約の互換アダプタ） |
| `games/render/adapters/blackjack-adapter.js` | ブラックジャック（サンプル検証・`projectBlackjackPublicView()` による非公開ホールカード完全マスキング） |
| `games/render/adapters/sandbox-showcase.js` | 全 6 種の共通 3D オブジェクト＋全 7 種の共通アニメーション検証アダプタ |
| `experiments/shared-render-workbench/index.html` | ブラウザ検証ワークベンチ（4 タブ＋品質／速度／フォールバック／10 回解放テスト） |
| `tests/render-engine.test.js` | Node.js 単体・契約テスト（`node --test tests/*.test.js`） |

---

## 2. 使用方法（Table Shell / 共通ゲーム実行基盤からの統合例）

### 2.1 五目並べ・ブラックジャック等（新規アダプタ方式）
```js
import { createGomokuRenderer } from './games/render/index.js';

const renderer = await createGomokuRenderer({
  container: tableShell.getStageContainer(),
  preferred: 'three',
  context: {
    options: {
      quality: 'medium',        // 'high' | 'medium' | 'low'（低負荷）
      cameraPreset: 'standard', // 'standard' | 'low' | 'high'
      renderMode: 'ondemand',   // 静止時 0 renders/sec
      animationSpeed: 1,        // 0.5 / 1 / 2 / 0(即時)
      touchAimMode: true,
      preserveDrawingBuffer: false // 公開情報ベース観戦が基本のため false
    },
    onAction: (action) => session.act(action),
    onHover: (info) => tableShell.setHoverHint(info?.label ?? '—'),
    onStatusChange: (ev) => tableShell.onRendererStatus(ev)
  }
});

// 共通実行基盤からの更新をそのまま流し込む
session.onUpdate((frame) => renderer.render(frame));

// 公開情報ベースの観戦描画（非公開情報や actions を自動的に遮断）
renderer.renderSpectator(game.publicView(), events);

// 動的設定変更・エンジン切替（直前の盤面状態を自動維持）
await renderer.setQuality('low');
renderer.setAnimationSpeed(2);
await renderer.switchEngine('css25d');

// 終了時の完全解放（GPU資産・WebGLコンテキスト・リスナー）
renderer.dispose();
```

### 2.2 既存オセロ（Claude Code 実装 `games/core/session.js` + `games/othello/rules.js` との非破壊接続）
```js
import { createOthelloCompatView } from './games/render/index.js';
import { rules } from './games/othello/rules.js';
import { createSession } from './games/core/session.js';

const view = await createOthelloCompatView({
  container: stageEl,
  preferred: 'three',
  onAction: (action) => session.act(action),
  onLost: (reason) => console.warn('CSS 2.5D へ自動フォールバック:', reason)
});
view.setVisible(true);

const session = createSession({
  rules,
  players: { 1: 'me', 2: 'cpu' },
  onUpdate: (update) => view.show(update)
});
session.start();
```

---

## 3. テスト・検証結果

### 3.1 Node.js 自動テスト（`node --test tests/*.test.js`）
- **27 / 27 全件合格（既存 18 件＋新規 9 件、失敗 0）**
- 検証内容：固定カメラ自動フレーミング（PC / タブレット / スマホ）、CSS 2.5D レスポンシブ算出、低負荷モード設定、CDN 遮断＆タイムアウト検知、アニメーション速度倍率（`2x` / `0x`）・サイコロ 1〜6 出目収束、`ResourceTracker` 100% 解放、`RendererManager` 切替状態維持＆自動フォールバック＆公開観戦、ブラックジャック裏札マスキング、既存オセロ `rules.js` + `core/session.js` 連携。

### 3.2 ブラウザ実機ワークベンチ検証（`experiments/shared-render-workbench/index.html`）
- **コンソールエラー**: 全シナリオ通して **0 件**
- **共通 3D オブジェクト 6 種＆共通アニメーション 7 種**: Three.js / CSS 2.5D 双方で正常描画・動作・速度変更（`0.5x / 1x / 2x / 0x`）・低負荷モード切替を確認。
- **オンデマンド描画（静止 2 秒計測）**: `0 回 / 2,002ms`（`0.0 renders/sec`）。
- **繰り返し起動・終了（10 回連続 `mount → render → dispose`）**: 所要 `113ms`、稼働時最大追跡 GPU 資産 `29`、**解放後残留リーク `0 回`**（GPU 資産・DOM・WebGL コンテキスト完全解放を確認）。
- **CDN 遮断／WebGL 喪失フォールバック**: 五目並べ 6 手進行中に双方を実行し、いずれも手数・盤面を保持したまま `CSS 2.5D` へ自動切替・復帰を確認。
- **オセロ既存 `rules.js` + `core/session.js` 連携**: 実対局進行（`黒 2 - 白 2 → 黒 4 - 白 1 → 黒 3 - 白 3`）と Three.js ⇔ CSS 2.5D 切替時の状態維持を確認。
- **ブラックジャック サンプル検証＆公開ビュー観戦**: カード配布・ヒット・裏札反転・チップ移動・配当演出、および公開観戦時のディーラー裏札完全マスク（`非公開(マスク済)`）を確認。
- **PC (`1280×960`) / スマホ (`390×844`) 表示**: 横スクロール・盤面見切れなし（`#wrap` 幅 `374.39px <= 390px`）。

---

## 4. 未解決事項・今後の連携ポイント

1. **実機スマートフォン（iOS Safari / Android Chrome）でのタッチ手触り調整**: 15×15 盤面のスライド照準オフセット量（現在 `28px`）およびブラウザの端スワイプ／引っ張り更新との競合確認。
2. **Table Shell（Gemini）との最終インターフェース接続**: `TableShellAPI`（PR #1）が実装され次第、`mount / switchRenderer / setOptions / enqueueAnimations` のメソッド名・イベントペイロードを最終接続する。
3. **共通ランタイム（Codex）の新観戦経路との結合**: 公開情報ベースの観戦（`publicView()`）が実装され次第、現行 `common.js`（`HubParty` DOM ミラーリング）から `renderSpectator(publicView)` へ段階移行する。
4. **ブラックジャック実ルール接続（Claude Code）**: 本 PR ではサンプルデータでカード・チップ・裏札マスクを検証済み。ブラックジャックのルール分離完了後に `blackjack-adapter.js` へ実セッションを接続する。
5. **CDN 完全遮断環境向けセルフホスト採否**: 現在は `unpkg` → `jsdelivr` → `CSS 2.5D` 自動フォールバック構成。オフライン・企業プロキシ下でも Three.js を維持したい場合は Three.js モジュールの `vendor/` 配置を検討する。
6. **実モバイル低スペック端末でのシャドウ・発熱プロファイリング**: 品質 `low` モードへの自動ダウングレード閾値（例：連続フレーム時間超過時）の設計。
