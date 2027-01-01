// 通信：2人用の部屋を作る・入る・切る（PeerJS を使う）。
// ゲームの中身は知らない。届いたものを handlers.onData に渡すだけ。
//
// handlers（使うものだけ書けばよい）：
//   onRoom(code)   … 部屋ができた（ホストだけ）
//   onOpen()       … 相手とつながった
//   onData(data)   … 相手から届いた
//   onClose()      … つながった後に切れた
//   onError(kind)  … つながらなかった。kind は 'room'（部屋を作れない）か 'join'（入れない）

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';   // 見分けにくい文字は除外
const MAX_RETRY = 20;      // コードがほかの部屋と重なったときに作り直す回数

// roomName の例：'othello2'。部屋の名前は「othello2-room-コード」になる。
// 通信の内容を変えたら、この名前の数字も変える。古いページと新しいページがつながるのを防ぐため。
// （「-room-」はハブのパーティ機能がコードを見つける目印なので変えない）
export function createNet(roomName, { codeLength = 1 } = {}) {
  let peer = null, conn = null;

  function close() {
    const oldConn = conn, oldPeer = peer;
    conn = peer = null;     // 先に空にして、自分で切ったときは onClose などが呼ばれないようにする
    if (oldConn) { try { oldConn.close(); } catch (e) {} }
    if (oldPeer) { try { oldPeer.destroy(); } catch (e) {} }
  }

  // 相手との接続を1つ受け持つ。onFail は、つながる前にだめになったときに呼ぶ
  function useConnection(c, h, onFail) {
    conn = c;
    let opened = false;
    const lost = () => {
      if (conn !== c) return;
      conn = null;
      if (!opened) onFail();
      else if (h.onClose) h.onClose();
    };
    c.on('open', () => { opened = true; if (conn === c && h.onOpen) h.onOpen(); });
    c.on('data', data => {
      if (conn === c && data && typeof data === 'object' && h.onData) h.onData(data);
    });
    c.on('close', lost);
    c.on('error', lost);
  }

  function host(h, retry = 0) {
    close();
    const code = Array.from({ length: codeLength }, () => CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)]).join('');
    const p = peer = new window.Peer(`${roomName}-room-${code}`);
    p.on('open', () => { if (peer === p && h.onRoom) h.onRoom(code); });
    p.on('connection', c => {
      if (peer !== p) return;
      if (conn) {           // もう相手がいる部屋には入れない
        c.on('open', () => { c.send({ type: 'full' }); setTimeout(() => c.close(), 300); });
        return;
      }
      useConnection(c, h, () => {});     // つながらなかったら、次の人を待ち続ける
    });
    p.on('error', err => {
      if (peer !== p || conn) return;      // 対戦が始まった後の小さな通信エラーでは止めない
      if (err && err.type === 'unavailable-id' && retry < MAX_RETRY) {
        setTimeout(() => { if (peer === p) host(h, retry + 1); }, 0);
      } else if (h.onError) h.onError('room');
    });
  }

  function join(code, h) {
    close();
    const p = peer = new window.Peer();
    let failed = false;
    const fail = () => {                 // 知らせるのは1回だけ
      if (peer !== p || failed) return;
      failed = true;
      if (h.onError) h.onError('join');
    };
    p.on('open', () => {
      if (peer === p && !conn) useConnection(p.connect(`${roomName}-room-${code}`, { reliable: true }), h, fail);
    });
    p.on('error', () => { if (!conn || !conn.open) fail(); });
  }

  function drop() {
    const previous = conn;
    conn = null;
    if (previous) previous.close();
  }
  function send(data) { if (conn) { try { conn.send(data); } catch (e) {} } }

  return { host, join, send, close, drop, get connected() { return !!conn; } };
}
