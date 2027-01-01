// 通信：3人以上も入れる部屋（PeerJS を使う）。2人用は net.js。
// ゲームの中身は知らない。参加者は接続の番号（id）で区別し、届いたものを渡すだけ。
//
// ホストの handlers                       参加する側の handlers
//   onRoom(code)     … 部屋ができた          onOpen(id)     … ホストとつながった（id は自分の番号）
//   onData(id, data) … 参加者から届いた      onData(data)   … ホストから届いた
//   onLeave(id)      … 参加者が切れた        onClose()      … つながった後に切れた
//   onError()        … 部屋を作れなかった    onError()      … つながらなかった
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';   // 見分けにくい文字は除外
const MAX_RETRY = 20;      // コードがほかの部屋と重なったときに作り直す回数

// roomName の数字は、通信の内容を変えたら上げる（古いページとつながるのを防ぐ）
export function createRoom(roomName) {
  let peer = null;
  let hostConn = null;            // 参加する側：ホストとの接続
  const guests = new Map();       // ホスト：参加者の番号 → 接続

  function close() {
    const old = peer;
    peer = hostConn = null;       // 先に空にして、自分で切ったときは onClose などが呼ばれないようにする
    guests.clear();
    if (old) { try { old.destroy(); } catch (e) {} }     // 接続もまとめて切れる
  }

  function host(codeLength, h, retry = 0) {
    close();
    const code = Array.from({ length: codeLength }, () => CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)]).join('');
    const p = peer = new window.Peer(`${roomName}-room-${code}`);
    let ready = false;
    p.on('open', () => { if (peer === p) { ready = true; h.onRoom(code); } });
    p.on('connection', c => {
      const isMine = () => peer === p && guests.get(c.peer) === c;
      const lost = () => { if (isMine()) { guests.delete(c.peer); h.onLeave(c.peer); } };
      c.on('open', () => { if (peer === p) guests.set(c.peer, c); });
      c.on('data', data => { if (isMine() && data && typeof data === 'object') h.onData(c.peer, data); });
      c.on('close', lost);
      c.on('error', lost);
    });
    p.on('error', err => {
      if (peer !== p || ready) return;         // 部屋ができた後の小さな通信エラーでは止めない
      if (err && err.type === 'unavailable-id' && retry < MAX_RETRY) {
        setTimeout(() => { if (peer === p) host(codeLength, h, retry + 1); }, 0);
      } else h.onError();
    });
  }

  function join(code, h) {
    close();
    const p = peer = new window.Peer();
    let opened = false, failed = false;
    const fail = () => {                       // 知らせるのは1回だけ
      if (peer !== p || opened || failed) return;
      failed = true;
      h.onError();
    };
    p.on('open', id => {
      if (peer !== p || hostConn) return;
      const c = hostConn = p.connect(`${roomName}-room-${code}`, { reliable: true });
      const lost = () => {
        if (!opened) { fail(); return; }
        if (peer === p && hostConn === c) { hostConn = null; h.onClose(); }
      };
      c.on('open', () => { if (peer === p) { opened = true; h.onOpen(id); } });
      c.on('data', data => { if (peer === p && data && typeof data === 'object') h.onData(data); });
      c.on('close', lost);
      c.on('error', lost);
    });
    p.on('error', fail);
  }

  function post(c, data) { if (c) { try { c.send(data); } catch (e) {} } }
  return {
    host, join, close,
    sendToHost(data) { post(hostConn, data); },
    sendTo(id, data) { post(guests.get(id), data); }
  };
}
