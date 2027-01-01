# 固定カメラによる 3D / 2.5D 描画システム 技術検証レポート（五目並べ PoC）

- **対象リポジトリ**: `https://github.com/Lumiere2110/game-hub`
- **検証ブランチ**: `poc/3d-25d-gomoku`
- **試験実装パス**: `experiments/gomoku-3d-poc/`（既存ゲーム・`main` ブランチは未変更）
- **採用方針**: **Three.js（WebGL 3D）を主方式、CSS 2.5D を代替フォールバック方式**
- **共通インターフェース仕様案**: [`RENDERER_ADAPTER_SPEC.md`](./RENDERER_ADAPTER_SPEC.md)

---

## 1. 既存リポジトリ構成および並行設計との整合ポイント

既存 `game-hub`（`index.html`, `games/*.html`, `games/common.js`）および並行検討中の共通基盤設計（`origin/design/shared-runtime-contract-v1:docs/shared-runtime-v1.md`、`games/core/session.js`）を確認した。

1. **ビルドレス・単一静的サイト構成**: `package.json` のテスト用途を除きフロントエンドビルドは未導入。Three.js も ES Modules CDN（`three@0.170.0`、複数 CDN フォールバック）で無ビルド運用が可能。
2. **既存 `games/common.js` との結合点**:
   - `HubKit`（ルール説明ボタン・オーバーレイ勝敗演出）と `HubUndo`（状態 JSON スナップショット復元）は、ゲーム状態をレンダラーから分離すれば描画方式を問わず完全互換。
   - **現行 `HubParty` 観戦ミラーリング**: `common.js`（L540-548）が `500ms` 周期の非同期タイマーで `canvas.toDataURL('image/jpeg', 0.6)` を呼ぶため、WebGL では `preserveDrawingBuffer: true` が必須（後述の §4.4 で実測実証）。
3. **並行設計（Table Shell / 共通ゲーム実行基盤）との統合性**:
   - Codex 設計の `docs/shared-runtime-v1.md`（`GameAdapterV1` / `publicView()` による安全な観戦）および `games/core/session.js` の `{ view, events, actions, result }` 単方向データフローへそのまま接続できる **`BoardRendererAdapter` 契約** を策定・PoC 実装した。
   - Gemini 設計の Table Shell からは、ステージコンテナ管理・設定伝達（`setOptions`）・フォールバック通知受信（`onStatusChange`）・テレメトリ取得（`getMetrics`）のみで疎結合に統合できる。

---

## 2. 試験実装の構成（独立 PoC）

| ファイル | 役割 |
|---|---|
| `experiments/gomoku-3d-poc/gomoku-core.js` | 既存 `games/gomoku.html` と同等の盤面ロジック・AI・合法手算出（描画非依存のモデル層） |
| `experiments/gomoku-3d-poc/renderer-adapter.js` | `createResilientRenderer`（Three.js 主方式／WebGL 非対応・Context Lost 時の CSS 2.5D 自動フォールバック統合窓口） |
| `experiments/gomoku-3d-poc/renderer-three.js` | Three.js（WebGL 3D）レンダラー（静止石 `InstancedMesh` 化・オンデマンド描画・`preserveDrawingBuffer` 切替・`BoardRendererAdapter` 準拠） |
| `experiments/gomoku-3d-poc/renderer-css25d.js` | CSS 2.5D 代替レンダラー（外部依存ゼロ・`BoardRendererAdapter` 準拠） |
| `experiments/gomoku-3d-poc/index.html` | Phase 1/2 全項目の実機比較・ベンチマーク・フォールバック試験アプリ（`common.js` 統合済み） |
| `experiments/gomoku-3d-poc/RENDERER_ADAPTER_SPEC.md` | Table Shell / 共通ゲーム実行基盤と統合可能な共通 Renderer Adapter インターフェース仕様案 |

---

## 3. Phase 1 比較評価：Three.js（3D）vs CSS 2.5D

### 3.1 40手連続配置ベンチマーク（Phase 1 実測）

| 計測項目 | Three.js（WebGL 3D） | CSS 2.5D（DOM） |
|---|---|---|
| 40手連続配置 所要時間 | `2,566 ms` | `2,596 ms` |
| 平均フレーム時間 | **`4.99 ms`** | `5.49 ms` |
| P95 / 最大フレーム時間 | **`5.10 ms` / `5.70 ms`** | `10.00 ms` / `10.10 ms` |
| ステージ内 DOM ノード数 | **`1`**（`<canvas>` のみ） | `1,048` |
| デスクトップ (`1280×900`) / モバイル (`390×844`) | 横溢れ・見切れなし、エラー 0 | 横溢れ・見切れなし、エラー 0 |

### 3.2 特性比較まとめ

| 評価軸 | Three.js（主方式） | CSS 2.5D（代替方式） |
|---|---|---|
| 立体表現・質感 | ◎ 真の3D盤面・両凸碁石・実時間ソフトシャドウ・波紋演出 | ○ 傾斜盤＋前面厚み＋SVG罫線＋多層シャドウで擬似立体を実現 |
| 拡張性（他ゲーム展開） | ◎ チェス・将棋・**軍議（3段積み）**・オセロ反転・ルドー3Dダイスまで共通基盤化可能 | △ 平面系ボード（五目並べ・囲碁・オセロ）向き。多段積みや3Dモデルには不向き |
| 既存互換性 | ○ ESM（HTTP配信必須）・CDN依存・現行観戦時は `preserveDrawingBuffer: true` が必須 | ◎ 外部依存ゼロ・DOMミラーリング完全互換・WebGL不可環境の確実な受け皿 |

---

## 4. Phase 2 最適化・フォールバック・観戦互換性 検証結果（実測）

すべて同一デスクトップブラウザ環境（`1280×960`、コンソールエラー 0 件）で A/B 比較計測を実施した。

### 4.1 静止した駒の `InstancedMesh` 化による描画性能改善

- **実装方式**: 落下アニメーション中の石（通常 1〜数個）のみ一時 `Mesh` で描画し、着地完了と同時に **黒石用 / 白石用 / 接地影用の 3 つの `InstancedMesh`** へ自動統合。合法手マーカー（最大 225 点）も 1 つの `InstancedMesh` に集約。
- **高負荷テスト結果（総石数 180 石：事前静止 140 石 + 連続アニメ 40 石）**:

| 方式 | 静止後 DrawCalls | 三角形数 | 平均 / P95 / 最大フレーム時間 | DOM ノード数 |
|---|---:|---:|---:|---:|
| 個別 Mesh（比較対象） | `375` | `173,858` | `5.00 / 5.10 / 5.20 ms` | `1` |
| **`InstancedMesh`（最適化後）** | **`18`（95.2% 削減）** | `173,858` | `5.00 / 5.10 / 5.40 ms` | `1` |

- **評価**: 180 石時点の DrawCalls を **`375 → 18`（約 20.8 分の 1）** へ削減。デスクトップ GPU ではリフレッシュ上限に張り付くためフレーム時間差は小さいが、CPU 側の DrawCall 発行コストが支配的になる **スマートフォン・低スペック端末でのフレーム落ち防止に極めて有効**。

### 4.2 オンデマンド描画による静止時の負荷軽減

- **実装方式**: 操作・盤面更新・リサイズ・アニメーション中のみ `requestAnimationFrame` を稼働し、アニメーションキューが空になった時点で `rAF` を完全停止するスケジューラを実装。
- **静止 2 秒間の実描画回数計測結果**:

| 描画モード | 静止 2 秒間の実描画回数 | 秒間描画回数 | 効果 |
|---|---:|---:|---|
| 連続 `rAF` ループ（比較対象） | `400 回` / `2,000 ms` | `200.0 renders/sec` | 静止中も毎フレーム GPU 描画継続 |
| **オンデマンド描画（採用）** | **`0 回`** / `2,002 ms` | **`0.0 renders/sec`** | **静止時 GPU 描画負荷を 100% 削減** |

- **評価**: ボードゲームは思考時間（静止状態）がプレイ時間の大半を占めるため、オンデマンド描画はモバイル端末のバッテリー消費・発熱対策として必須級の効果がある。

### 4.3 WebGL 利用不可／Context Lost 時の CSS 2.5D 自動切り替え

`createResilientRenderer` を通じて以下 3 パターンを検証し、いずれも **エラー 0 件・盤面状態完全保持** で自動切替を確認した。

| 検証ケース | 発火契機 | 切替結果 | 状態保持 |
|---|---|---|---|
| **起動時 WebGL 不可** | `?simulateWebGLUnavailable=1` で初期起動 | 起動直後から `CSS 2.5D (代替DOM)` へ自動切替＋バナー＆トースト通知 | 正常（操作可能） |
| **対局中 WebGL 不可** | 180 石配置状態で `simulateWebGLUnavailableFallback()` 実行 | `Three.js` → `CSS 2.5D` へ即時切替 | **180 石（黒90・白90）完全保持** |
| **対局中 Context Lost** | 180 石配置状態で `WEBGL_lose_context` により `webglcontextlost` 発生 | 喪失検知 → `CSS 2.5D` へ自動退避 | **180 石（黒90・白90）完全保持** |

### 4.4 `preserveDrawingBuffer` の有無による性能差と観戦機能への影響

現行 `games/common.js`（`HubParty`）の観戦ミラーリングを再現し、描画完了後に非同期タイマー（`setTimeout 120ms`）から `canvas.toDataURL('image/jpeg', 0.6)` を実行して非黒画素率を解析した。

| 設定 | 180石ベンチ 平均 / P95 / 最大 | 非同期 `toDataURL` JPEG容量 | 非黒画素率 | 現行 `HubParty` 観戦への影響 |
|---|---:|---:|---:|---|
| **`preserveDrawingBuffer: true`** | `5.00 / 5.10 / 5.40 ms` | `63 KB` | **`50.1%`** | ✅ 盤面と石が正常にキャプチャ可能 |
| **`preserveDrawingBuffer: false`** | `4.99 / 5.10 / 5.20 ms` | `5 KB` | **`0.0%`** | ❌ クリア済みバッファを読み **真っ黒画像** になる |

- **性能差と設計判断**:
  - デスクトップ環境でのフレーム時間差は `0.01 ms` 程度の誤差範囲だが、モバイルのタイルベース GPU ではスワップ時の帯域コピーコストが発生し得る。
  - **移行期（現行 `HubParty` 互換が必要な間）**: `preserveDrawingBuffer: true` を既定とする。
  - **新観戦方式移行後（Codex `docs/shared-runtime-v1.md` §6 の `publicView()` 配信）**: 観戦者端末で `adapter.renderSpectator(publicView, events)` を描画する方式に切り替えることで、`canvas.toDataURL()` 自体が不要になり **`preserveDrawingBuffer: false` へ移行可能**（PoC 内の「観戦ビュー」ボタンで `renderSpectator` の読み取り専用表示も確認済み）。

---

## 5. 共通 Renderer Adapter インターフェース案（要約）

詳細は [`RENDERER_ADAPTER_SPEC.md`](./RENDERER_ADAPTER_SPEC.md) に定義した。

- **Table Shell（Gemini 設計）との接続面**:
  - `mount(container, context)` / `resize(rect)` / `setOptions(partial)` / `setVisible(bool)` / `dispose()`
  - 描画層はステージ枠の内部のみを所有し、HUD・オーバーレイ・設定 UI には関与しない。
  - フォールバックや Context Lost は `onStatusChange` で Shell へ通知。
- **共通ゲーム実行基盤（Codex 設計）との接続面**:
  - `render({ view, events, actions, result, meta })` で `games/core/session.js` および `GameAdapterV1` の更新をそのまま受け取る。
  - `renderSpectator(publicView, events)` により観戦者の読み取り専用描画をネイティブサポート。
  - ユーザー入力は `onAction(action)` のみで返し、盤面ロジック・手番権威・Undo 履歴を持たない。

---

## 6. 未検証項目・未解決事項の整理

本 PoC（デスクトップ仮想ブラウザ中心）では以下が未検証・要継続検討として残っている。本番適用前（または次フェーズ）に確認が必要。

| 分類 | 未検証・未解決事項 | リスク | 推奨検証方法 |
|---|---|---|---|
| **実機タッチ操作** | iOS Safari / Android Chrome 実機での 15×15 交点タップ精度、スライド照準の上方向オフセット量（現在 `28px`）の操作感、`touch-action: none` とブラウザ戻るスワイプ／引っ張り更新の競合 | **高** | 実機スマホ（360〜430px幅）でのユーザビリティテスト＋オフセット量チューニング |
| **実環境 `HubParty` 観戦** | 実際の `index.html` パーティ画面（iframe + PeerJS 通信）経由での 500ms ミラーリング帯域負荷・画質、および将来の `publicView()` 観戦経路での統合動作 | **中** | 2端末（PC＋スマホ）での実 PeerJS パーティ観戦テスト、新ランタイム統合時の E2E テスト |
| **実モバイル GPU 負荷・省電力** | 低〜中スペック Android / iOS 端末での `InstancedMesh` 実測 FPS、1024px シャドウマップ負荷、`preserveDrawingBuffer: true` によるメモリ帯域影響、発熱 | **中** | 実機での Chrome DevTools / Safari Web Inspector プロファイリング（必要に応じて品質ティア導入） |
| **実環境 Context Lost / 復帰** | モバイルブラウザのバックグラウンド遷移→復帰時に発生する実 GPU コンテキスト喪失と `webglcontextrestored` 復帰挙動（現在は `css25d` へ片道退避） | **中** | 実機でのアプリ切替・メモリ圧迫テスト、復帰時に Three.js へ戻すか CSS 2.5D のまま維持するかの方針決定 |
| **CDN 障害・オフライン環境** | `unpkg.com` と `jsdelivr.net` の両方が遮断された環境でのフォールバック所要時間（タイムアウト待ち時間）と、Three.js のリポジトリ内セルフホスト要否 | **低〜中** | ネットワーク遮断時のフォールバック時間計測、およびセルフホスト（`vendor/`）採否の合意 |
| **他ゲーム種別への拡張検証** | 軍議（3段積み駒の視認性・選択 UI）、チェス／将棋（立体駒の傾き・持ち駒領域の配置）、オセロ（反転アニメ）、ルドー（3Dダイス）で `BoardRendererAdapter` に不足するイベント・UI 契約がないか | **中** | Table Shell・共通実行基盤との合同レビュー後に、代表 2 ゲーム（平面系＋立体/積み重ね系）で契約検証 |
| **五目並べ UI 細部** | 高密度盤面（15×15）での着地効果音（Web Audio）有無、色覚多様性に配慮した合法手・最終手マーカーのコントラスト調整 | **低** | Table Shell のデザインガイドライン確定後に合わせて調整 |
