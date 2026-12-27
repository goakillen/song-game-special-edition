// The song list, the music files and the hidden player. Only the host uses this.
window.Music = (function () {
  'use strict';
  const E = window.Engine, files = new Map(), audio = new Audio();
  let url = null, onchange = () => {}, onerror = () => {};
  audio.preload = 'auto';
  ['play', 'pause', 'ended'].forEach(e => audio.addEventListener(e, () => onchange()));
  audio.addEventListener('error', () => { if (url) onerror(); });

  // Reads artist, title and year from the tag at the start of an MP3 file.
  async function readTag(file) {
    const head = new Uint8Array(await file.slice(0, 10).arrayBuffer());
    if (head.length < 10 || head[0] !== 73 || head[1] !== 68 || head[2] !== 51) return {};
    const ver = head[3], sync = (b, i) => (b[i] << 21) | (b[i + 1] << 14) | (b[i + 2] << 7) | b[i + 3];
    const b = new Uint8Array(await file.slice(10, 10 + Math.min(sync(head, 6), 6e6)).arrayBuffer());
    const idLen = ver === 2 ? 3 : 4, headLen = ver === 2 ? 6 : 10, out = {};
    const names = { TPE1: 'artist', TP1: 'artist', TIT2: 'title', TT2: 'title', TDOR: 'orig', TORY: 'orig', TOR: 'orig', TDRC: 'year', TYER: 'year', TYE: 'year' };
    let i = 0;
    if (head[5] & 64 && b.length > 4) i = ver === 4 ? sync(b, 0) : 4 + ((b[0] << 24) | (b[1] << 16) | (b[2] << 8) | b[3]);
    while (i >= 0 && i + headLen < b.length && b[i]) {
      const id = String.fromCharCode(...b.subarray(i, i + idLen));
      const n = ver === 2 ? (b[i + 3] << 16) | (b[i + 4] << 8) | b[i + 5]
        : ver === 4 ? sync(b, i + 4) : (b[i + 4] << 24) | (b[i + 5] << 16) | (b[i + 6] << 8) | b[i + 7];
      i += headLen;
      if (n <= 0 || i + n > b.length) break;
      if (names[id]) {
        const enc = ['windows-1252', 'utf-16', 'utf-16be', 'utf-8'][b[i]] || 'utf-8';
        out[names[id]] = E.clean(new TextDecoder(enc).decode(b.subarray(i + 1, i + n)).split('\0')[0]);
      }
      i += n;
    }
    out.year = ((out.orig || out.year || '').match(/\d{4}/) || [''])[0];
    return out;
  }

  // Adds files. Files that no listed song uses get a new line built from their tag or name.
  async function addFiles(list, text) {
    const added = [...list];
    added.forEach(f => files.set(f.name, f));
    const songs = E.parseSongs(text).songs, names = added.map(f => f.name);
    const used = new Set(songs.map(s => E.matchFile(s, names)).filter(Boolean));
    const lines = [];
    let missing = 0;
    for (const f of added) {
      if (used.has(f.name) || text.split(/\r?\n/).some(l => l.trim().endsWith('| ' + f.name))) continue;
      const tag = await readTag(f).catch(() => ({}));
      const base = f.name.replace(/\.[^.]+$/, '').replace(/_/g, ' ');
      const m = base.match(/^(?:\d{1,3}[ .]+)?(.+?)\s+[-–]\s+(.+?)(?:\s*[([](\d{4})[)\]])?$/) || [];
      const year = tag.year || m[3] || '????';
      const s = { year, artist: tag.artist || m[1] || 'Artist?', title: tag.title || m[2] || base, src: f.name };
      if (year === '????' || s.artist === 'Artist?') { s.year = '????'; missing++; }
      lines.push(E.formatSong(s));
    }
    return { lines, missing };
  }

  // A song is ready if it has a chosen music file or an https link.
  function source(song) {
    const n = E.matchFile(song, [...files.keys()]);
    if (n) return { file: files.get(n) };
    const id = song.src.match(/^(?:spotify:track:|https:\/\/open\.spotify\.com\/(?:intl-[a-z-]+\/)?track\/)([A-Za-z0-9]+)/i);
    if (id) return { link: 'https://open.spotify.com/track/' + id[1], track: id[1] };
    return /^https:\/\/\S+$/i.test(song.src) ? { link: song.src } : null;
  }

  function load(song) {
    stop();
    const s = song && source(song);
    if (s && s.file) { url = URL.createObjectURL(s.file); audio.src = url; }
    if ('mediaSession' in navigator && window.MediaMetadata)
      navigator.mediaSession.metadata = new MediaMetadata({ title: 'Hidden song', artist: 'Song Game Special Edition' });
    return s;
  }
  function stop() {
    audio.pause();
    if (url) { const u = url; url = null; audio.removeAttribute('src'); audio.load(); URL.revokeObjectURL(u); }
  }
  const play = () => audio.play().catch(e => { if (e.name === 'NotAllowedError') onerror('tap'); });
  function control(what) {
    if (!url) return;
    if (what === 'toggle') audio.paused ? play() : audio.pause();
    if (what === 'restart') { audio.currentTime = 0; play(); }
    if (what === 'forward') { audio.currentTime = Math.min((audio.duration || 1e9) - 1, audio.currentTime + 20); play(); }
  }
  return { files, addFiles, readTag, source, load, stop, control,
    get playing() { return !audio.paused; }, get loaded() { return !!url; },
    set onchange(f) { onchange = f; }, set onerror(f) { onerror = f; } };
})();
