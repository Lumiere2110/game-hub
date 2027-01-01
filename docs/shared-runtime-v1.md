# Game Hub 共通ランタイム設計 v1 (提案)

対象: `Lumiere2110/game-hub` / 基準ブランチ: `main`
目的: 既存の PeerJS、パーティ、HubKit/HubUndo/HubParty とゲーム別ロジック・描画を維持しながら、**新規共通 API を追加方式で導入**する。**本ドキュメントは設計のみ**。既存の動作は変更しない。

## 1. 確認した実装と互換性境界

- `index.html`: `games` 配列からカードを生成。パーティホストは `gamehub-party-${code}` の PeerJS ID を使用し、`P={code,hostId,members,phase,game,roles,launch}` を配信する。ゲームは `iframe` で起動する。
- `games/common.js`: `HubKit` (UI), `HubUndo.register(adapter)` (巻き戻し), `HubParty.register({host,join})` (ハブ内起動) を提供。party=1 のとき、ゲーム作成時の PeerJS ID から `-room-` 以降を抽出してハブへ伝える。
- `games/chess.html` 等の2人盤ゲーム: `peer: true` な `HubUndo`。同格 Peer のメッセージ交換に依存するゲームがある。
- `games/uno.html`, `games/daifugo.html`, `games/codenames.html`, `games/wordwolf.html` 等: ホストがゲーム状態を持ち、`viewFor(seat)` などで各プレイヤーの可視状態を生成し、`sync` を各送信先に配信。
- 現行観戦機能は `common.js` がゲームホスト DOM の複製と canvas JPEG を約500msごとに配信し、`index.html` が観戦 iframe に `document.write` / `innerHTML` で反映する方式。プレイヤー固有の非公開情報が観戦者に流れる可能性がある。
- 現行パーティの切断処理は接続終了でメンバーを取り除き、参加者側は `cleanup` を呼ぶ。持続する再接続トークン・席復帰手順はない。
- ハブ ↔ ゲームの `postMessage` は `__gh` フラグと source 検査が主で、`targetOrigin='*'` を使う箇所がある。

## 2. 変更を最小化するファイル境界

| 追加対象 | 所有責務 | 禁止事項 |
| --- | --- | --- |
| `docs/shared-runtime-v1.md` | 共通 API 仕様、移行・テスト方針 | ゲーム別ロジックの変更 |
| 将来の `games/runtime/registry.js` | ゲームメタデータ、対応モード、起動設定 | 描画処理、ゲーム固有の手判定 |
| 将来の `games/runtime/session.js` | セッション ID、フェーズ、rev、モード、参加者 | ゲーム固有の state を直接書き換える |
| 将来の `games/runtime/transport-peerjs.js` | PeerJS 接続、メッセージ転送、切断イベント | 既存 Peer ID/部屋コードの一斉変更 |
| 将来の `games/runtime/party-bridge.js` | `HubParty` と新ランタイムの橋渡し | `HubParty.register` の削除 |
| 将来の `games/runtime/spectator.js` | 公開情報だけの観戦用 view 配信 | プレイヤー DOM/手札/入力欄の丸ごと転送 |
| 将来の `tests/contracts/` | 契約テスト、リグレッション | 描画画面の一括作り直し |

他 AI は原則 `games/*.html` の各担当ゲーム・描画に限定。共通ファイル、ハブ、契約定義の変更は統合担当者がレビューする。並行開発中に `common.js` の既存 API を破壊しない。

## 3. GameDefinition v1 / 共通インターフェース

最初は JavaScript のオブジェクト + JSDoc（ビルド導入不要）を採用する。フィールド:
- `id`, `title`, `href`, `category`, `minPlayers`, `maxPlayers`
- `modes: ('cpu'|'local'|'online')[]`, `architecture: 'host'|'peer'|'solo'`
- `visibility: 'public'|'private'`, `spectator: 'disabled'|'public-view'`
- `protocolVersion: 1`, `gameVersion`（互換性判定用）
- ゲーム追加はレジストリへの登録を基本とし、移行中は既存 `games` 配列を唯一の表示ソースとする。二重登録を同期・検証するテストを作る。

```js
// 仕様案。実装済みの API ではない。
const game = {
  id: 'uno', title: 'UNO', href: 'games/uno.html',
  category: 'other', minPlayers: 2, maxPlayers: 6,
  modes: ['cpu', 'online'], architecture: 'host',
  visibility: 'private', spectator: 'public-view',
  protocolVersion: 1, gameVersion: 'legacy'
};
```

ゲームアダプター契約（後付け、既存 `HubParty.register` と共存）:

```ts
interface GameAdapterV1 {
  // 描画やルール詳細はゲーム側が所有する。
  start(config: { mode: 'cpu'|'local'|'online'; sessionId: string; seatId?: string }): void;
  dispatch(action: unknown, actorId: string): void;  // authoritative side only
  publicView(): unknown;                              // 全観戦者に見せてよい情報だけ
  playerView(playerId: string): unknown;               // 当該プレイヤー専用
  snapshot(): unknown;                                 // ホスト内部のみ。送信禁止。
  restore?(snapshot: unknown): void;                    // 信頼済み内部状態のみ
  onTransportStatus?(status: 'connected'|'reconnecting'|'disconnected'): void;
  dispose(): void;
}
```

`playerView` と `publicView` はゲームロジック担当が実装する。共通ランタイムはゲーム内部の private state を推測・抽出しない。

## 4. モード、状態、通信

- **CPU / local:** ネットワーク不要、同じ `dispatch` に動作を渡す。ゲームが CPU ロジック・ローカル入力権限を管理する。
- **online:** 既存 PeerJS を `TransportV1` アダプターで包む。ホスト主導と同格 Peer を `architecture` で区別し、同一権威モデルを無理に強制しない。
- `SessionV1 = {sessionId,gameId,mode,phase,revision,epoch,participants,gameVersion,protocolVersion}`。phase は `idle/lobby/playing/paused/finished`。
- パーティの `P` とセッション情報は別オブジェクト。橋渡しは `P.launch.id` と `sessionId` を対応づけ、既存 `P` のフィールドと PeerJS room ID は維持する。
- ネットワーク封筒: `{v:1,sessionId,epoch,seq,ack?,requestId?,type,actorId?,payload}`。型は `hello,join,action,view,resync-request,resync-snapshot,ping,pong,leave`。受信側は `v/sessionId/epoch/type` とサイズ、送信元、単調な seq を検査する。**actorId は送信者が自称した文字列ではなく、ホストが接続と席へ紐づけた ID を使う**。
- 既存の裸 `sync` / `act` メッセージは移行中 `legacy transport adapter` が扱う。既存ゲームへの互換性に影響する一括置換はしない。
- Host authoritative ではゲストは `action` のみ送信し、ホストが合法性・順番を検証して revision を進め、宛先別 view を送る。Peer 対等型は合意済みイベント順序、重複排除、再同期元を各ゲームで定義する。
- CPU/ローカル/オンラインの切替は試合中の状態変換ではなく、**新規試合開始設定の選択**から導入する。

## 5. 再接続と切断

提案する状態遷移: `connected -> reconnecting -> connected`、再接続制限を超えた場合は `disconnected`。接続断直後は席を消さず一定期間予約する。ユーザーの明示的な退出は即座に処理する。

- セッションごとにランダムな再開用資格情報を生成し、ホストが `memberId` / `seatId` / `epoch` に紐づけて管理。再接続時に新 Peer ID を受け入れる前に確認する。**4桁のパーティコードや Peer ID だけを本人確認に使わない。**
- 再接続が成立したら `epoch` を確認、最後の確認済み revision から不足を補う。不可なら宛先専用 `playerView` の完全再送。重複 action は `requestId` で除去。
- ホスト消失時の試合継続・ホスト移譲は v1 の対象外。安全に停止し、再作成を案内する。
- パーティ再接続と個別ゲーム再接続はそれぞれ別の層で扱う。両方を同時に移行しない。
- P2P 方式のみでは不正ホストを防げない。PeerJS のシグナリングサーバーはゲーム状態の権威サーバーではない。

## 6. 観戦の安全性: 必須の置き換え方針

**現行の DOM mirroring は非公開情報の保護を保証できない。** `body.cloneNode`・入力欄値・canvas の取得とハブからの HTML 描画は、カードの手札、秘密役職、未公開のお題、入力値などを漏えいしうる。

1. `spectator: 'disabled'` を移行前の安全なデフォルトにする（機能を無条件で有効としない）。
2. 各ゲームが明示的に作る `publicView()` のみ配信。観戦 UI は描画 AI が作る `renderSpectator(view)` 相当へ渡す。
3. `playerView` は自席用、`snapshot` は内部用とし、両者のパケットが観戦側に届かないことを通信層でもテストする。
4. 観戦者は `action` を送れない。人数・役割・フェーズの変更もホスト側で認可する。
5. `postMessage` は origin / source / sessionId を検証し、送信先 origin は固定する。HTML の `document.write` は新観戦経路で使わない。
6. 移行対象ゲームは公開情報が決まるまで観戦無効で fail-closed。現行の `mirror` をそのまま使用して安全だとは扱わない。

## 7. 自動テストの最低ライン

| 分野 | 必須ケース |
| --- | --- |
| Registry | ID 重複、存在しない href、対応モード、人数制限 |
| Session | phase 不正遷移、revision の単調増加、二重 action |
| Transport | 順不同・重複・欠落・別 session・旧 epoch・無権限 action |
| Party bridge | 既存 room code 通知、host/join、観戦/退出、戻る |
| Privacy | 観戦 view に手札/秘密役職/未公開お題がない、プレイヤー専用 view の漏洩なし |
| Reconnect | Peer ID 変更、資格情報不一致、席復帰、タイムアウト |
| Regression | 旧 `HubParty.register` と `HubUndo.register` を使う代表ゲームが従来通り起動 |

提案: `node:test` 等の軽量テストと、必要になった段階で Playwright のブラウザ E2E。初期 CI は lint/静的チェック + 単体契約テスト + ブラウザ smoke。CI を整備するまで稼働確認済みとは記載しない。

## 8. 統合手順とバージョン

1. **Phase 0:** 本仕様のレビュー。ゲーム一覧・通信タイプ・非公開情報有無をゲーム単位で棚卸し。
2. **Phase 1:** 新規 `runtime/` と契約テストを追加。旧コード動作への影響ゼロを確認。
3. **Phase 2:** 公開情報だけの2人盤ゲーム 1 本と、秘密情報を持つゲーム 1 本でアダプター試験。旧モード維持、機能フラグで切替。
4. **Phase 3:** パーティ再接続、観戦 public-view、モード選択を段階導入。
5. **Phase 4:** 他ゲームを順次移行。移行済みのみ旧 mirroring を無効化。未移行ゲームの観戦は安全上無効化を優先する（互換性とのトレードオフとして事前に告知）。
6. **Phase 5:** ゲームごとの E2E、バージョン互換性、障害復旧を検証して本番リリース。

- プロトコル `v=1`、`gameVersion` と UI 表示の `APP_VERSION` は別管理。バージョン番号はリリース時のタグで確定させる。
- 各 AI は機能ブランチを分け、共通ランタイムには直接変更を加えずインターフェース変更提案を PR に書く。統合担当は契約テスト成功後に PR を取り込む。
- `main` へ直接コミットせず、小さな PR と変更ログで統合する。機能フラグ付き新旧併存、壊れた場合はフラグを戻す。

## 9. 合意が必要な点

- 秘密情報を持つゲームで観戦者が見てよい範囲（人数・得点・公開カード・公開アクション等）。
- 一時切断中の扱い（待機猶予秒数、CPU 代打の可否）。
- 通信／セッションの権威モデルをゲームごとに確定すること。

以上はコードの改修ではなく、既存実装を基準とした v1 契約案である。
