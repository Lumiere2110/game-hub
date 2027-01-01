// 本物の PeerJS の代わりに、通信のテストで使う小さな偽物。
const rooms = new Map();        // 部屋の名前 → 部屋を作った Peer
export const fake = { taken: 0 };    // taken の回数だけ「その名前は使用中」と答える
const later = fn => setTimeout(fn, 0);
export const settle = () => new Promise(done => setTimeout(done, 400));

let peerCount = 0;

class Emitter {
  constructor() { this.list = []; }
  on(name, fn) { this.list.push([name, fn]); }
  emit(name, data) { for (const [n, fn] of this.list) if (n === name) fn(data); }
}
class FakeConn extends Emitter {
  open = false;
  send(data) { const copy = structuredClone(data); later(() => this.other.open && this.other.emit('data', copy)); }
  close() {
    if (!this.open) return;
    this.open = false; this.emit('close');
    later(() => this.other.close());
  }
}
export class FakePeer extends Emitter {
  constructor(id) {
    super();
    this.number = ++peerCount;
    this.conns = [];
    later(() => {
      if (id && (fake.taken > 0 || rooms.has(id))) { fake.taken--; this.emit('error', { type: 'unavailable-id' }); return; }
      if (id) { rooms.set(id, this); this.id = id; }
      this.emit('open', id || 'guest' + this.number);
    });
  }
  connect(id) {
    const mine = new FakeConn(), theirs = new FakeConn();
    mine.other = theirs; theirs.other = mine;
    theirs.peer = 'guest' + this.number;
    this.conns.push(mine);
    later(() => {
      const room = rooms.get(id);
      if (!room) { this.emit('error', { type: 'peer-unavailable' }); return; }
      room.conns.push(theirs);
      room.emit('connection', theirs);
      mine.open = theirs.open = true;
      theirs.emit('open'); mine.emit('open');
    });
    return mine;
  }
  destroy() { if (rooms.get(this.id) === this) rooms.delete(this.id); this.conns.forEach(c => c.close()); }
}
globalThis.window = { Peer: FakePeer };
