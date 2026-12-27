// Connects the phones. The host's phone runs the game; the others send moves and receive the screen.
window.Net = (function () {
  'use strict';
  const PREFIX = 'song-game-special-', cfg = () => (window.GAME_CONFIG || {}).peerServer || {};
  const LETTERS = 'BCDFGHJKLMNPQRSTVWXZ';
  const newCode = () => Array.from(crypto.getRandomValues(new Uint32Array(4)), n => LETTERS[n % LETTERS.length]).join('');
  let peer = null, stopped = true, timer = null;

  function close() {
    stopped = true; clearInterval(timer);
    if (peer) peer.destroy();
    peer = null;
  }

  // cb: open(code), status(ok), message(device, data), devices(set)
  function host(code, resume, cb) {
    close(); stopped = false;
    const conns = new Map();
    let tries = 0;
    const alive = () => cb.devices(new Set(conns.keys()));
    function start() {
      if (stopped) return;
      const p = peer = new Peer(PREFIX + code, cfg());
      p.on('open', () => { tries = 0; cb.open(code); cb.status(true); });
      p.on('disconnected', () => { cb.status(false); setTimeout(() => { if (!stopped && p === peer && !p.destroyed && p.disconnected) p.reconnect(); }, 2000); });
      p.on('error', e => {
        if (e.type === 'unavailable-id') {
          // After a reload the old room can linger for a while, so keep the code and try again.
          if (resume && tries++ < 20) setTimeout(retry, 3000); else { code = newCode(); retry(); }
        } else if (['network', 'server-error', 'socket-error', 'socket-closed'].includes(e.type)) {
          cb.status(false);
          if (p.destroyed) setTimeout(retry, 3000);
        }
        function retry() { if (stopped || p !== peer) return; p.destroy(); start(); }
      });
      p.on('connection', c => {
        let dev = null;
        c.on('data', d => {
          if (!d || typeof d !== 'object') return;
          c.seen = Date.now();
          if (typeof d.hello === 'string' && d.hello.length > 9 && d.hello.length < 60) {
            dev = d.hello;
            const old = conns.get(dev);
            conns.set(dev, c);
            if (old && old !== c) old.close();
            alive(); cb.message(dev, { t: 'hello' });
          } else if (dev && d.t && d.t !== 'ping') cb.message(dev, d);
        });
        c.on('close', () => { if (dev && conns.get(dev) === c) { conns.delete(dev); alive(); } });
      });
    }
    start();
    timer = setInterval(() => {
      conns.forEach((c, dev) => {
        if (Date.now() - c.seen > 15000) { conns.delete(dev); c.close(); alive(); }
        else if (c.open) c.send({ t: 'ping' });
      });
    }, 4000);
    return { send: (dev, d) => { const c = conns.get(dev); if (c && c.open) c.send(d); }, each: f => conns.forEach((c, dev) => { if (c.open) c.send(f(dev)); }) };
  }

  // cb: status('connecting' | 'open' | 'lost' | 'missing'), message(data)
  function join(code, dev, cb) {
    close(); stopped = false;
    let conn = null, seen = 0, began = 0, ever = false;
    function dial() {
      if (stopped || !peer || peer.destroyed || !peer.open) return;
      began = Date.now();
      if (conn) conn.close();
      const c = conn = peer.connect(PREFIX + code, { reliable: true });
      c.on('open', () => { if (c !== conn) return; ever = true; seen = Date.now(); c.send({ hello: dev }); cb.status('open'); });
      c.on('data', d => { if (c !== conn) return; seen = Date.now(); if (d && d.t !== 'ping') cb.message(d); });
      c.on('close', () => { if (c === conn) { conn = null; if (!stopped) cb.status('lost'); } });
    }
    function start() {
      if (stopped) return;
      began = Date.now();
      const p = peer = new Peer(cfg());
      p.on('open', dial);
      p.on('disconnected', () => setTimeout(() => { if (!stopped && p === peer && !p.destroyed && p.disconnected) p.reconnect(); }, 2000));
      p.on('error', e => { if (e.type === 'peer-unavailable') { conn = null; cb.status(ever ? 'lost' : 'missing'); } });
    }
    cb.status('connecting');
    start();
    timer = setInterval(() => {
      if (conn && conn.open) {
        conn.send({ t: 'ping' });
        if (Date.now() - seen > 12000) { const c = conn; conn = null; c.close(); cb.status('lost'); dial(); }
      } else if (Date.now() - began > 8000) {
        if (!peer || peer.destroyed || !peer.open) { if (peer) peer.destroy(); start(); } else dial();
      }
    }, 3000);
    return { send: d => { if (conn && conn.open) { conn.send(d); return true; } return false; } };
  }
  return { host, join, close, newCode };
})();
