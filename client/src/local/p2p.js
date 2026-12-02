// Online play for the single-file edition, peer to peer. The player who creates a private
// room hosts it: their in-browser server accepts friends over WebRTC data channels, found
// through a public PeerJS signaling server by the room code. Friends join with that code.
// Two channels per friend: a reliable one for menus/events (JSON) and an unordered one for
// the realtime stream (inputs, snapshots, shots).
import { Peer } from 'peerjs';

const PREFIX = 'supershot-v1-';
const ICE = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  { urls: 'stun:global.stun.twilio.com:3478' },
];

function peerOptions() {
  const o = { debug: 0, config: { iceServers: ICE } };
  // test hook: point at a private signaling server
  try { const s = JSON.parse(localStorage.getItem('supershot.p2p') || 'null'); if (s && typeof s === 'object') Object.assign(o, s); } catch { /* none */ }
  return o;
}

export const p2pSupported = () => typeof RTCPeerConnection !== 'undefined';
const copyBuf = (d) => (d instanceof ArrayBuffer ? d.slice(0) : (d instanceof Uint8Array ? d : new Uint8Array(d)).slice().buffer);

/**
 * Hosting: incoming friends become server connections.
 * attach(ctlSend, rtSend, onClose) must register a server connection and return
 * { fromCtl(str), fromRt(buf), close() }.
 */
export class Host {
  constructor(attach, onStatus) {
    this.attach = attach;
    this.onStatus = onStatus;
    this.code = null;
    this.peer = null;
    this.guests = new Set();
  }

  _status(status, extra = {}) {
    this.onStatus({ hosting: this.code, status, guests: this.guests.size, ...extra });
  }

  host(code) {
    if (code === this.code) return;
    this.stop();
    if (!code || !p2pSupported()) return;
    this.code = code;
    let peer;
    try { peer = new Peer(PREFIX + code.toLowerCase(), peerOptions()); } catch { this._status('error', { error: 'unsupported' }); return; }
    this.peer = peer;
    this._status('connecting');
    const pending = new Map();
    peer.on('open', () => this._status('online'));
    peer.on('connection', (conn) => {
      const sid = conn.metadata && conn.metadata.sid;
      if (!sid) { conn.close(); return; }
      let e = pending.get(sid);
      if (!e) pending.set(sid, (e = {}));
      e[conn.label === 'rt' ? 'rt' : 'ctl'] = conn;
      conn.on('open', () => {
        if (e.done || !e.ctl || !e.rt || !e.ctl.open || !e.rt.open) return;
        e.done = true;
        pending.delete(sid);
        this._guest(e.ctl, e.rt);
      });
      setTimeout(() => { if (!e.done) { pending.delete(sid); try { conn.close(); } catch { /* gone */ } } }, 20000);
    });
    // lost the signaling server: friends already in stay connected; try to get listed again
    peer.on('disconnected', () => { if (this.peer === peer) setTimeout(() => { try { if (!peer.destroyed) peer.reconnect(); } catch { /* ignore */ } }, 1500); });
    peer.on('error', (err) => { if (this.peer === peer) this._status('error', { error: err && err.type }); });
  }

  _guest(ctl, rt) {
    let ended = false;
    const g = this.attach(
      (str) => { try { ctl.send(str); } catch { /* closing */ } },
      (buf) => { try { if (rt.open && rt.dataChannel.bufferedAmount < 256 * 1024) rt.send(copyBuf(buf)); } catch { /* closing */ } },
      () => end(),
    );
    const end = () => {
      if (ended) return;
      ended = true;
      this.guests.delete(g);
      g.close();
      try { ctl.close(); rt.close(); } catch { /* gone */ }
      this._status('online');
    };
    this.guests.add(g);
    this._status('online');
    ctl.on('data', (d) => { if (typeof d === 'string') g.fromCtl(d); });
    rt.on('data', (d) => { if (typeof d !== 'string') g.fromRt(d); });
    for (const c of [ctl, rt]) { c.on('close', end); c.on('error', end); }
  }

  stop() {
    if (this.peer) { try { this.peer.destroy(); } catch { /* gone */ } }
    this.peer = null;
    this.code = null;
    this.guests.clear();
    this.onStatus(null);
  }
}

/** Joining: resolves with a WebSocket-shaped connection to the host's server. */
export function join(code, timeoutMs = 15000) {
  return new Promise((resolve, reject) => {
    if (!p2pSupported()) { reject(new Error('unsupported')); return; }
    let peer;
    try { peer = new Peer(undefined, peerOptions()); } catch { reject(new Error('unsupported')); return; }
    let settled = false;
    const fail = (why) => { if (settled) return; settled = true; clearTimeout(timer); try { peer.destroy(); } catch { /* gone */ } reject(new Error(why)); };
    const timer = setTimeout(() => fail('timeout'), timeoutMs);
    peer.on('error', (e) => fail(e && e.type === 'peer-unavailable' ? 'not-found' : (e && e.type) || 'error'));
    peer.on('open', () => {
      const target = PREFIX + code.toLowerCase();
      const sid = Math.random().toString(36).slice(2) + Date.now().toString(36);
      const ctl = peer.connect(target, { label: 'ctl', reliable: true, serialization: 'raw', metadata: { sid } });
      const rt = peer.connect(target, { label: 'rt', reliable: false, serialization: 'raw', metadata: { sid } });
      let open = 0;
      const ready = () => {
        if (++open < 2 || settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(socketFor(peer, ctl, rt));
      };
      ctl.on('open', ready);
      rt.on('open', ready);
      ctl.on('error', () => fail('channel'));
      rt.on('error', () => fail('channel'));
    });
  });
}

function socketFor(peer, ctl, rt) {
  const inbox = [];
  const sock = {
    readyState: 1, binaryType: 'arraybuffer', bufferedAmount: 0, onopen: null, onclose: null, onerror: null,
    _onmessage: null,
    get onmessage() { return this._onmessage; },
    set onmessage(fn) { this._onmessage = fn; if (fn) for (const d of inbox.splice(0)) fn({ data: d }); },
    send(d) {
      if (sock.readyState !== 1) return;
      try { if (typeof d === 'string') ctl.send(d); else rt.send(copyBuf(d)); } catch { /* closing */ }
    },
    close() {
      if (sock.readyState === 3) return;
      sock.readyState = 3;
      try { peer.destroy(); } catch { /* gone */ }
      setTimeout(() => { if (sock.onclose) sock.onclose({ code: 1000 }); }, 0);
    },
  };
  const deliver = (d) => { if (sock._onmessage) sock._onmessage({ data: d }); else inbox.push(d); };
  ctl.on('data', deliver);
  rt.on('data', deliver);
  const lost = () => {
    if (sock.readyState === 3) return;
    sock.readyState = 3;
    try { peer.destroy(); } catch { /* gone */ }
    if (sock.onclose) sock.onclose({ code: 1006 });
  };
  for (const c of [ctl, rt]) { c.on('close', lost); c.on('error', lost); }
  return sock;
}
