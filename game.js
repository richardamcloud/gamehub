/* ZIP – Daily Number Path Puzzle (vanilla JS) */

(function () {
  "use strict";

  // ---------- Types / constants ----------
  const DIFFICULTIES = {
    easy: { size: 5, label: "Easy", checkpoints: [8, 10], blocks: [2, 4] },
    medium: { size: 6, label: "Medium", checkpoints: [7, 9], blocks: [4, 7] },
    hard: { size: 7, label: "Hard", checkpoints: [6, 8], blocks: [7, 11] },
    expert: { size: 8, label: "Expert", checkpoints: [5, 7], blocks: [10, 16] },
  };

  const STORAGE_KEYS = {
    settings: "zip_settings_v1",
    stats: "zip_stats_v1",
    daily: "zip_daily_v1",
    practice: "zip_practice_v1",
  };

  // ---------- Seeded RNG ----------
  function hashString(str) {
    let h = 2166136261 >>> 0;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  function createRng(seed) {
    let s = (typeof seed === "number" ? seed : hashString(String(seed))) || 1;
    return function next() {
      s = (s + 0x6d2b79f5) | 0;
      let t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function randInt(rng, min, maxInclusive) {
    return min + Math.floor(rng() * (maxInclusive - min + 1));
  }

  function shuffle(rng, arr) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  // ---------- Date utils ----------
  function utcDateKey(date = new Date()) {
    const y = date.getUTCFullYear();
    const m = String(date.getUTCMonth() + 1).padStart(2, "0");
    const d = String(date.getUTCDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }

  function formatLocalDate(date = new Date()) {
    return date.toLocaleDateString(undefined, {
      weekday: "short",
      month: "short",
      day: "numeric",
      year: "numeric",
    });
  }

  function formatTime(ms) {
    const s = Math.max(0, Math.floor(ms / 1000));
    const m = Math.floor(s / 60);
    const r = s % 60;
    return `${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}`;
  }

  // ---------- Grid helpers ----------
  function keyOf(r, c) {
    return `${r},${c}`;
  }

  function parseKey(k) {
    const [r, c] = k.split(",").map(Number);
    return { r, c };
  }

  function isAdjacent(a, b) {
    return Math.abs(a.r - b.r) + Math.abs(a.c - b.c) === 1;
  }

  function edgeKey(a, b) {
    const aK = keyOf(a.r, a.c);
    const bK = keyOf(b.r, b.c);
    return aK < bK ? `${aK}|${bK}` : `${bK}|${aK}`;
  }

  function isBlockedEdge(blocked, a, b) {
    return blocked.has(edgeKey(a, b));
  }

  function neighbors(size, cell, blocked) {
    const dirs = [
      { r: -1, c: 0 },
      { r: 1, c: 0 },
      { r: 0, c: -1 },
      { r: 0, c: 1 },
    ];
    const out = [];
    for (const d of dirs) {
      const n = { r: cell.r + d.r, c: cell.c + d.c };
      if (n.r < 0 || n.c < 0 || n.r >= size || n.c >= size) continue;
      if (isBlockedEdge(blocked, cell, n)) continue;
      out.push(n);
    }
    return out;
  }

  // ---------- Validation ----------
  function validateMove(puzzle, path, next) {
    if (!path.length) {
      const start = puzzle.checkpoints[1];
      if (!start || next.r !== start.r || next.c !== start.c) {
        return { ok: false, reason: "Must start at checkpoint 1" };
      }
      return { ok: true };
    }

    const last = path[path.length - 1];
    if (!isAdjacent(last, next)) {
      return { ok: false, reason: "Must move to an adjacent cell" };
    }
    if (Math.abs(last.r - next.r) === 1 && Math.abs(last.c - next.c) === 1) {
      return { ok: false, reason: "Diagonal moves are not allowed" };
    }
    if (isBlockedEdge(puzzle.blocked, last, next)) {
      return { ok: false, reason: "Blocked edge" };
    }

    const visited = new Set(path.map((p) => keyOf(p.r, p.c)));
    if (visited.has(keyOf(next.r, next.c))) {
      return { ok: false, reason: "Cannot revisit a cell" };
    }

    const num = puzzle.numberAt[keyOf(next.r, next.c)];
    if (num != null) {
      const maxSeen = maxCheckpointOnPath(puzzle, path);
      if (num !== maxSeen + 1) {
        return { ok: false, reason: "Checkpoints must be visited in order" };
      }
    }

    return { ok: true };
  }

  function maxCheckpointOnPath(puzzle, path) {
    let max = 0;
    for (const p of path) {
      const n = puzzle.numberAt[keyOf(p.r, p.c)];
      if (n != null && n > max) max = n;
    }
    return max;
  }

  function isNextCheckpoint(puzzle, path, cell) {
    const num = puzzle.numberAt[keyOf(cell.r, cell.c)];
    if (num == null) return false;
    return num === maxCheckpointOnPath(puzzle, path) + 1;
  }

  function validatePath(puzzle, path) {
    if (!path.length) return { ok: false, reason: "Empty path" };

    const start = puzzle.checkpoints[1];
    if (path[0].r !== start.r || path[0].c !== start.c) {
      return { ok: false, reason: "Path must start at 1" };
    }

    const visited = new Set();
    for (let i = 0; i < path.length; i++) {
      const cell = path[i];
      const k = keyOf(cell.r, cell.c);
      if (visited.has(k)) return { ok: false, reason: "Revisited cell" };
      visited.add(k);

      if (i > 0) {
        const prev = path[i - 1];
        if (!isAdjacent(prev, cell)) return { ok: false, reason: "Non-adjacent move" };
        if (isBlockedEdge(puzzle.blocked, prev, cell)) {
          return { ok: false, reason: "Blocked edge crossed" };
        }
      }

      const num = puzzle.numberAt[k];
      if (num != null) {
        // Ensure order: when we hit checkpoint n, we must have already hit 1..n-1
        for (let need = 1; need < num; need++) {
          const cp = puzzle.checkpoints[need];
          if (!visited.has(keyOf(cp.r, cp.c))) {
            return { ok: false, reason: "Checkpoint order wrong" };
          }
        }
      }
    }

    return { ok: true };
  }

  function isPuzzleComplete(puzzle, path) {
    const expected = puzzle.size * puzzle.size;
    if (path.length !== expected) return false;
    const v = validatePath(puzzle, path);
    if (!v.ok) return false;

    const lastNum = puzzle.checkpointCount;
    const end = puzzle.checkpoints[lastNum];
    const last = path[path.length - 1];
    if (last.r !== end.r || last.c !== end.c) return false;

    // All checkpoints visited in order (already checked by validatePath + length)
    for (let n = 1; n <= lastNum; n++) {
      const cp = puzzle.checkpoints[n];
      const idx = path.findIndex((p) => p.r === cp.r && p.c === cp.c);
      if (idx < 0) return false;
    }
    return true;
  }

  // ---------- Path generation / solving ----------
  function serpentinePath(size) {
    const path = [];
    for (let r = 0; r < size; r++) {
      if (r % 2 === 0) {
        for (let c = 0; c < size; c++) path.push({ r, c });
      } else {
        for (let c = size - 1; c >= 0; c--) path.push({ r, c });
      }
    }
    return path;
  }

  function transformPath(path, size, rng) {
    // Rotate / reflect for seeded variety while keeping a valid Hamiltonian path
    const mode = randInt(rng, 0, 7);
    return path.map(({ r, c }) => {
      let nr = r;
      let nc = c;
      if (mode & 1) nc = size - 1 - nc; // mirror x
      if (mode & 2) nr = size - 1 - nr; // mirror y
      if (mode & 4) {
        const t = nr;
        nr = nc;
        nc = t; // transpose
      }
      return { r: nr, c: nc };
    });
  }

  function tryMutatePath(path, size, rng, attempts) {
    // Local "U-turn" flips on 2x2 blocks to add shape variety
    let cur = path.map((p) => ({ ...p }));
    for (let a = 0; a < attempts; a++) {
      const r = randInt(rng, 0, size - 2);
      const c = randInt(rng, 0, size - 2);
      const cells = [
        keyOf(r, c),
        keyOf(r, c + 1),
        keyOf(r + 1, c),
        keyOf(r + 1, c + 1),
      ];
      const idxs = cells.map((k) =>
        cur.findIndex((p) => keyOf(p.r, p.c) === k)
      );
      if (idxs.some((i) => i < 0)) continue;
      const sorted = idxs.slice().sort((x, y) => x - y);
      // Only flip when the four cells form two consecutive pairs in the path
      if (
        sorted[1] === sorted[0] + 1 &&
        sorted[3] === sorted[2] + 1 &&
        sorted[2] === sorted[1] + 1
      ) {
        // swap middle two visits inside the 2x2 ribbon
        const i1 = sorted[1];
        const i2 = sorted[2];
        const tmp = cur[i1];
        cur[i1] = cur[i2];
        cur[i2] = tmp;
        // validate adjacency after swap
        let ok = true;
        for (let i = Math.max(1, i1); i <= Math.min(cur.length - 1, i2 + 1); i++) {
          if (!isAdjacent(cur[i - 1], cur[i])) {
            ok = false;
            break;
          }
        }
        if (!ok) {
          const t = cur[i1];
          cur[i1] = cur[i2];
          cur[i2] = t;
        }
      }
    }
    return cur;
  }

  function generateHamiltonianPath(size, rng) {
    let path = transformPath(serpentinePath(size), size, rng);
    path = tryMutatePath(path, size, rng, size * size);
    // Final sanity: ensure adjacency; fall back to serpentine transform if broken
    for (let i = 1; i < path.length; i++) {
      if (!isAdjacent(path[i - 1], path[i])) {
        return transformPath(serpentinePath(size), size, rng);
      }
    }
    return path;
  }

  function pickCheckpoints(solution, count, rng) {
    const n = solution.length;
    const indices = [0]; // start = 1
    const midSlots = [];
    for (let i = 1; i < n - 1; i++) midSlots.push(i);
    const picks = shuffle(rng, midSlots).slice(0, count - 2);
    picks.sort((a, b) => a - b);
    indices.push(...picks);
    indices.push(n - 1); // end = last checkpoint

    const checkpoints = {};
    const numberAt = {};
    indices.forEach((idx, i) => {
      const num = i + 1;
      const cell = solution[idx];
      checkpoints[num] = { r: cell.r, c: cell.c };
      numberAt[keyOf(cell.r, cell.c)] = num;
    });
    return { checkpoints, numberAt, checkpointCount: count };
  }

  function generateBlockedEdges(size, solution, count, rng) {
    const solEdges = new Set();
    for (let i = 0; i < solution.length - 1; i++) {
      solEdges.add(edgeKey(solution[i], solution[i + 1]));
    }

    const candidates = [];
    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        if (c + 1 < size) {
          const e = edgeKey({ r, c }, { r, c: c + 1 });
          if (!solEdges.has(e)) candidates.push(e);
        }
        if (r + 1 < size) {
          const e = edgeKey({ r, c }, { r: r + 1, c });
          if (!solEdges.has(e)) candidates.push(e);
        }
      }
    }

    const picked = shuffle(rng, candidates).slice(0, Math.min(count, candidates.length));
    return new Set(picked);
  }

  function generatePuzzle(size, difficultyKey, seed) {
    const rng = createRng(seed);
    const cfg = DIFFICULTIES[difficultyKey] || DIFFICULTIES.medium;
    const solution = generateHamiltonianPath(size, rng);
    const cpCount = randInt(rng, cfg.checkpoints[0], cfg.checkpoints[1]);
    const { checkpoints, numberAt, checkpointCount } = pickCheckpoints(
      solution,
      Math.min(cpCount, size * size),
      rng
    );
    const blockCount = randInt(rng, cfg.blocks[0], cfg.blocks[1]);
    const blocked = generateBlockedEdges(size, solution, blockCount, rng);

    return {
      size,
      difficulty: difficultyKey,
      checkpoints,
      numberAt,
      checkpointCount,
      blocked,
      solution, // kept for hints; not shown to player
      seed: String(seed),
    };
  }

  function dailyDifficulty(dateKey) {
    // Rotate difficulty by day for variety
    const order = ["easy", "medium", "hard", "expert"];
    const idx = hashString(dateKey) % order.length;
    return order[idx];
  }

  function getDailyPuzzle(date) {
    const dateKey = typeof date === "string" ? date : utcDateKey(date);
    const difficulty = dailyDifficulty(dateKey);
    const size = DIFFICULTIES[difficulty].size;
    const seed = `zip-daily-${dateKey}`;
    const puzzle = generatePuzzle(size, difficulty, seed);
    puzzle.dateKey = dateKey;
    puzzle.mode = "daily";
    return puzzle;
  }

  function getPracticePuzzle(difficultyKey) {
    const cfg = DIFFICULTIES[difficultyKey] || DIFFICULTIES.medium;
    const seed = `zip-practice-${Date.now()}-${Math.random()}`;
    const puzzle = generatePuzzle(cfg.size, difficultyKey, seed);
    puzzle.mode = "practice";
    puzzle.dateKey = null;
    return puzzle;
  }

  // Hint: next cell along the solution after current path tip
  function getHintCell(puzzle, path) {
    if (!path.length) return puzzle.checkpoints[1];

    // Find longest matching prefix with solution, then suggest next
    // Or if path diverges, still suggest solution continuation from last correct match
    let matchLen = 0;
    for (let i = 0; i < path.length && i < puzzle.solution.length; i++) {
      if (
        path[i].r === puzzle.solution[i].r &&
        path[i].c === puzzle.solution[i].c
      ) {
        matchLen = i + 1;
      } else break;
    }

    if (matchLen === path.length && matchLen < puzzle.solution.length) {
      return puzzle.solution[matchLen];
    }

    // Path diverged: recommend neighbor toward next checkpoint via BFS respecting rules
    const last = path[path.length - 1];
    const nextCpNum = maxCheckpointOnPath(puzzle, path) + 1;
    const target =
      puzzle.checkpoints[Math.min(nextCpNum, puzzle.checkpointCount)] ||
      puzzle.checkpoints[puzzle.checkpointCount];

    const visited = new Set(path.map((p) => keyOf(p.r, p.c)));
    const queue = [{ cell: last, first: null }];
    const seen = new Set([keyOf(last.r, last.c)]);

    while (queue.length) {
      const { cell, first } = queue.shift();
      for (const n of neighbors(puzzle.size, cell, puzzle.blocked)) {
        const k = keyOf(n.r, n.c);
        if (seen.has(k)) continue;
        if (visited.has(k) && !(n.r === last.r && n.c === last.c)) continue;
        if (visited.has(k)) continue;
        seen.add(k);
        const stepFirst = first || n;
        if (n.r === target.r && n.c === target.c) return stepFirst;
        queue.push({ cell: n, first: stepFirst });
      }
    }

    // Any valid neighbor
    const opts = neighbors(puzzle.size, last, puzzle.blocked).filter(
      (n) => !visited.has(keyOf(n.r, n.c))
    );
    return opts[0] || null;
  }

  // ---------- Storage ----------
  function loadJSON(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) return fallback;
      return { ...fallback, ...JSON.parse(raw) };
    } catch {
      return fallback;
    }
  }

  function saveJSON(key, value) {
    localStorage.setItem(key, JSON.stringify(value));
  }

  const defaultSettings = {
    theme: "light",
    sound: true,
    practiceDifficulty: "medium",
  };

  const defaultStats = {
    gamesPlayed: 0,
    gamesCompleted: 0,
    currentStreak: 0,
    bestStreak: 0,
    totalTimeMs: 0,
    fastestMs: null,
    totalHints: 0,
    lastCompletedDate: null,
    history: {}, // dateKey -> { timeMs, hints, completed: true }
  };

  // ---------- Sound (tiny WebAudio beeps, no assets) ----------
  let audioCtx = null;
  function playTone(freq, dur, type = "sine", gain = 0.04) {
    if (!state.settings.sound) return;
    try {
      audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
      const o = audioCtx.createOscillator();
      const g = audioCtx.createGain();
      o.type = type;
      o.frequency.value = freq;
      g.gain.value = gain;
      o.connect(g);
      g.connect(audioCtx.destination);
      o.start();
      g.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + dur);
      o.stop(audioCtx.currentTime + dur);
    } catch {
      /* ignore */
    }
  }

  // ---------- App state ----------
  const state = {
    mode: "daily",
    puzzle: null,
    path: [],
    drawing: false,
    hintsUsed: 0,
    hintCell: null,
    startTime: null,
    elapsedMs: 0,
    timerId: null,
    completed: false,
    moves: 0,
    settings: loadJSON(STORAGE_KEYS.settings, defaultSettings),
    stats: loadJSON(STORAGE_KEYS.stats, defaultStats),
    keyboardFocus: null,
  };

  // ---------- DOM ----------
  const $ = (id) => document.getElementById(id);
  const boardEl = $("board");
  const toastEl = $("toast");
  const modalBackdrop = $("modalBackdrop");
  const modalBody = $("modalBody");

  function applyTheme() {
    document.documentElement.setAttribute(
      "data-theme",
      state.settings.theme === "dark" ? "dark" : "light"
    );
  }

  function showToast(msg, ms = 1800) {
    toastEl.textContent = msg;
    toastEl.hidden = false;
    clearTimeout(showToast._t);
    showToast._t = setTimeout(() => {
      toastEl.hidden = true;
    }, ms);
  }

  function openModal(html) {
    modalBody.innerHTML = html;
    modalBackdrop.hidden = false;
  }

  function closeModal() {
    modalBackdrop.hidden = true;
    modalBody.innerHTML = "";
  }

  // ---------- Persist game ----------
  function persistGame() {
    const payload = {
      mode: state.mode,
      dateKey: state.puzzle?.dateKey || null,
      difficulty: state.puzzle?.difficulty,
      seed: state.puzzle?.seed,
      path: state.path,
      hintsUsed: state.hintsUsed,
      startTime: state.startTime,
      elapsedMs: state.elapsedMs,
      completed: state.completed,
      moves: state.moves,
      puzzleSnapshot: serializePuzzle(state.puzzle),
    };
    const key = state.mode === "daily" ? STORAGE_KEYS.daily : STORAGE_KEYS.practice;
    saveJSON(key, payload);
  }

  function serializePuzzle(p) {
    if (!p) return null;
    return {
      size: p.size,
      difficulty: p.difficulty,
      checkpoints: p.checkpoints,
      numberAt: p.numberAt,
      checkpointCount: p.checkpointCount,
      blocked: [...p.blocked],
      solution: p.solution,
      seed: p.seed,
      dateKey: p.dateKey || null,
      mode: p.mode,
    };
  }

  function deserializePuzzle(raw) {
    if (!raw) return null;
    return {
      ...raw,
      blocked: new Set(raw.blocked || []),
    };
  }

  // ---------- Timer ----------
  function startTimer() {
    stopTimer();
    if (state.completed) return;
    if (!state.startTime) state.startTime = Date.now() - state.elapsedMs;
    state.timerId = setInterval(() => {
      state.elapsedMs = Date.now() - state.startTime;
      $("timer").textContent = formatTime(state.elapsedMs);
    }, 250);
  }

  function stopTimer() {
    if (state.timerId) clearInterval(state.timerId);
    state.timerId = null;
  }

  // ---------- Render ----------
  function renderFooterStats() {
    const s = state.stats;
    $("statStreak").textContent = String(s.currentStreak);
    $("statBest").textContent = String(s.bestStreak);
    $("statDone").textContent = String(s.gamesCompleted);
    $("statAvg").textContent =
      s.gamesCompleted > 0
        ? formatTime(Math.round(s.totalTimeMs / s.gamesCompleted))
        : "—";
  }

  function renderHeader() {
    $("todayDate").textContent = formatLocalDate();
    const daily = state.mode === "daily";
    $("modeLabel").textContent = daily ? "Daily puzzle" : "Practice";
    $("puzzleTitle").textContent = daily ? "Daily Challenge" : "Practice Mode";
    $("difficultyBadge").textContent =
      DIFFICULTIES[state.puzzle.difficulty]?.label || state.puzzle.difficulty;
    $("btnDaily").classList.toggle("active", daily);
    $("btnPractice").classList.toggle("active", !daily);
    $("difficultySelect").disabled = daily;
    $("difficultySelect").value = daily
      ? state.puzzle.difficulty
      : state.settings.practiceDifficulty;
    $("timer").textContent = formatTime(state.elapsedMs);
  }

  function renderBoard() {
    const p = state.puzzle;
    const size = p.size;
    boardEl.style.gridTemplateColumns = `repeat(${size}, var(--cell))`;
    boardEl.innerHTML = "";

    const pathSet = new Set(state.path.map((c) => keyOf(c.r, c.c)));
    const pathIndex = new Map(state.path.map((c, i) => [keyOf(c.r, c.c), i]));
    const nextNum = maxCheckpointOnPath(p, state.path) + 1;
    const nextCp = p.checkpoints[nextNum];
    const last = state.path[state.path.length - 1];

    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        const cell = document.createElement("div");
        cell.className = "cell";
        cell.dataset.r = r;
        cell.dataset.c = c;
        cell.setAttribute("role", "gridcell");
        cell.tabIndex = -1;

        const k = keyOf(r, c);
        const num = p.numberAt[k];
        if (num != null) {
          const span = document.createElement("span");
          span.className = "num";
          span.textContent = String(num);
          cell.appendChild(span);
        }

        if (pathSet.has(k)) cell.classList.add("in-path");
        if (last && last.r === r && last.c === c) cell.classList.add("active");
        if (nextCp && nextCp.r === r && nextCp.c === c && !state.completed) {
          cell.classList.add("next-target");
        }
        if (
          state.hintCell &&
          state.hintCell.r === r &&
          state.hintCell.c === c
        ) {
          cell.classList.add("hint");
        }

        const idx = pathIndex.get(k);
        if (idx != null && idx < state.path.length - 1) {
          const nxt = state.path[idx + 1];
          if (nxt.r === r && nxt.c === c + 1) cell.classList.add("path-right");
          if (nxt.r === r + 1 && nxt.c === c) cell.classList.add("path-down");
        }

        // Blocked edge markers relative to this cell (right / bottom)
        if (c + 1 < size && isBlockedEdge(p.blocked, { r, c }, { r, c: c + 1 })) {
          const e = document.createElement("div");
          e.className = "edge edge-v";
          e.style.right = `calc(-1 * var(--gap) / 2 - 2px)`;
          cell.appendChild(e);
        }
        if (r + 1 < size && isBlockedEdge(p.blocked, { r, c }, { r: r + 1, c })) {
          const e = document.createElement("div");
          e.className = "edge edge-h";
          e.style.bottom = `calc(-1 * var(--gap) / 2 - 2px)`;
          cell.appendChild(e);
        }

        boardEl.appendChild(cell);
      }
    }

    $("btnUndo").disabled = state.path.length === 0 || state.completed;
    $("btnHint").disabled = state.completed;
    $("btnCheck").disabled = state.completed;
    $("btnReset").disabled = state.path.length === 0 && !state.completed;
  }

  function flashInvalid(cellEl) {
    $("invalidFlash").classList.remove("show");
    void $("invalidFlash").offsetWidth;
    $("invalidFlash").classList.add("show");
    if (cellEl) {
      cellEl.classList.add("invalid");
      setTimeout(() => cellEl.classList.remove("invalid"), 280);
    }
    playTone(180, 0.12, "square", 0.03);
  }

  // ---------- Interaction ----------
  function cellFromPoint(x, y) {
    const el = document.elementFromPoint(x, y);
    if (!el) return null;
    const cell = el.closest(".cell");
    if (!cell || !boardEl.contains(cell)) return null;
    return { r: +cell.dataset.r, c: +cell.dataset.c, el: cell };
  }

  function tryAddCell(cell) {
    if (state.completed || !cell) return false;

    // If clicking/dragging back to previous cell, undo one
    if (state.path.length >= 2) {
      const prev = state.path[state.path.length - 2];
      if (prev.r === cell.r && prev.c === cell.c) {
        state.path.pop();
        state.moves += 1;
        state.hintCell = null;
        renderBoard();
        persistGame();
        playTone(320, 0.05);
        return true;
      }
    }

    // Already at tip
    const tip = state.path[state.path.length - 1];
    if (tip && tip.r === cell.r && tip.c === cell.c) return true;

    const result = validateMove(state.puzzle, state.path, cell);
    if (!result.ok) {
      flashInvalid(cell.el);
      return false;
    }

    if (!state.path.length) startTimer();
    state.path.push({ r: cell.r, c: cell.c });
    state.moves += 1;
    state.hintCell = null;
    playTone(440 + state.path.length * 4, 0.04, "sine", 0.025);
    renderBoard();
    persistGame();

    if (isPuzzleComplete(state.puzzle, state.path)) {
      onComplete();
    }
    return true;
  }

  function onPointerDown(e) {
    if (state.completed) return;
    e.preventDefault();
    const point = e.touches ? e.touches[0] : e;
    const cell = cellFromPoint(point.clientX, point.clientY);
    state.drawing = true;
    tryAddCell(cell);
  }

  function onPointerMove(e) {
    if (!state.drawing || state.completed) return;
    e.preventDefault();
    const point = e.touches ? e.touches[0] : e;
    const cell = cellFromPoint(point.clientX, point.clientY);
    tryAddCell(cell);
  }

  function onPointerUp() {
    state.drawing = false;
  }

  function undo() {
    if (!state.path.length || state.completed) return;
    state.path.pop();
    state.moves += 1;
    state.hintCell = null;
    if (!state.path.length) {
      stopTimer();
      state.startTime = null;
      state.elapsedMs = 0;
      $("timer").textContent = "00:00";
    }
    renderBoard();
    persistGame();
    playTone(300, 0.05);
  }

  function resetPuzzle(keepCompleted = false) {
    if (
      state.path.length &&
      !state.completed &&
      !confirm("Reset the current path?")
    ) {
      return;
    }
    state.path = [];
    state.hintsUsed = keepCompleted ? state.hintsUsed : 0;
    state.hintCell = null;
    state.moves = 0;
    state.completed = false;
    stopTimer();
    state.startTime = null;
    state.elapsedMs = 0;
    $("timer").textContent = "00:00";
    renderBoard();
    persistGame();
  }

  function useHint() {
    if (state.completed) return;
    if (
      !confirm(
        "Use a hint? This will highlight the next recommended cell and count toward your stats."
      )
    ) {
      return;
    }
    const cell = getHintCell(state.puzzle, state.path);
    if (!cell) {
      showToast("No hint available");
      return;
    }
    state.hintsUsed += 1;
    state.hintCell = cell;
    playTone(660, 0.1);
    renderBoard();
    persistGame();
    showToast("Hint highlighted");
  }

  function checkPath() {
    if (state.completed) return;
    const v = validatePath(state.puzzle, state.path);
    if (!v.ok) {
      showToast(v.reason || "Path is not valid yet");
      flashInvalid();
      return;
    }
    if (isPuzzleComplete(state.puzzle, state.path)) {
      onComplete();
    } else {
      const left = state.puzzle.size * state.puzzle.size - state.path.length;
      showToast(`Valid so far — ${left} cell${left === 1 ? "" : "s"} left`);
      playTone(520, 0.08);
    }
  }

  // ---------- Completion & stats ----------
  function onComplete() {
    if (state.completed) return;
    state.completed = true;
    stopTimer();
    state.elapsedMs = state.startTime
      ? Date.now() - state.startTime
      : state.elapsedMs;
    playTone(523, 0.1);
    setTimeout(() => playTone(659, 0.1), 100);
    setTimeout(() => playTone(784, 0.18), 200);

    updateStatsOnComplete();
    persistGame();
    renderFooterStats();
    renderBoard();
    showCompletionModal();
  }

  function updateStatsOnComplete() {
    const s = state.stats;
    s.gamesPlayed += 1;
    s.gamesCompleted += 1;
    s.totalTimeMs += state.elapsedMs;
    s.totalHints += state.hintsUsed;
    if (s.fastestMs == null || state.elapsedMs < s.fastestMs) {
      s.fastestMs = state.elapsedMs;
    }

    if (state.mode === "daily" && state.puzzle.dateKey) {
      const today = state.puzzle.dateKey;
      // Only update streak once per day
      if (!s.history[today]?.completed) {
        const yesterday = prevUtcDateKey(today);
        if (s.lastCompletedDate === yesterday) s.currentStreak += 1;
        else s.currentStreak = 1;
        s.bestStreak = Math.max(s.bestStreak, s.currentStreak);
        s.lastCompletedDate = today;
      }
      s.history[today] = {
        completed: true,
        timeMs: state.elapsedMs,
        hints: state.hintsUsed,
        difficulty: state.puzzle.difficulty,
      };
    }

    saveJSON(STORAGE_KEYS.stats, s);
  }

  function prevUtcDateKey(dateKey) {
    const [y, m, d] = dateKey.split("-").map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d));
    dt.setUTCDate(dt.getUTCDate() - 1);
    return utcDateKey(dt);
  }

  function shareText() {
    const p = state.puzzle;
    const dateLine =
      p.mode === "daily"
        ? `Date: ${p.dateKey}`
        : `Mode: Practice`;
    return [
      "ZIP Daily Challenge",
      dateLine,
      `Difficulty: ${DIFFICULTIES[p.difficulty]?.label || p.difficulty}`,
      `Time: ${formatTime(state.elapsedMs)}`,
      `Hints: ${state.hintsUsed}`,
      "Result: Completed!",
    ].join("\n");
  }

  function showCompletionModal() {
    openModal(`
      <div class="success-icon">✓</div>
      <h2 style="text-align:center">Puzzle complete!</h2>
      <p style="text-align:center">Nice path — every cell visited in order.</p>
      <div class="row"><span>Time</span><strong>${formatTime(state.elapsedMs)}</strong></div>
      <div class="row"><span>Moves</span><strong>${state.moves}</strong></div>
      <div class="row"><span>Hints</span><strong>${state.hintsUsed}</strong></div>
      <div class="row"><span>Difficulty</span><strong>${DIFFICULTIES[state.puzzle.difficulty]?.label}</strong></div>
      <div class="actions">
        <button class="btn primary" id="shareBtn">Share Result</button>
        <button class="btn" id="playAgainBtn">${state.mode === "daily" ? "Close" : "New Puzzle"}</button>
      </div>
    `);
    $("shareBtn").onclick = async () => {
      const text = shareText();
      try {
        await navigator.clipboard.writeText(text);
        showToast("Result copied!");
      } catch {
        prompt("Copy your result:", text);
      }
    };
    $("playAgainBtn").onclick = () => {
      closeModal();
      if (state.mode === "practice") loadPractice();
    };
  }

  // ---------- Modals content ----------
  function showHelp() {
    openModal(`
      <h2>How to play ZIP</h2>
      <p>Connect every cell in one continuous path.</p>
      <ul>
        <li>Start at <strong>1</strong> and visit numbers in ascending order.</li>
        <li>Move only up, down, left, or right — no diagonals.</li>
        <li>Visit every cell exactly once.</li>
        <li>Do not cross thick blocked edges.</li>
        <li>Finish on the highest number.</li>
      </ul>
      <p>Drag with mouse or finger to draw. Use Undo, Hint, or Check anytime.</p>
      <div class="actions"><button class="btn primary" id="helpOk">Got it</button></div>
    `);
    $("helpOk").onclick = closeModal;
  }

  function showStats() {
    const s = state.stats;
    openModal(`
      <h2>Statistics</h2>
      <div class="row"><span>Games played</span><strong>${s.gamesPlayed}</strong></div>
      <div class="row"><span>Games completed</span><strong>${s.gamesCompleted}</strong></div>
      <div class="row"><span>Current streak</span><strong>${s.currentStreak}</strong></div>
      <div class="row"><span>Best streak</span><strong>${s.bestStreak}</strong></div>
      <div class="row"><span>Average time</span><strong>${
        s.gamesCompleted
          ? formatTime(Math.round(s.totalTimeMs / s.gamesCompleted))
          : "—"
      }</strong></div>
      <div class="row"><span>Fastest time</span><strong>${
        s.fastestMs != null ? formatTime(s.fastestMs) : "—"
      }</strong></div>
      <div class="row"><span>Total hints used</span><strong>${s.totalHints}</strong></div>
      <div class="actions"><button class="btn primary" id="statsOk">Close</button></div>
    `);
    $("statsOk").onclick = closeModal;
  }

  function showSettings() {
    openModal(`
      <h2>Settings</h2>
      <div class="row">
        <span>Dark theme</span>
        <button class="toggle ${state.settings.theme === "dark" ? "on" : ""}" id="toggleTheme" aria-label="Toggle theme"></button>
      </div>
      <div class="row">
        <span>Sound effects</span>
        <button class="toggle ${state.settings.sound ? "on" : ""}" id="toggleSound" aria-label="Toggle sound"></button>
      </div>
      <p style="margin-top:12px;font-size:0.85rem">Daily puzzles use UTC dates so everyone gets the same challenge.</p>
      <div class="actions"><button class="btn primary" id="settingsOk">Done</button></div>
    `);
    $("toggleTheme").onclick = (e) => {
      state.settings.theme =
        state.settings.theme === "dark" ? "light" : "dark";
      e.currentTarget.classList.toggle("on", state.settings.theme === "dark");
      applyTheme();
      saveJSON(STORAGE_KEYS.settings, state.settings);
    };
    $("toggleSound").onclick = (e) => {
      state.settings.sound = !state.settings.sound;
      e.currentTarget.classList.toggle("on", state.settings.sound);
      saveJSON(STORAGE_KEYS.settings, state.settings);
      if (state.settings.sound) playTone(520, 0.08);
    };
    $("settingsOk").onclick = closeModal;
  }

  function showAbout() {
    openModal(`
      <h2>About ZIP</h2>
      <p>ZIP is an original daily number-path puzzle. Draw one path that visits every cell, hitting numbered checkpoints in order.</p>
      <p>Inspired by the general idea of number-path puzzles — not affiliated with LinkedIn or any other brand.</p>
      <div class="actions"><button class="btn primary" id="aboutOk">Close</button></div>
    `);
    $("aboutOk").onclick = closeModal;
  }

  function showPrivacy() {
    openModal(`
      <h2>Privacy</h2>
      <p>All progress and statistics are stored only in your browser’s local storage. Nothing is sent to a server.</p>
      <div class="actions"><button class="btn primary" id="privacyOk">Close</button></div>
    `);
    $("privacyOk").onclick = closeModal;
  }

  // ---------- Load modes ----------
  function loadDaily() {
    state.mode = "daily";
    const today = utcDateKey();
    const saved = loadJSON(STORAGE_KEYS.daily, null);

    if (
      saved &&
      saved.dateKey === today &&
      saved.puzzleSnapshot
    ) {
      state.puzzle = deserializePuzzle(saved.puzzleSnapshot);
      state.path = saved.path || [];
      state.hintsUsed = saved.hintsUsed || 0;
      state.moves = saved.moves || 0;
      state.completed = !!saved.completed;
      state.elapsedMs = saved.elapsedMs || 0;
      state.startTime = saved.completed
        ? null
        : saved.startTime
          ? Date.now() - state.elapsedMs
          : null;
      state.hintCell = null;
    } else {
      state.puzzle = getDailyPuzzle(today);
      state.path = [];
      state.hintsUsed = 0;
      state.moves = 0;
      state.completed = false;
      state.elapsedMs = 0;
      state.startTime = null;
      state.hintCell = null;
      // If already completed today per stats, mark completed & restore empty? keep fresh but mark done
      if (state.stats.history[today]?.completed) {
        // Allow viewing: prefill solution optional — better leave playable but note completed
      }
    }

    stopTimer();
    if (state.path.length && !state.completed) startTimer();
    renderHeader();
    renderBoard();
    persistGame();
  }

  function loadPractice() {
    state.mode = "practice";
    const diff = state.settings.practiceDifficulty || "medium";
    state.puzzle = getPracticePuzzle(diff);
    state.path = [];
    state.hintsUsed = 0;
    state.moves = 0;
    state.completed = false;
    state.elapsedMs = 0;
    state.startTime = null;
    state.hintCell = null;
    stopTimer();
    renderHeader();
    renderBoard();
    persistGame();
  }

  // ---------- Keyboard ----------
  function onKeyDown(e) {
    if (!modalBackdrop.hidden) {
      if (e.key === "Escape") closeModal();
      return;
    }

    if (e.key === "z" && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      undo();
      return;
    }

    const tip = state.path[state.path.length - 1] || state.puzzle.checkpoints[1];
    const map = {
      ArrowUp: { r: -1, c: 0 },
      ArrowDown: { r: 1, c: 0 },
      ArrowLeft: { r: 0, c: -1 },
      ArrowRight: { r: 0, c: 1 },
    };
    if (map[e.key]) {
      e.preventDefault();
      if (!state.path.length) {
        tryAddCell({ ...state.puzzle.checkpoints[1], el: null });
        return;
      }
      const n = { r: tip.r + map[e.key].r, c: tip.c + map[e.key].c };
      tryAddCell(n);
    }
  }

  // ---------- Wire events ----------
  function bindEvents() {
    boardEl.addEventListener("mousedown", onPointerDown);
    window.addEventListener("mousemove", onPointerMove);
    window.addEventListener("mouseup", onPointerUp);
    boardEl.addEventListener("touchstart", onPointerDown, { passive: false });
    window.addEventListener("touchmove", onPointerMove, { passive: false });
    window.addEventListener("touchend", onPointerUp);
    window.addEventListener("keydown", onKeyDown);

    $("btnUndo").onclick = undo;
    $("btnReset").onclick = () => resetPuzzle();
    $("btnHint").onclick = useHint;
    $("btnCheck").onclick = checkPath;
    $("btnHelp").onclick = showHelp;
    $("btnStats").onclick = showStats;
    $("btnSettings").onclick = showSettings;
    $("btnAbout").onclick = showAbout;
    $("btnPrivacy").onclick = showPrivacy;
    $("modalClose").onclick = closeModal;
    modalBackdrop.addEventListener("click", (e) => {
      if (e.target === modalBackdrop) closeModal();
    });

    $("btnDaily").onclick = () => {
      if (state.mode === "daily") return;
      loadDaily();
    };
    $("btnPractice").onclick = () => {
      loadPractice();
    };
    $("difficultySelect").onchange = (e) => {
      state.settings.practiceDifficulty = e.target.value;
      saveJSON(STORAGE_KEYS.settings, state.settings);
      if (state.mode === "practice") loadPractice();
    };
  }

  // ---------- Self-tests (console) ----------
  function runSelfTests() {
    const results = [];
    function assert(name, cond) {
      results.push({ name, ok: !!cond });
      if (!cond) console.error("FAIL:", name);
    }

    // Determinism
    const a = getDailyPuzzle("2026-03-15");
    const b = getDailyPuzzle("2026-03-15");
    assert(
      "daily determinism",
      a.seed === b.seed &&
        a.size === b.size &&
        JSON.stringify(a.checkpoints) === JSON.stringify(b.checkpoints) &&
        [...a.blocked].sort().join() === [...b.blocked].sort().join()
    );

    // Solution completes
    assert(
      "generated solution completes",
      isPuzzleComplete(a, a.solution)
    );

    // Adjacent / diagonal
    assert("isAdjacent ortho", isAdjacent({ r: 0, c: 0 }, { r: 0, c: 1 }));
    assert("isAdjacent diag false", !isAdjacent({ r: 0, c: 0 }, { r: 1, c: 1 }));

    // Invalid revisit
    const path = [a.solution[0], a.solution[1]];
    const bad = validateMove(a, path, a.solution[0]);
    assert("reject revisit", !bad.ok);

    // Blocked edge
    if (a.blocked.size) {
      const edge = [...a.blocked][0];
      const [k1, k2] = edge.split("|");
      const c1 = parseKey(k1);
      const c2 = parseKey(k2);
      assert("blocked edge detected", isBlockedEdge(a.blocked, c1, c2));
    }

    // Incomplete path
    assert(
      "incomplete not complete",
      !isPuzzleComplete(a, a.solution.slice(0, 3))
    );

    // Wrong start
    const wrongStart = validatePath(a, [a.solution[1]]);
    assert("wrong start rejected", !wrongStart.ok);

    const failed = results.filter((r) => !r.ok);
    console.log(
      `ZIP self-tests: ${results.length - failed.length}/${results.length} passed`
    );
    return failed.length === 0;
  }

  // ---------- Init ----------
  function init() {
    applyTheme();
    bindEvents();
    renderFooterStats();
    loadDaily();
    runSelfTests();
  }

  init();
})();
