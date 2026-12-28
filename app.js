// The screens. The host's phone also keeps the game state and answers the other phones.
(function () {
  'use strict';
  const E = Engine, M = Music, CFG = window.GAME_CONFIG || {}, $ = s => document.querySelector(s);
  const COLORS = ['#e8483b', '#4db5ff', '#ffc53d', '#7ddf8c', '#ff8fc7', '#b79bff', '#ff9a3d', '#4fe0d0', '#d8e04f', '#f3f3f3'];
  const DECADES = ['#c9b79c', '#d9a066', '#f0b429', '#f58549', '#ff7a8a', '#f59ad0', '#c5a3ff', '#8fb8ff', '#6fd6e8', '#8fe0b0'];
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const decade = y => DECADES[Math.max(0, Math.min(9, Math.floor((y - 1930) / 10)))];
  const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

  const store = {
    get(k, d = null) { try { return JSON.parse(localStorage.getItem('songgame.' + k)) ?? d; } catch { return d; } },
    set(k, v) { try { localStorage.setItem('songgame.' + k, JSON.stringify(v)); } catch { /* storage is full or off */ } },
    del(k) { try { localStorage.removeItem('songgame.' + k); } catch { /* same */ } }
  };
  let device = store.get('device');
  if (!device) { device = Array.from(crypto.getRandomValues(new Uint8Array(12)), b => b.toString(16).padStart(2, '0')).join(''); store.set('device', device); }

  const app = {
    screen: 'home', role: null, code: '', online: false, status: '', view: null, sound: { playing: false },
    link: null, musicDev: null, state: null, history: [], devices: new Set(), listText: store.get('songs', ''), builtIn: store.get('builtin', ''), off: store.get('off', []), recent: store.get('recent', false), net: null
  };
  let ui = {}, lastKey = '', autosave = null;

  // ---------- small helpers ----------
  let toastTimer;
  function toast(t) {
    $('#toast').textContent = t; $('#toast').classList.add('on');
    clearTimeout(toastTimer); toastTimer = setTimeout(() => $('#toast').classList.remove('on'), 3500);
  }
  let lock = null;
  async function keepAwake() { try { lock = await navigator.wakeLock.request('screen'); } catch { /* not supported */ } }
  document.addEventListener('visibilitychange', () => { if (!document.hidden && app.role) keepAwake(); });

  function confetti() {
    if (matchMedia('(prefers-reduced-motion:reduce)').matches) return;
    const c = $('#confetti'), g = c.getContext('2d'), W = c.width = innerWidth, H = c.height = innerHeight;
    const bits = Array.from({ length: 130 }, () => ({ x: Math.random() * W, y: -Math.random() * H * .6, v: 2 + Math.random() * 3, s: 5 + Math.random() * 7, r: Math.random() * 6, c: COLORS[Math.floor(Math.random() * 10)] }));
    const t0 = performance.now(); c.style.display = 'block';
    (function frame(t) {
      g.clearRect(0, 0, W, H);
      for (const b of bits) { b.y += b.v; b.r += .08; g.save(); g.translate(b.x + Math.sin(b.r) * 12, b.y); g.rotate(b.r); g.fillStyle = b.c; g.fillRect(-b.s / 2, -b.s / 4, b.s, b.s / 2); g.restore(); }
      if (t - t0 < 5000) requestAnimationFrame(frame); else c.style.display = 'none';
    })(t0);
  }

  // ---------- host ----------
  const RECENT = 2000;
  const allSongs = () => E.allSongs(app.builtIn, app.listText).filter(s => M.source(s));
  const inYears = s => !app.recent || s.year >= RECENT;
  const readySongs = () => allSongs().filter(s => inYears(s) && s.sets.some(x => !app.off.includes(x)));
  const save = () => { if (app.role === 'host') store.set('game', { code: app.code, state: app.state, musicDev: app.musicDev }); };

  // Only the phone that plays the music gets the Spotify link.
  function soundFor(dev) {
    const s = app.state, here = dev === app.musicDev, src = s.current && s.phase !== 'over' && M.source(s.current);
    const owner = s.teams.filter(t => t.device === app.musicDev).map(t => t.name).join(' and ');
    return { playing: M.playing, byHand: !!(src && src.link), here, link: here && src && src.link ? src.link : null, track: here && src && src.track ? src.track : null,
      owner: owner || (app.musicDev === device ? 'the host phone' : 'the music phone'), team: !!owner, lost: app.musicDev !== device && !app.devices.has(app.musicDev) };
  }

  function publish() {
    app.view = E.view(app.state, device);
    app.sound = soundFor(device); app.awayIds = away();
    if (app.net) app.net.each(dev => ({ t: 'state', view: E.view(app.state, dev), sound: soundFor(dev), away: away() }));
    clearTimeout(autosave); autosave = setTimeout(save, 200);
    render();
  }
  const away = () => app.state.teams.filter(t => t.device !== device && !app.devices.has(t.device)).map(t => t.id);

  // Moves another phone may make, and only for its own team.
  const GUEST = ['addTeam', 'removeTeam', 'place', 'buy', 'challenge', 'pass', 'tieYear', 'vote', 'reveal', 'next'];
  function perform(move, from) {
    const s = app.state, mine = id => s.teams.some(t => t.id === id && t.device === from);
    if (from !== device) {
      if (!GUEST.includes(move.type)) throw new Error('Only the host can do that.');
      if (move.type === 'addTeam') { if (s.teams.filter(t => t.device === from).length >= 4) throw new Error('This phone already has 4 teams.'); }
      else if (['reveal', 'next'].includes(move.type)) {
        if (!mine(s.teams[s.turn].id)) throw new Error('Only the team whose turn it is, or the host, can do that.');
        if (move.type === 'reveal' && undecided(E.view(s)).length) throw new Error('Wait until every team has decided.');
      } else if (!mine(move.team)) throw new Error('That is not your team.');
    }
    const before = JSON.stringify(s), song = s.current;
    if (move.type === 'addTeam') move = { ...move, device: from };
    try { E.act(s, move); } catch (e) { app.state = JSON.parse(before); throw e; }
    if (s.phase !== 'lobby') { app.history.push(before); if (app.history.length > 30) app.history.shift(); }
    if (s.current !== song && !['reveal'].includes(s.phase)) cue();
    publish();
  }

  // Moves the music phone's teams to another phone, so the music phone can stay face down.
  function playHere(to) {
    app.state.teams.filter(t => t.device === app.musicDev).forEach(t => perform({ type: 'takeOver', team: t.id, device: to }, device));
  }

  function cue() {
    if (app.state.phase === 'over' || !app.state.current) return M.stop();
    const src = M.load(app.state.current);
    if (src && src.file) M.control('toggle');
    if (!src) toast('This song has no link or music file. Choose your files again in the host menu, or skip the song.');
  }

  function openRoom(resume) {
    const old = resume && store.get('game');
    app.role = 'host'; app.screen = 'room'; app.online = false; app.history = [];
    app.code = old ? old.code : Net.newCode();
    app.state = old ? old.state : E.newGame(CFG); app.musicDev = (old && old.musicDev) || device;
    app.net = Net.host(app.code, !!old, {
      open(code) { app.code = code; save(); render(); },
      status(ok) { app.online = ok; render(); },
      devices(set) { app.devices = set; publish(); },
      message(dev, d) {
        if (d.t === 'hello') return app.net.send(dev, { t: 'state', view: E.view(app.state, dev), sound: soundFor(dev), away: away() });
        try {
          if (d.t === 'music') { app.musicDev = dev; publish(); }
          else if (d.t === 'playHere') playHere(dev);
          else if (d.t === 'sound') {
            if (!app.state.teams.some((t, i) => t.device === dev && i === app.state.turn)) throw new Error('Only the team whose turn it is can control the music.');
            M.control(d.what);
          } else if (d.t === 'move' && d.move && typeof d.move === 'object') perform(d.move, dev);
        } catch (e) { app.net.send(dev, { t: 'error', text: e.message }); }
      }
    });
    keepAwake(); publish();
    if (old && old.state.phase !== 'lobby' && app.state.current && !M.source(app.state.current)) toast('Open the host menu and choose your music files again to continue.');
  }

  M.onchange = () => { if (app.role === 'host') publish(); };
  M.onerror = why => toast(why === 'tap' ? 'Tap Play on the host phone to start the music.' : 'This file could not be played. Skip the song in the host menu.');

  // ---------- guest ----------
  function joinRoom(code) {
    app.role = 'guest'; app.screen = 'room'; app.code = code; app.view = null; app.status = 'connecting';
    app.net = Net.join(code, device, {
      status(s) { app.status = s; app.online = s === 'open'; render(); },
      message(d) {
        if (d.t === 'error') { toast(d.text); ui.wait = false; render(); }
        if (d.t === 'state') { app.view = d.view; app.sound = d.sound; app.awayIds = d.away; ui.wait = false; render(); }
      }
    });
    keepAwake(); render();
  }

  function leave() {
    Net.close(); M.stop();
    Object.assign(app, { screen: 'home', role: null, view: null, net: null, state: null });
    history.replaceState(null, '', location.pathname + location.search);
    if (lock) lock.release().catch(() => {});
    render();
  }

  function move(m) {
    if (app.role === 'host') { try { perform(m, device); } catch (e) { toast(e.message); } }
    else if (!app.net.send({ t: 'move', move: m })) toast('No connection to the host. Trying again.');
  }
  function sound(what) {
    if (app.role === 'host') M.control(what); else app.net.send({ t: 'sound', what });
  }

  // ---------- what this phone should do now ----------
  const T = (v, id) => v.teams.find(t => t.id === id);
  const inFinal = (v, t) => !v.sudden || v.sudden.alive.includes(t.id);
  function undecided(v) {
    const a = v.teams[v.turn];
    return v.teams.filter(t => t !== a && inFinal(v, t) && t.tokens >= v.challengeCost && !v.passed.includes(t.id) && !v.challenges.some(c => c.team === t.id));
  }
  const pendingVote = v => v.teams.filter(t => t.id !== v.result.by && !(t.id in v.result.votes));
  const pendingTie = v => v.tied.filter(id => !v.challenges.find(c => c.team === id).answered).map(id => T(v, id));

  // ---------- screens ----------
  const btn = (a, label, cls = '', extra = '') => `<button type="button" data-a="${a}" class="${cls}" ${extra}>${label}</button>`;
  const field = (id, label, extra = '') => `<label>${label}<input id="${id}" data-u="${id}" value="${esc(ui[id])}" autocomplete="off" autocapitalize="off" spellcheck="false" ${extra}></label>`;
  const spine = (s, cls = '') => `<div class="spine ${cls}" style="--d:${decade(s.year)}"><div class="y">${s.year}</div><div><b>${esc(s.title)}</b><span>${esc(s.artist)}</span></div></div>`;
  const color = t => `--c:${COLORS[t.color]}`;
  const who = (v, t) => v.teams.filter(x => x.mine).length > 1 && t.mine ? `<h2>${esc(t.name)}</h2><p class="soft small">Pass the phone to ${esc(t.name)}.</p>` : `<h2>${esc(t.name)}</h2>`;

  function home() {
    const g = store.get('game');
    return `<div class="home" style="display:grid;gap:18px;text-align:center"><h1>Song Game<br>Special<br>Edition</h1><div class="disc spin"></div></div>
    ${g ? `<div class="panel"><p>You have a saved game in room <b>${esc(g.code)}</b>.</p><div class="row">${btn('resume', 'Continue it', 'main')}${btn('forget', 'Delete it')}</div></div>` : ''}
    ${btn('host', 'Host a game', g ? '' : 'main')}
    <div class="panel">${field('code', 'Room code', 'maxlength="4" style="text-transform:uppercase;letter-spacing:.2em" placeholder="ABCD"')}${btn('join', 'Join a game')}</div>
    ${btn('songs', 'Song list', 'quiet')}`;
  }

  function songs() {
    const r = E.parseSongs(app.listText), notReady = r.songs.filter(s => !M.source(s)).length, sets = countSets(allSongs());
    return `<div class="top">${btn('back', 'Back', 'quiet')}<span>${plural(allSongs().length, 'song')} ready to play</span></div>
    <h2>Song list</h2>
    <p>${sets.map(([name, n]) => `${esc(name)}: ${n}`).join(', ')}</p>
    <p class="soft">In Spotify, tap Share on a song, copy the link and add it here. The year should be the one the song first came out, not a remaster.</p>
    <div class="panel"><h3>Add one song</h3>${field('nArtist', 'Artist')}${field('nTitle', 'Title')}
      <div class="row">${field('nYear', 'Year', 'inputmode="numeric" maxlength="4"')}${field('nSrc', 'Spotify link')}</div>${field('nSet', 'Music set (optional)', 'list="sets" placeholder="My songs"')}<datalist id="sets">${sets.map(([name]) => `<option value="${esc(name)}">`).join('')}</datalist>${btn('addSong', 'Add song')}</div>
    <label>Songs you added, one per line: year | artist | title | link<textarea id="list" spellcheck="false" autocapitalize="off" placeholder="[Name of a set]&#10;1999 | Artist | Title | Spotify link">${esc(app.listText)}</textarea></label>
    ${notReady ? `<p class="small no">${plural(notReady, 'song')} you added ${notReady > 1 ? 'have' : 'has'} no Spotify link or music file yet.</p>` : ''}
    ${r.errors.length ? `<div class="panel"><h3 class="no">${plural(r.errors.length, 'line')} to fix</h3>${r.errors.slice(0, 8).map(e => `<p class="small">Line ${e.line}: ${esc(e.text)}</p>`).join('')}<p class="small soft">Each line needs a four-digit year, an artist and a title.</p></div>` : ''}
    ${btn('music', M.files.size ? `Add more music files (${M.files.size} chosen)` : 'Use music files from this phone')}
    <div class="row">${btn('import', 'Open a .txt or .csv file')}${btn('export', 'Save as .txt')}</div>`;
  }

  const countSets = list => [...list.reduce((m, s) => { s.sets.forEach(x => m.set(x, (m.get(x) || 0) + 1)); return m; }, new Map())];

  // The music sets that the host switches on and off.
  function setPicker(n, teams) {
    const every = allSongs(), counts = new Map(countSets(every.filter(inYears)));
    const row = (a, on, name, note, v = '') => btn(a, `<span class="tick" aria-hidden="true"></span><b>${esc(name)}</b><span>${note}</span>`, 'set', `aria-pressed="${on}" ${v}`);
    return `<div class="panel"><h2>Music sets</h2>${every.length ? `<p class="soft small">Tap a set to switch it on or off.</p>
      <div class="sets">${countSets(every).map(([name]) => row('set', !app.off.includes(name), name, plural(counts.get(name) || 0, 'song'), `data-v="${esc(name)}"`)).join('')}</div>
      ${row('recent', app.recent, `Only ${RECENT} and newer`, 'all sets')}
      <p><b>${plural(n, 'song')}</b> in this game.</p>` : '<p>No songs are ready yet. Add songs with Spotify links to the list.</p>'}
      ${every.length && n < teams * 12 ? '<p class="small soft">For a full game, aim for at least 12 songs per team.</p>' : ''}
      ${btn('songs', 'Add or edit songs')}</div>`;
  }

  function lobby(v) {
    const host = app.role === 'host', url = location.origin + location.pathname + '#' + app.code;
    const teams = v.teams.map((t, i) => `<li style="${color(t)}"><b>${esc(t.name)}</b>${(app.awayIds || []).includes(t.id) ? '<span class="small no">away</span>' : ''}
      ${host && i ? btn('up', '↑', '', `data-v="${t.id}" aria-label="Move ${esc(t.name)} up"`) : ''}${host || t.mine ? btn('remove', '✕', 'quiet', `data-v="${t.id}" aria-label="Remove ${esc(t.name)}"`) : ''}</li>`).join('');
    const n = host ? readySongs().length : 0;
    return `<div class="panel center"><p class="soft">Room code</p><div class="code">${esc(app.code)}</div>
      ${host ? (/^http/.test(location.protocol) ? `<div class="qr">${qr(url)}</div><p class="small soft">Scan the code, or open ${esc(location.host + location.pathname)} and type the room code.</p>` : '<p class="small soft">Other phones can join once the game is on a web address. On this phone you can still add every team and pass it around.</p>') : '<p class="soft">The host starts the game when everyone is in.</p>'}</div>
    <div class="panel"><h2>Teams</h2>${teams ? `<ul class="list">${teams}</ul><p class="small soft">Turns go from top to bottom, so use the order you are sitting in.</p>` : '<p class="soft">No teams yet.</p>'}
      ${field('name', v.teams.some(t => t.mine) ? 'Add another team on this phone' : 'Your team name', 'maxlength="18"')}${btn('addTeam', 'Add team', v.teams.some(t => t.mine) ? '' : 'main')}</div>
    ${musicPhone()}
    ${host ? `${setPicker(n, v.teams.length)}
      <div class="bar">${btn('start', 'Start the game', 'main', v.teams.length > 1 && n > v.teams.length ? '' : 'disabled')}</div>` : ''}
    ${btn('leave', host ? 'Close the room' : 'Leave', 'quiet')}`;
  }

  const playForThem = () => btn('playHere', `Play for ${esc(app.sound.owner)} on this phone`);
  const hideTitle = () => `<details id="hideTitle" ${ui.hideTitle ? 'open' : ''}><summary>Hide the title on this phone</summary><div style="display:grid;gap:10px">
    <p><b>Samsung:</b> open Settings, search for "Live notifications" and turn off "Media player".</p>
    <p><b>Other Android phones:</b> in the browser menu, tap "Add to Home screen" and open the game from there. It then covers the top bar.</p>
    <p><b>iPhone:</b> after the song starts, swipe from right to left across the black island at the top. It comes back after a few minutes.</p></div></details>`;

  // Where Spotify songs are played from.
  function musicPhone() {
    const s = app.sound;
    return `<div class="panel"><h2>Music phone</h2><p>${s.here ? 'Spotify songs play on this phone.' : `Spotify songs play on ${s.team ? esc(s.owner) + "'s phone" : s.owner}.`}</p>
    ${s.here && s.team ? `<p><b>The title can show at the top of this phone.</b> To keep it secret, leave this phone face down and use another one for ${esc(s.owner)}: open the room there and tap "Play for ${esc(s.owner)} on this phone".</p>` : ''}
    ${s.here ? hideTitle() : `${s.team ? playForThem() : ''}${btn('musicHere', 'Play the music on this phone')}`}</div>`;
  }

  let qrCache = {};
  function qr(url) {
    if (qrCache.url !== url) { const q = qrcode(0, 'M'); q.addData(url); q.make(); qrCache = { url, svg: q.createSvgTag({ scalable: true, margin: 0 }) }; }
    return qrCache.svg;
  }

  const strip = v => `<div class="teams">${v.teams.map((t, i) => `<div class="team ${i === v.turn && v.phase !== 'over' ? 'on' : ''} ${inFinal(v, t) ? '' : 'out'}" style="${color(t)}"><b>${esc(t.name)}</b>
    <span><span class="n">${t.timeline.length}</span><span class="soft small"> of ${v.target}</span></span><span class="tok">${t.tokens}</span>${(app.awayIds || []).includes(t.id) ? '<span class="small">away</span>' : ''}</div>`).join('')}</div>`;

  // Cards with the gaps between them. pick: name of the ui value that a tap fills in.
  function line(v, cards, { pick, marks = {}, blocked = [] } = {}) {
    let h = '';
    for (let i = 0; i <= cards.length; i++) {
      (marks[i] || []).forEach(m => { h += `<div class="mark" style="${color(m.team)}">${m.text}</div>`; });
      if (pick && !blocked.includes(i)) {
        const label = !cards.length ? 'Here' : i === 0 ? `Before ${cards[0].year}` : i === cards.length ? `After ${cards[i - 1].year}` : cards[i - 1].year === cards[i].year ? `In ${cards[i].year}` : `Between ${cards[i - 1].year} and ${cards[i].year}`;
        h += btn('slot', ui[pick] === i ? `${label} ✓` : label, `slot ${ui[pick] === i ? 'sel' : ''}`, `data-v="${i}" data-pick="${pick}" aria-pressed="${ui[pick] === i}"`);
      }
      if (i < cards.length) h += spine(cards[i]);
    }
    return `<div class="line">${h}</div>`;
  }

  function music(v) {
    const host = app.role === 'host', a = v.teams[v.turn], may = host || a.mine, s = app.sound;
    let ctl = '';
    if (s.byHand && s.here) {
      const key = v.round + '.' + v.turn + '.' + v.left, opened = app.opened === key;
      if (app.count) return `<div class="count">${app.count}</div><h2 class="center">Turn this phone over</h2>`;
      ctl = `${btn('spotify', opened ? 'Play it again in Spotify' : 'Play in Spotify', opened ? '' : 'main', `data-v="${key}"`)}<p class="small soft center">You get 3 seconds to turn this phone face down. The title shows on it while the song plays.</p>
      ${opened ? `<p class="small center">Nothing happened? <a href="${esc(s.link)}" target="_blank" rel="noopener">Open the song directly</a></p>` : ''}`;
    } else if (s.byHand) ctl = `<p class="soft center">${s.lost ? 'The music phone has lost its connection. The host can choose another one.' : `The song plays from ${s.team ? esc(s.owner) + "'s phone" : s.owner}.`}</p>${s.team ? playForThem() : ''}`;
    else if (may) ctl = `<div class="row">${btn('restart', 'From start')}${btn('toggle', s.playing ? 'Pause' : 'Play', s.playing ? '' : 'main')}${btn('forward', '+20 s')}</div>`;
    return `<div class="disc ${s.playing ? 'spin' : ''}" role="img" aria-label="Hidden song, ${s.playing ? 'playing' : 'paused'}"></div>${ctl}`;
  }

  function place(v) {
    const a = v.teams[v.turn];
    if (!a.mine) return `${music(v)}<h2 class="center">${esc(a.name)} is listening</h2><p class="soft center">You can challenge after they place the card.</p>${line(v, a.timeline)}${others(v)}`;
    return `${who(v, a)}${music(v)}<h3>Where does this song go?</h3>${line(v, a.timeline, { pick: 'slot' })}
    <div class="panel"><h3>Get 2 of 3 right for a token</h3>${field('artist', 'Artist')}${field('title', 'Title')}${field('year', 'Exact year', 'inputmode="numeric" maxlength="4"')}
    <p class="small soft">You only get the token if the card is also in the right place.${a.tokens >= v.maxTokens ? ` You already have ${v.maxTokens} tokens, which is the limit.` : ''}</p></div>
    <div class="bar">${btn('place', 'Lock in', 'main', ui.slot == null || ui.wait ? 'disabled' : '')}
    ${a.tokens >= v.buyCost ? btn('buy', ui.sure === 'buy' ? `Tap again to spend ${v.buyCost} tokens` : `Buy this card for ${v.buyCost} tokens`, 'quiet') : ''}</div>`;
  }

  function marksOf(v) {
    const m = {}, a = v.teams[v.turn];
    m[v.play.slot] = [{ team: a, text: `${esc(a.name)} placed it here` }];
    v.challenges.forEach(c => (m[c.slot] ||= []).push({ team: T(v, c.team), text: `${esc(T(v, c.team).name)} challenges here` }));
    return m;
  }

  function challenge(v) {
    const a = v.teams[v.turn], wait = undecided(v), me = wait.find(t => t.mine), host = app.role === 'host';
    const canReveal = host || (a.mine && !wait.length);
    const head = me ? `${who(v, me)}<p>Is ${esc(a.name)} wrong? Choose another spot to challenge for ${plural(v.challengeCost, 'token')}.</p>`
      : `<h2 class="center">${wait.length ? 'Waiting for challenges' : 'Everyone has decided'}</h2>${wait.length ? `<p class="soft center">Still thinking: ${wait.map(t => esc(t.name)).join(', ')}</p>` : ''}`;
    return `${music(v)}${head}${line(v, a.timeline, { pick: me ? 'chal' : null, marks: marksOf(v), blocked: [v.play.slot] })}
    <div class="bar">${me ? `<div class="row">${btn('pass', 'No challenge', '', `data-v="${me.id}"`)}${btn('challenge', 'Challenge', 'main', `data-v="${me.id}" ${ui.chal == null || ui.wait ? 'disabled' : ''}`)}</div>` : ''}
    ${canReveal ? btn('reveal', wait.length ? 'Reveal without waiting' : 'Reveal the song', me || wait.length ? 'quiet' : 'main') : wait.length || me ? '' : `<p class="soft center">${esc(a.name)} or the host reveals the song.</p>`}</div>`;
  }

  function tiebreak(v) {
    const wait = pendingTie(v), me = wait.find(t => t.mine), host = app.role === 'host', a = v.teams[v.turn];
    return `${music(v)}<div class="panel"><h2>Same spot</h2><p>${v.tied.map(id => esc(T(v, id).name)).join(' and ')} chose the same spot. The closest year wins, and the first challenger wins a tie.</p>
    ${me ? `<h3>${esc(me.name)}, which year?</h3>${field('tie', 'Year', 'inputmode="numeric" maxlength="4"')}${btn('tieYear', 'Lock in year', 'main', `data-v="${me.id}"`)}` : wait.length ? `<p class="soft">Waiting for ${wait.map(t => esc(t.name)).join(', ')}</p>` : ''}</div>
    ${line(v, a.timeline, { marks: marksOf(v) })}
    ${host || (a.mine && !wait.length) ? `<div class="bar">${btn('reveal', wait.length ? 'Reveal without waiting' : 'Reveal the song', wait.length ? 'quiet' : 'main')}</div>` : ''}`;
  }

  function reveal(v, fresh) {
    const r = v.result, a = T(v, r.by), w = r.winner && T(v, r.winner), host = app.role === 'host';
    const said = { placed: `${esc(a.name)} placed it right and keeps the card.`, bought: `${esc(a.name)} bought the card.`, challenge: `${w && esc(w.name)} challenged and wins the card.`, closest: `${w && esc(w.name)} had the best challenge and wins the card.` }[r.how]
      || 'Nobody was right. The song goes to the back of the queue.';
    const sign = { yes: '<span class="ok">Right</span>', no: '<span class="no">Wrong</span>', vote: '<span>Close</span>' };
    let answer = '';
    if (r.guess) {
      const rows = [['artist', 'Artist'], ['title', 'Title'], ['year', 'Year']].map(([k, l]) => `<div><span>${l}: ${r.guess[k] ? esc(r.guess[k]) : 'no answer'}</span><span>${r.guess[k] ? sign[r.checks[k]] : ''}</span></div>`).join('');
      const end = r.token ? `<p class="ok"><b>+1 token for ${esc(a.name)}</b></p>` : r.votes ? '' : `<p class="soft">${!r.right ? 'No token, because the card was in the wrong place.' : r.full ? `No token, because ${esc(a.name)} already has ${v.maxTokens}.` : r.voted ? 'No token. The answer was voted invalid.' : 'No token this time.'}</p>`;
      answer = `<div class="panel"><h3>${esc(a.name)}'s answer</h3><div class="checks">${rows}</div>${r.voted ? `<p class="small soft">Vote: ${r.voted.yes} valid, ${r.voted.no} invalid</p>` : ''}${end}${r.votes ? voteBox(v, host) : ''}</div>`;
    }
    const ties = r.challenges.filter(c => c.year != null).map(c => `${esc(T(v, c.team).name)} said ${c.year}`).join(', ');
    const cards = w ? w.timeline : r.line;
    const nextBtn = r.votes ? '' : host || a.mine ? btn('next', 'Next turn', 'main') : `<p class="soft center">${esc(a.name)} or the host starts the next turn.</p>`;
    return `<div class="sleeve ${fresh ? 'flip' : ''}" style="--d:${decade(r.song.year)}"><div class="y">${r.song.year}</div><b>${esc(r.song.title)}</b><span>${esc(r.song.artist)}</span></div>
    <p class="center"><b>${said}</b>${ties ? `<br><span class="soft small">${ties}.</span>` : ''}</p>${answer}
    <h3>${esc((w || a).name)}'s timeline</h3>${line(v, cards)}${nextBtn ? `<div class="bar">${nextBtn}</div>` : ''}`;
  }

  function voteBox(v, host) {
    const wait = pendingVote(v), me = wait.find(t => t.mine), a = T(v, v.result.by);
    return `<h3>Vote: is the answer close enough?</h3>${me ? `<p class="small soft">${esc(me.name)} votes. ${esc(a.name)} gets a token if the answer is valid.</p><div class="row">${btn('vote', 'Valid', 'main', `data-v="${me.id}" data-ok="1"`)}${btn('vote', 'Invalid', '', `data-v="${me.id}"`)}</div>`
      : `<p class="soft">Waiting for ${wait.map(t => esc(t.name)).join(', ')}</p>`}${host ? btn('closeVote', 'End the vote now', 'quiet') : ''}`;
  }

  function over(v) {
    const names = v.winner.map(id => esc(T(v, id).name));
    return `<div class="center" style="display:grid;gap:14px"><div class="disc spin"></div><h1>${names.join(' and ')} ${names.length > 1 ? 'win' : 'wins'}</h1>${v.outOfSongs ? '<p class="soft">The songs ran out, so the most cards wins.</p>' : ''}</div>
    ${v.winner.map(id => `<h3>${esc(T(v, id).name)}'s timeline</h3>${line(v, T(v, id).timeline)}`).join('')}
    ${app.role === 'host' ? `<div class="bar">${btn('again', 'Play again with the same teams', 'main')}</div>` : ''}${btn('leave', 'Leave', 'quiet')}`;
  }

  const others = v => `<details ${ui.showAll ? 'open' : ''} id="allLines"><summary>All timelines</summary>${v.teams.map(t => `<h3 style="margin:14px 0 6px">${esc(t.name)}</h3>${line(v, t.timeline)}`).join('')}</details>`;

  function hostMenu(v) {
    const a = v.teams.filter(t => !t.mine);
    return `<details id="hostMenu" ${ui.menu ? 'open' : ''}><summary>Host menu</summary><div class="panel">
      <div class="row">${btn('undo', 'Undo last move', '', app.history.length ? '' : 'disabled')}${v.phase !== 'reveal' && v.phase !== 'over' ? btn('skip', 'Skip this song') : ''}</div>
      ${btn('music', 'Choose music files again')}${app.sound.here ? '' : btn('musicHere', 'Play the music on this phone')}
      ${a.map(t => btn('takeOver', `Play for ${esc(t.name)} on this phone`, '', `data-v="${t.id}"`)).join('')}
      ${btn('endGame', ui.sure === 'end' ? 'Tap again to end the game' : 'End the game', 'quiet')}</div></details>`;
  }

  function room(fresh) {
    if (app.role === 'guest' && !app.view)
      return `<div class="center" style="display:grid;gap:16px"><div class="disc spin"></div><h2>${app.status === 'missing' ? 'Room not found' : 'Connecting'}</h2>
      <p class="soft">${app.status === 'missing' ? `No open room has the code ${esc(app.code)}. Check the code and that the host's screen is on.` : 'If this takes long, put both phones on the same Wi-Fi.'}</p>${btn('leave', 'Back')}</div>`;
    const v = app.view, on = app.online;
    const top = `<div class="top"><span><span class="dot ${on ? '' : 'off'}"></span>${on ? 'Room ' + esc(app.code) : app.role === 'host' ? 'Offline, this phone only' : 'Reconnecting'}</span>${v.phase === 'lobby' ? '' : `<span>${v.sudden ? 'Final' : 'Round ' + v.round}, ${plural(v.left, 'song')} left</span>`}</div>`;
    if (v.phase === 'lobby') return top + lobby(v);
    const body = { place, challenge, tiebreak, reveal, over }[v.phase](v, fresh);
    return `${top}${strip(v)}${v.sudden && v.phase !== 'over' ? '<p class="center"><b>Final: the teams at the top keep playing until one misses.</b></p>' : ''}${body}${v.phase === 'over' || (v.phase === 'place' && !v.teams[v.turn].mine) ? '' : others(v)}${app.role === 'host' && v.phase !== 'over' ? hostMenu(v) : ''}`;
  }

  function render() {
    const v = app.view, key = app.screen + (v ? [v.phase, v.round, v.turn, v.left].join() : ''), fresh = key !== lastKey;
    if (fresh) {
      lastKey = key;
      ui = { code: ui.code, name: ui.name, menu: false };
      if (v && app.screen === 'room') {
        if (v.phase === 'place' && v.teams[v.turn].mine && navigator.vibrate) navigator.vibrate(120);
        if (v.phase === 'over') confetti();
      }
    }
    const f = document.activeElement, keep = f && f.id && f.closest('#app') ? { id: f.id, a: f.selectionStart, b: f.selectionEnd } : null;
    const list = $('#list'), sc = list ? list.scrollTop : 0;
    if (list && app.screen === 'songs') app.listText = list.value;
    const scroll = $('.teams')?.scrollLeft || 0;
    $('#app').innerHTML = { home, songs, room }[app.screen](fresh);
    if ($('#list')) $('#list').scrollTop = sc;
    if ($('.teams')) $('.teams').scrollLeft = scroll;
    if (keep) { const e = document.getElementById(keep.id); if (e) { e.focus({ preventScroll: true }); try { e.setSelectionRange(keep.a, keep.b); } catch { /* not a text field */ } } }
    if (fresh) scrollTo(0, 0);
  }

  // ---------- taps ----------
  const setList = t => { app.listText = t; store.set('songs', t); const l = $('#list'); if (l) l.value = t; };
  const sure = (what, go) => { if (ui.sure === what) { ui.sure = null; go(); } else { ui.sure = what; render(); } };
  const lockIn = m => { ui.wait = true; move(m); ui.wait = app.role === 'guest' && ui.wait; render(); };
  const enter = code => { code = String(code || '').toUpperCase().replace(/[^A-Z]/g, ''); if (code.length !== 4) return toast('The room code has 4 letters.'); joinRoom(code); };
  const mineNow = () => app.view.teams[app.view.turn].id;

  const actions = {
    host: () => { if (store.get('game')) sure('host', () => openRoom(false)); else openRoom(false); if (ui.sure === 'host') toast('This replaces your saved game. Tap again to continue.'); },
    resume: () => openRoom(true),
    forget: () => { store.del('game'); render(); },
    join: () => enter(ui.code),
    leave: () => leave(),
    songs: () => { app.back = app.screen; app.screen = 'songs'; render(); },
    back: () => { app.screen = app.back || 'home'; if (app.role === 'host') publish(); else render(); },
    music: () => $('#pickMusic').click(),
    import: () => $('#pickList').click(),
    export: () => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([app.listText], { type: 'text/plain' })); a.download = 'songs.txt'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); },
    addSong: () => {
      const s = { year: ui.nYear, artist: ui.nArtist, title: ui.nTitle, src: ui.nSrc }, l = E.formatSong(s), set = E.clean(ui.nSet || '').replace(/[[\]]/g, '');
      if (!E.parseSongs(l).songs.length) return toast('Write an artist, a title and a four-digit year.');
      setList(E.addToList(app.listText, set ? [`[${set}]`, l] : [l])); ui.nYear = ui.nArtist = ui.nTitle = ui.nSrc = ''; toast('Song added.'); render();
    },
    addTeam: () => { const n = ui.name; if (!E.clean(n)) return toast('Write a team name first.'); ui.name = ''; move({ type: 'addTeam', name: n }); },
    remove: d => move({ type: 'removeTeam', team: d.v }),
    up: d => move({ type: 'moveTeam', team: d.v, dir: -1 }),
    set: d => { app.off = app.off.includes(d.v) ? app.off.filter(x => x !== d.v) : [...app.off, d.v]; store.set('off', app.off); render(); },
    recent: () => { app.recent = !app.recent; store.set('recent', app.recent); render(); },
    start: () => move({ type: 'start', songs: readySongs() }),
    slot: d => { ui[d.pick] = +d.v; render(); },
    musicHere: () => { if (app.role === 'host') { app.musicDev = device; publish(); } else app.net.send({ t: 'music' }); },
    playHere: () => { if (app.role === 'host') playHere(device); else app.net.send({ t: 'playHere' }); },
    spotify: d => {
      // Counts down first, then opens the Spotify app. The browser still accepts this as part of the tap.
      const s = { ...app.sound }, android = /Android/i.test(navigator.userAgent);
      app.count = 3; render();
      const tick = setInterval(() => {
        app.count--;
        if (app.count > 0) return render();
        clearInterval(tick); app.opened = d.v; render();
        if (!s.track) return;
        else location.href = android ? `intent://open.spotify.com/track/${s.track}#Intent;scheme=https;package=com.spotify.music;end` : `spotify:track:${s.track}`;
      }, 1000);
    },
    toggle: () => sound('toggle'), restart: () => sound('restart'), forward: () => sound('forward'),
    place: () => lockIn({ type: 'place', team: mineNow(), slot: ui.slot, artist: ui.artist, title: ui.title, year: ui.year }),
    buy: () => sure('buy', () => move({ type: 'buy', team: mineNow() })),
    challenge: d => { const slot = ui.chal; ui.chal = null; lockIn({ type: 'challenge', team: d.v, slot }); },
    pass: d => { ui.chal = null; move({ type: 'pass', team: d.v }); },
    tieYear: d => { const y = ui.tie; ui.tie = ''; move({ type: 'tieYear', team: d.v, year: y }); },
    vote: d => move({ type: 'vote', team: d.v, valid: !!d.ok }),
    closeVote: () => move({ type: 'closeVote' }),
    reveal: () => move({ type: 'reveal' }),
    next: () => move({ type: 'next' }),
    skip: () => move({ type: 'skipSong' }),
    takeOver: d => move({ type: 'takeOver', team: d.v, device }),
    undo: () => {
      const old = app.history.pop(); if (!old) return;
      const cur = JSON.stringify(app.state.current); app.state = JSON.parse(old);
      if (JSON.stringify(app.state.current) !== cur) cue();
      lastKey = ''; publish();
    },
    endGame: () => sure('end', () => actions.again()),
    again: () => {
      const s = E.newGame(CFG); s.nextId = app.state.nextId;
      s.teams = app.state.teams.map(t => ({ ...t, timeline: [], tokens: s.startTokens }));
      app.state = s; app.history = []; M.stop(); publish();
    }
  };

  document.addEventListener('click', e => { const b = e.target.closest('[data-a]'); if (b && !b.disabled) actions[b.dataset.a](b.dataset); });
  document.addEventListener('input', e => { if (e.target.dataset.u) ui[e.target.dataset.u] = e.target.value; if (e.target.id === 'list') { app.listText = e.target.value; store.set('songs', app.listText); } });
  document.addEventListener('change', e => { if (e.target.id === 'list') render(); });
  document.addEventListener('keydown', e => {
    if (e.key !== 'Enter') return;
    const a = { code: 'join', name: 'addTeam', tie: 'tieYear' }[e.target.id];
    if (a) { e.preventDefault(); document.querySelector(`[data-a="${a}"]`)?.click(); }
  });
  document.addEventListener('toggle', e => { if (e.target.id === 'hostMenu') ui.menu = e.target.open; if (e.target.id === 'hideTitle') ui.hideTitle = e.target.open; if (e.target.id === 'allLines') ui.showAll = e.target.open; }, true);

  $('#pickMusic').addEventListener('change', async e => {
    const list = [...e.target.files]; e.target.value = '';
    if (!list.length) return;
    toast('Reading your music files.');
    const r = await M.addFiles(list, app.builtIn + '\n' + app.listText);
    if (r.lines.length) setList(E.addToList(app.listText, r.lines));
    toast(r.missing ? `${plural(list.length, 'file')} added. ${r.missing} need a year or artist in the song list.` : `${plural(list.length, 'file')} added.`);
    if (app.state && app.state.current && !M.loaded && !['reveal', 'over', 'lobby'].includes(app.state.phase)) cue();
    if (app.role === 'host') publish(); else render();
  });
  $('#pickList').addEventListener('change', async e => {
    const f = e.target.files[0]; e.target.value = '';
    if (!f) return;
    let t = await f.text();
    const csv = E.parseCsv(t);
    if (csv.length) t = csv.map(E.formatSong).join('\n');
    const n = csv.length || E.parseSongs(t).songs.length;
    if (!n) return toast('No songs were found in that file.');
    // Adds the new songs and keeps the ones already there.
    const have = new Set(E.parseSongs(app.listText).songs.map(s => E.formatSong({ ...s, src: '' })));
    const fresh = t.split(/\r?\n/).filter(l => { const s = E.parseSongs(l).songs[0]; return !s || !have.has(E.formatSong({ ...s, src: '' })); });
    setList(E.addToList(app.listText, fresh));
    toast(`${plural(n, 'song')} read from the file.`); render();
  });

  addEventListener('hashchange', () => { const c = location.hash.slice(1); if (/^[A-Za-z]{4}$/.test(c) && !app.role) enter(c); });
  addEventListener('pagehide', save);

  async function boot() {
    // Always takes the newest built-in list. Without a connection, the last one still works.
    const text = await fetch('songs.txt', { cache: 'no-cache' }).then(r => r.ok ? r.text() : '').catch(() => '');
    if (text) { app.builtIn = text; store.set('builtin', text); }
    const c = location.hash.slice(1);
    if (/^[A-Za-z]{4}$/.test(c)) enter(c); else render();
  }
  boot();
})();
