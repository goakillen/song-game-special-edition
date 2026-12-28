// The rules of the game. No screen, sound or network code lives here.
(function (root) {
  'use strict';

  const clean = s => String(s ?? '').replace(/\s+/g, ' ').trim();

  // Lower case, no accents, no "(Remastered 2009)" or "feat. X", đ -> dj.
  function norm(s) {
    return clean(s).toLowerCase()
      .replace(/đ/g, 'dj').replace(/ø/g, 'o').replace(/æ/g, 'ae').replace(/ß/g, 'ss').replace(/ł/g, 'l')
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .replace(/[([][^)\]]*[)\]]/g, ' ')
      .replace(/\s(feat|ft|featuring)\.?\s.*$/, ' ')
      .replace(/\s-\s.*(remaster|version|edit|mix|live|mono|stereo).*$/, ' ')
      .replace(/&/g, ' and ').replace(/['’`]/g, '')
      .replace(/[^\p{L}\p{N}]+/gu, ' ').replace(/^(the|a|an) /, '').trim();
  }

  function distance(a, b) {
    let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
      const row = [i];
      for (let j = 1; j <= b.length; j++)
        row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = row;
    }
    return prev[b.length];
  }

  // 'yes': the same apart from capitals, accents and punctuation. 'vote': close enough
  // to be a spelling mistake, so the other teams decide. 'no': something else, or empty.
  function judge(guess, answer) {
    const loose = s => (norm(s) || clean(s).toLowerCase()).replace(/dj/g, 'd').replace(/ /g, '');
    const g = loose(guess), a = loose(answer);
    if (!g || !a) return 'no';
    if (g === a) return 'yes';
    if (g.length > 2 && a.length > 2 && (a.includes(g) || g.includes(a))) return 'vote';
    return distance(g, a) <= Math.max(g.length, a.length) / 2 ? 'vote' : 'no';
  }

  // One artist of a duo is enough ("Queen" for "Queen & David Bowie").
  function judgeArtist(guess, answer) {
    const parts = clean(answer).split(/\s*(?:,|&|\/|\+|\bfeat\.?|\bft\.?|\bfeaturing\b|\bx\b|\band\b|\bi\b)\s*/i)
      .filter(p => norm(p).length > 1);
    const all = [answer, ...parts].map(p => judge(guess, p));
    return all.includes('yes') ? 'yes' : all.includes('vote') ? 'vote' : 'no';
  }

  const fits = (timeline, slot, year) =>
    (slot === 0 || timeline[slot - 1].year <= year) &&
    (slot === timeline.length || year <= timeline[slot].year);

  function correctSlot(timeline, year) {
    let i = 0;
    while (i < timeline.length && timeline[i].year <= year) i++;
    return i;
  }

  function shuffle(list, rnd) {
    const a = list.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(rnd() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  function newGame(opts = {}) {
    return {
      phase: 'lobby', teams: [], queue: [], current: null, turn: 0, round: 1, nextId: 1,
      play: null, challenges: [], passed: [], result: null, sudden: null, winner: null,
      target: opts.target ?? 10, startTokens: opts.startTokens ?? 3,
      maxTokens: opts.maxTokens ?? 5, buyCost: opts.buyCost ?? 3, challengeCost: opts.challengeCost ?? 1
    };
  }

  const fail = msg => { throw new Error(msg); };
  const need = (ok, msg) => { if (!ok) fail(msg); };
  const teamOf = (s, id) => s.teams.find(t => t.id === id) || fail('That team is not in the game.');
  const active = s => s.teams[s.turn];
  const mayPlay = (s, t) => !s.sudden || s.sudden.alive.includes(t.id);

  function insert(team, song) {
    team.timeline.splice(correctSlot(team.timeline, song.year), 0, song);
  }

  function draw(s) {
    s.play = null; s.challenges = []; s.passed = []; s.result = null;
    s.current = s.queue.shift() || null;
    s.phase = s.current ? 'place' : 'over';
    if (!s.current) {
      const pool = s.sudden ? s.teams.filter(t => mayPlay(s, t)) : s.teams;
      const best = Math.max(...pool.map(t => t.timeline.length));
      s.winner = pool.filter(t => t.timeline.length === best).map(t => t.id);
      s.outOfSongs = true;
    }
  }

  // A missed song goes to a random place in the last third of the queue.
  function putBack(s, song, rnd) {
    const from = Math.ceil(s.queue.length * 2 / 3);
    s.queue.splice(from + Math.floor(rnd() * (s.queue.length - from + 1)), 0, song);
  }

  function finishRound(s) {
    if (s.sudden) {
      const kept = s.sudden.alive.filter(id => s.sudden.hit.includes(id));
      if (kept.length) s.sudden.alive = kept;   // everyone missed: all stay in
      s.sudden.hit = [];
    } else {
      const there = s.teams.filter(t => t.timeline.length >= s.target).map(t => t.id);
      if (!there.length) return;
      s.sudden = { alive: there, hit: [] };
    }
    if (s.sudden.alive.length === 1) { s.phase = 'over'; s.winner = s.sudden.alive.slice(); }
  }

  function nextTurn(s) {
    do {
      s.turn++;
      if (s.turn >= s.teams.length) {
        s.turn = 0; s.round++;
        finishRound(s);
        if (s.phase === 'over') return;
      }
    } while (!mayPlay(s, active(s)));
    draw(s);
  }

  function sharedSlots(s) {
    const n = {};
    s.challenges.forEach(c => { n[c.slot] = (n[c.slot] || 0) + 1; });
    return s.challenges.filter(c => n[c.slot] > 1);
  }

  function giveToken(s, r) {
    const t = teamOf(s, r.by);
    r.token = true;
    t.tokens = Math.min(s.maxTokens, t.tokens + 1);
  }

  // The majority decides, and a tie counts as valid. Nobody voting means no token.
  function countVotes(s) {
    const r = s.result, v = Object.values(r.votes), yes = v.filter(Boolean).length;
    r.voted = { yes, no: v.length - yes };
    r.votes = null;
    if (v.length && yes * 2 >= v.length) giveToken(s, r);
  }

  function reveal(s, rnd) {
    const song = s.current, a = active(s), p = s.play;
    const r = { song, by: a.id, bought: !!p.bought, slot: p.slot, line: a.timeline.slice(), right: false, winner: null, how: null };
    r.checks = p.bought ? null : {
      artist: judgeArtist(p.artist, song.artist), title: judge(p.title, song.title), year: p.year === song.year ? 'yes' : 'no'
    };
    r.guess = p.bought ? null : { artist: p.artist, title: p.title, year: p.year };
    r.right = r.bought || fits(a.timeline, p.slot, song.year);
    // The token needs a correct placement and 2 of 3. At the limit there is nothing to win.
    r.token = false; r.votes = null; r.full = a.tokens >= s.maxTokens;
    if (r.checks && r.right && !r.full) {
      const count = x => Object.values(r.checks).filter(v => v === x).length;
      if (count('yes') >= 2) giveToken(s, r);
      else if (count('yes') + count('vote') >= 2) r.votes = {};
    }
    if (r.right) { r.winner = a.id; r.how = r.bought ? 'bought' : 'placed'; }
    else {
      const hits = s.challenges.filter(c => fits(a.timeline, c.slot, song.year));
      // Closest year first; an equal distance goes to whoever challenged first.
      const off = c => c.year == null ? Infinity : Math.abs(c.year - song.year);
      hits.sort((x, y) => (off(x) === off(y) ? x.order - y.order : off(x) - off(y)));
      if (hits.length) { r.winner = hits[0].team; r.how = hits.length > 1 ? 'closest' : 'challenge'; }
    }
    r.challenges = s.challenges.map(c => ({ ...c }));
    if (r.winner) insert(teamOf(s, r.winner), song); else putBack(s, song, rnd);
    if (s.sudden && r.right) s.sudden.hit.push(a.id);
    s.result = r; s.phase = 'reveal';
  }

  const toYear = v => { const n = parseInt(v, 10); return n >= 1000 && n <= 2999 ? n : null; };
  const text = v => clean(v).slice(0, 120);

  // Every move goes through here. It throws an Error with a readable message if the move is not allowed.
  function act(s, m, rnd = Math.random) {
    switch (m.type) {
      case 'addTeam': {
        need(s.phase === 'lobby', 'The game has already started.');
        const name = text(m.name).slice(0, 18);
        need(name, 'Write a team name first.');
        need(s.teams.length < 10, 'The room is full. The limit is 10 teams.');
        need(!s.teams.some(t => t.name.toLowerCase() === name.toLowerCase()), 'That name is taken.');
        const used = s.teams.map(t => t.color);
        s.teams.push({ id: 't' + s.nextId++, name, device: m.device, tokens: s.startTokens, timeline: [],
          color: [...Array(10).keys()].find(i => !used.includes(i)) });
        break;
      }
      case 'removeTeam':
        need(s.phase === 'lobby', 'Teams can only be removed before the game starts.');
        s.teams = s.teams.filter(t => t.id !== m.team);
        break;
      case 'moveTeam': {
        need(s.phase === 'lobby', 'The order is fixed once the game starts.');
        const i = s.teams.indexOf(teamOf(s, m.team)), j = i + (m.dir < 0 ? -1 : 1);
        if (j >= 0 && j < s.teams.length) [s.teams[i], s.teams[j]] = [s.teams[j], s.teams[i]];
        break;
      }
      case 'start':
        need(s.phase === 'lobby', 'The game has already started.');
        need(s.teams.length >= 2, 'You need at least 2 teams.');
        need(m.songs.length > s.teams.length, 'Add more songs first.');
        s.queue = shuffle(m.songs, rnd);
        s.teams.forEach(t => { t.timeline = [s.queue.shift()]; t.tokens = s.startTokens; });
        s.turn = 0; s.round = 1;
        draw(s);
        break;
      case 'place': {
        need(s.phase === 'place' && active(s).id === m.team, 'It is not your turn to place a card.');
        need(Number.isInteger(m.slot) && m.slot >= 0 && m.slot <= active(s).timeline.length, 'Choose a spot in the timeline.');
        s.play = { slot: m.slot, artist: text(m.artist), title: text(m.title), year: toYear(m.year) };
        s.phase = 'challenge';
        break;
      }
      case 'buy':
        need(s.phase === 'place' && active(s).id === m.team, 'It is not your turn.');
        need(active(s).tokens >= s.buyCost, `You need ${s.buyCost} tokens to buy a card.`);
        active(s).tokens -= s.buyCost;
        s.play = { bought: true, slot: null };
        reveal(s, rnd);
        break;
      case 'challenge': {
        const t = teamOf(s, m.team);
        need(s.phase === 'challenge', 'Challenges are closed.');
        need(t.id !== active(s).id, 'You cannot challenge your own card.');
        need(mayPlay(s, t), 'Only the teams in the final can challenge now.');
        need(!s.challenges.some(c => c.team === t.id), 'You have already challenged.');
        need(t.tokens >= s.challengeCost, 'You have no tokens left.');
        need(Number.isInteger(m.slot) && m.slot >= 0 && m.slot <= active(s).timeline.length && m.slot !== s.play.slot, 'Choose a different spot.');
        t.tokens -= s.challengeCost;
        s.passed = s.passed.filter(id => id !== t.id);
        s.challenges.push({ team: t.id, slot: m.slot, year: null, order: s.challenges.length + 1 });
        break;
      }
      case 'pass': {
        const t = teamOf(s, m.team);
        need(s.phase === 'challenge' && t.id !== active(s).id, 'There is nothing to pass on.');
        if (!s.passed.includes(t.id) && !s.challenges.some(c => c.team === t.id)) s.passed.push(t.id);
        break;
      }
      case 'reveal':
        need(s.phase === 'challenge' || s.phase === 'tiebreak', 'There is no card to reveal.');
        if (s.phase === 'challenge' && sharedSlots(s).length) s.phase = 'tiebreak';
        else reveal(s, rnd);
        break;
      case 'tieYear': {
        need(s.phase === 'tiebreak', 'No year is needed now.');
        const c = sharedSlots(s).find(x => x.team === m.team);
        need(c, 'Your team is not in this tie.');
        need(c.year == null, 'Your year is already locked in.');
        need(toYear(m.year), 'Write a year with four digits.');
        c.year = toYear(m.year);
        break;
      }
      case 'vote': {
        const t = teamOf(s, m.team), r = s.result;
        need(s.phase === 'reveal' && r.votes, 'There is nothing to vote on.');
        need(t.id !== r.by, 'You cannot vote on your own answer.');
        r.votes[t.id] = !!m.valid;
        if (Object.keys(r.votes).length === s.teams.length - 1) countVotes(s);
        break;
      }
      case 'closeVote':
        need(s.phase === 'reveal' && s.result.votes, 'There is no open vote.');
        countVotes(s);
        break;
      case 'skipSong':
        need(['place', 'challenge', 'tiebreak'].includes(s.phase), 'There is no song to skip.');
        need(s.queue.length, 'There are no other songs left.');
        s.challenges.forEach(c => { teamOf(s, c.team).tokens += s.challengeCost; });
        { const old = s.current; draw(s); s.queue.push(old); }
        break;
      case 'next':
        need(s.phase === 'reveal', 'Reveal the card first.');
        need(!s.result.votes, 'Finish the vote first.');
        nextTurn(s);
        break;
      case 'takeOver':
        teamOf(s, m.team).device = m.device;
        break;
      default: fail('Unknown move.');
    }
    return s;
  }

  // What the phones may see. The hidden song never leaves the host before the reveal.
  function view(s, device) {
    const v = JSON.parse(JSON.stringify(s));
    const bare = x => ({ artist: x.artist, title: x.title, year: x.year });
    v.left = s.queue.length; delete v.queue;
    v.hasSong = !!s.current; delete v.current;
    if (v.play) v.play = { slot: v.play.slot, bought: !!v.play.bought };
    v.tied = s.phase === 'tiebreak' ? sharedSlots(s).map(c => c.team) : [];
    v.challenges = v.challenges.map(c => ({ team: c.team, slot: c.slot, order: c.order, answered: c.year != null }));
    v.teams.forEach(t => { t.mine = t.device === device; delete t.device; t.timeline = t.timeline.map(bare); });
    if (v.result) { v.result.song = bare(v.result.song); v.result.line = v.result.line.map(bare); }
    return v;
  }

  // ---- Song list ----
  // 1987 | Artist | Title | file name or Spotify link (optional)
  // Title - Artist (1987)
  const heading = line => (line.match(/^\[\s*(.+?)\s*\]$/) || [])[1];

  // Reads a song list. A line like [Latin] puts the songs below it in that set.
  function parseSongs(txt) {
    const songs = [], errors = [], seen = new Map();
    let set = '';
    String(txt).replace(/^\uFEFF/, '').split(/\r?\n/).forEach((raw, i) => {
      const line = raw.trim();
      if (!line || line.startsWith('#')) return;
      if (heading(line)) { set = clean(heading(line)); return; }
      let y, artist, title, src = '';
      if (line.includes('|')) {
        const p = line.split('|').map(clean);
        const k = p.findIndex(x => /^\d{4}$/.test(x));
        if (k === 0) [y, artist, title, src = ''] = p;
        else if (k === 2) [artist, title, y, src = ''] = p;
      } else {
        const m = line.match(/^(.+?)\s+[-–—]\s+(.+?)\s*[([](\d{4})[)\]]$/) || line.match(/^(.+?)\s+[-–—]\s+(.+?)\s*[,;]\s*(\d{4})$/);
        if (m) [, title, artist, y] = m;
      }
      const year = toYear(y);
      if (!year || !clean(artist) || !clean(title)) { errors.push({ line: i + 1, text: line }); return; }
      const key = norm(artist) + '|' + norm(title);
      const twin = key !== '|' && seen.get(key);
      if (twin) {
        // The same song under another heading belongs to both sets.
        if (set && !(twin.sets || []).includes(set)) twin.sets = [...(twin.sets || []), set];
        return;
      }
      const song = { year, artist: clean(artist), title: clean(title), src: clean(src), ...(set && { sets: [set] }) };
      seen.set(key, song);
      songs.push(song);
    });
    return { songs, errors };
  }

  // Adds lines to a song list. Songs under a [heading] join the set with that name.
  function addToList(text, lines) {
    const out = String(text || '').trimEnd().split(/\r?\n/).filter((l, i, all) => l || all.length > 1);
    let set = '';
    for (const raw of lines) {
      const line = raw.trim();
      if (!line) continue;
      if (heading(line)) { set = clean(heading(line)); continue; }
      let at = 0;
      if (set) {
        at = out.findIndex(l => norm(heading(l.trim()) || '') === norm(set) && heading(l.trim())) + 1;
        if (!at) at = out.push(...(out.length ? ['', `[${set}]`] : [`[${set}]`]));
      }
      let end = out.findIndex((l, i) => i >= at && heading(l.trim()));
      if (end < 0) end = out.length;
      while (end > at && !out[end - 1].trim()) end--;
      out.splice(end, 0, line);
    }
    return out.length ? out.join('\n') + '\n' : '';
  }

  // The built-in songs plus the ones added on this phone. An added line replaces the same built-in song.
  function allSongs(builtIn, own) {
    const key = s => norm(s.artist) + '|' + norm(s.title), list = parseSongs(builtIn).songs;
    const at = new Map(list.map((s, i) => [key(s), i]));
    for (const s of parseSongs(own).songs) {
      const i = key(s) === '|' ? undefined : at.get(key(s));
      if (i === undefined) list.push(s);
      else list[i] = { ...s, src: s.src || list[i].src, sets: [...new Set([...(list[i].sets || []), ...(s.sets || [])])] };
    }
    return list.map(s => ({ ...s, sets: s.sets && s.sets.length ? s.sets : ['My songs'] }));
  }

  // Reads a playlist saved by Exportify. The year is the album's, so it can be a later release.
  function parseCsv(txt) {
    const rows = [[]];
    let cell = '', quoted = false;
    const t = String(txt).replace(/^\uFEFF/, '') + '\n';
    for (let i = 0; i < t.length; i++) {
      const c = t[i];
      if (quoted) { if (c === '"') { if (t[i + 1] === '"') { cell += '"'; i++; } else quoted = false; } else cell += c; }
      else if (c === '"') quoted = true;
      else if (c === ',' || c === '\n') { rows[rows.length - 1].push(cell.trim()); cell = ''; if (c === '\n') rows.push([]); }
      else cell += c;
    }
    const head = rows[0].map(h => h.toLowerCase()), col = re => head.findIndex(h => re.test(h));
    const k = { src: col(/^(track|spotify) (uri|id)/), title: col(/^track name/), artist: col(/^artist name/), year: col(/release date/) };
    if (Object.values(k).includes(-1)) return [];
    return rows.slice(1).filter(r => r.length > 1).map(r => ({
      year: toYear(r[k.year]) || '????', title: clean(r[k.title]).replace(/\s-\s[^-]*(remaster|version|edit|mono|stereo|mix)[^-]*$/i, ''),
      artist: clean(r[k.artist]).replace(/\s*[;,]\s*/g, ', '),
      src: 'https://open.spotify.com/track/' + r[k.src].replace(/^spotify:track:/, '')
    })).filter(s => s.title && /track\/[A-Za-z0-9]{10,}$/.test(s.src));
  }

  const formatSong = s => [s.year, s.artist, s.title, s.src].filter(x => x !== '' && x != null)
    .map(x => String(x).replace(/\|/g, '/')).join(' | ');

  const keys = new Map();
  function fileKey(n) {
    if (!keys.has(n)) keys.set(n, ' ' + norm(n.replace(/\.[^.]+$/, '').replace(/_/g, ' ').replace(/\s-\s/g, ' ')) + ' ');
    return keys.get(n);
  }

  // Finds the audio file for a song by its written file name, or by artist and title.
  function matchFile(song, names) {
    if (song.src && !/^(https?:|spotify:)/i.test(song.src)) {
      const w = song.src.toLowerCase();
      const hit = names.find(n => n.toLowerCase() === w || n.toLowerCase().replace(/\.[^.]+$/, '') === w);
      if (hit) return hit;
    }
    const a = ' ' + norm(song.artist) + ' ', t = ' ' + norm(song.title) + ' ';
    if (!t.trim()) return null;
    const hits = names.map(n => ({ n, k: fileKey(n) }))
      .filter(f => f.k.includes(t) && f.k.replace(t, ' ').includes(a.trim() ? a : ''));
    hits.sort((x, y) => x.k.length - y.k.length);
    return hits.length ? hits[0].n : null;
  }

  root.Engine = { newGame, act, view, parseSongs, addToList, allSongs, parseCsv, formatSong, matchFile, judge, judgeArtist, fits, norm, clean };
  if (typeof module !== 'undefined') module.exports = root.Engine;
})(typeof window !== 'undefined' ? window : globalThis);
