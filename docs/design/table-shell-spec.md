# game-hub Table Shell 共通仕様書

- 対象: Lumiere2110/game-hub
- 状態: Gemini の設計を統合レビュー用に整理した仕様案（実装済みの API ではない）
- 試験対象: 五目並べ、ブラックジャック。既に main にあるオセロの分離・3D 実装を先行パイロットとして再利用する。
- 関連: `design/shared-runtime-contract-v1` の `docs/shared-runtime-v1.md`。共通ランタイム契約との一致を統合担当が確認する。

## 1. アーキテクチャ

- 静的 HTML/CSS/JavaScript を維持し、新規境界に JSDoc を必須とする。必要に応じて補助 .d.ts / checkJs を段階導入する。全面 TypeScript 移行は行わない。
- 標準描画 Three.js、代替描画 CSS 2.5D。同じ契約から切り替える。固定カメラを採用する。
- ルール/AI（GameAdapter）、権威/同期（Game Session）、入力・HUD・演出（Table Shell）、描画（Renderer Adapter）を分離する。
- CPU、ローカル、オンライン対戦を初期設計に含める。既存ルール、PeerJS、パーティとの互換性を維持し、安全な観戦方式へ段階移行する。
- 新規ルールを初期必須条件にしない。既存オセロの core/session.js と core/net.js、および描画分離を調査してから共通化し、競合する基盤を重複作成しない。

## 2. 契約案

選択・プレビューはローカル、確定操作だけが通信対象。以下の汎用型は実装設計で具体化する。

```js
/**
 * @typedef {Object} ActionIntent
 * @property {string} matchId
 * @property {string} actionId
 * @property {string} actorSeatId
 * @property {number} expectedStateVersion
 * @property {"COMMIT" | "RESIGN" | "PASS" | "CUSTOM"} kind
 * @property {Object<string, *>} payload
 */

/**
 * @typedef {Object} TableEntityDescriptor
 * @property {string} id
 * @property {"board_cell" | "piece" | "card" | "die" | "chip"} kind
 * @property {?string} ownerSeatId
 * @property {"public" | "owner_only" | "hidden"} visibility
 * @property {{x:number,y:number,z:number,rotY?:number,faceUp?:boolean}} transform
 * @property {boolean} interactable
 */

/**
 * @typedef {Object} TableShellAPI
 * @property {function(HTMLElement, Object): Promise<void>} mount
 * @property {function(): void} unmount
 * @property {function("three" | "css25d"): Promise<void>} switchRenderer
 * @property {function(Object): void} applyPublicSnapshot
 * @property {function(?Object): void} applyPrivateView
 * @property {function(Object): Promise<void>} enqueueAnimationBatch
 * @property {function(string, boolean): void} setInputLock
 * @property {function(Object): void} reportNetworkStatus
 * @property {function(function(ActionIntent): void): function(): void} onCommitIntent
 */

/**
 * @typedef {Object} GameAdapterContract
 * @property {Object} manifest
 * @property {function(Object): *} createInitialState
 * @property {function(*, string): Array<Object>} getLegalActions
 * @property {function(*, ActionIntent): {ok:boolean,reason?:string,nextState?:*,events?:Array<Object>}} applyAction
 * @property {function(*): Object} projectPublicSnapshot
 * @property {function(*, string): Object} projectPrivateView
 * @property {function(Array<Object>, number, number): Object} buildAnimationBatch
 * @property {function(Object, string, string): ?ActionIntent} [computeCpuAction]
 */
```

HUD は top_phase / bottom_dock / side_drawer / seat_badge にゲーム固有の内容を登録する。五目並べは石・座標・手番、ブラックジャックは手札・チップ・既存対応済みのアクションを表示する。パスやスプリット等を未実装の場合は新規必須にしない。

## 3. 通信・状態遷移

1. matchId と送信元接続に割り当てられた座席を検証する。
2. 同一マッチ・座席・actionId の処理済み結果を確認し、再送には同じ結果を返す。異なる内容による ID 再利用は拒否する。
3. expectedStateVersion、手番、フェーズ、合法手を検証する。
4. 正当な操作だけを一度適用して version を進め、宛先別に投影する。
5. 再接続時は座席と再開資格情報を確認し、最新の宛先専用ビューを再送する。具体的な封筒、epoch、revision の対応は共通ランタイム設計と統合する。

状態: IDLE、LOCAL_PREVIEWING、PENDING_SUBMIT、REJECTED、ANIMATING_LOCKED、TIMEOUT_RETRY、DISCONNECTED、RECONNECTING、RESYNCING。

- 選択/プレビュー → キャンセルで IDLE、確定で PENDING_SUBMIT。
- 受理 → ANIMATING_LOCKED → version が一致し再生完了後 IDLE/次手番。
- 拒否 → 理由表示・必要時再同期 → IDLE。
- タイムアウト → 同じ actionId で再送判定 → 上限で DISCONNECTED。
- 再接続 → RESYNCING → 最新ビュー適用 → IDLE。古い予約・アニメを破棄する。
- アニメ中の予約は無条件に確定させず、matchId、手番、ロック理由、version、合法性を再検証する。
- 公開・非公開ビュー・アニメの version を整合させる。確定処理は描画の完了を権威側の前提にしない。

## 4. 非公開情報

ホスト権限とプレイヤー/観戦者の役割を独立して管理する。観戦者には公開ビューのみ配信し、ホストの DOM、canvas、手札、役職、山札順、非公開イベントを送らない。公開情報との対応から隠し情報を推測できる識別子も避ける。安全な公開ビューが未実装のゲームの観戦は無効化する方向で移行する。

CPU にも当該座席がルール上知り得る情報だけを渡す。ローカル交代制は非公開表示を消してからカーテンを表示する。同一端末上の内部状態やホスト自身による覗き見を完全に防げるわけではない。PeerJS は不正ホストを防ぐ権威サーバーではない。

## 5. UI/UX

- 選択画面：検索、タグ、カテゴリ、展示卓/一覧。タイトル増加時にも一覧から直接アクセスできる。
- 対戦設定：CPU/ローカル/オンライン、座席、既存ルール準拠の設定。
- プレイ：固定カメラ、フェーズ帯、ログ、座席バッジ、下部ドック、合法手、直前手。ゲーム別 HUD をスロットで差し替える。
- クリック/タップ・ドラッグ、キャンセル、Esc、素材別効果音と音量分離、勝敗結果、再戦。
- 3D 市販作品の素材や画面を複製せず独自の表現とする。
- PC: 横長盤面、ログと手札のホバー。スマホ: 縦画面・下部ドック、スワイプ・長押し拡大、タッチ閾値、パス&プレイのカーテン。回転・復帰時に必要な再同期を行う。
- アニメーション短縮・低減設定、軽量描画への切替、リソースの解放を設計する。

## 6. 担当（更新案）

| AI | 配分目安 | 所有範囲 |
| --- | --- | --- |
| Gemini | 30% | UI/UX、Table Shell/HUD・操作仕様と実装、ゲーム一覧・モード選択、スマホレイアウト、受入シナリオ |
| Antigravity | 30% | Three.js/CSS 2.5D 共通描画、駒・カード・ダイス部品、アニメーション、最適化・実機検証 |
| Claude Code | 20% | 既存オセロ安定化、ルール・AI分離、五目並べ・ブラックジャックのゲーム別アダプタ |
| Codex | 20% | 既存 core と両設計の整合、共通契約・通信、再接続、秘匿・回帰自動テスト、統合 |

割合は今後の作業の目安であり、実績や完成度ではない。Gemini が通常チャットでリポジトリ保存できない場合は、完成したコード/仕様を他の担当に渡すかリポジトリを利用できる環境に移して実装する。共有ファイルは所有者を決め、機能ブランチ・PR で連携する。

## 7. 受入条件

- [ ] JSDoc と checkJs 境界が定義され型検証が通る。
- [ ] 先行オセロの既存機能を回帰テストし、五目並べ/ブラックジャックで共通契約を実証。
- [ ] CPU・ローカル・オンラインが既存ルール準拠で動作。
- [ ] 観戦者、他プレイヤー、CPU へ許可されない情報が渡らない。アニメイベントもテストする。
- [ ] 不正座席、別マッチ、古い version、重複、タイムアウト、切断・再接続・再同期をテスト。
- [ ] アニメ中に予約操作が無検証で確定されない。
- [ ] Three.js/CSS 2.5D の切替と失敗時の代替表示が機能する。
- [ ] PC とスマホで操作完結、視認性、リサイズ、タッチ、回帰を検証する。
- [ ] PeerJS ホスト権威方式の不正防止限界を説明する。

この文書は Gemini 提案の整理版に、既存オセロ・共通ランタイム案との整合性および担当配分の更新を反映したもの。詳細契約は統合レビューで確定する。既存コードの変更や実装完了を示すものではない。
