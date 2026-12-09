/* Zip + Minesweeper — dark, board-focused */
(function () {
  "use strict";

  const ZIP_MIN = 4;
  const ZIP_MAX = 10;
  const MINE_SIZES = [
    { size: 8, mines: 10, label: "8×8 · 10 mines" },
    { size: 9, mines: 12, label: "9×9 · 12 mines" },
    { size: 10, mines: 15, label: "10×10 · 15 mines" },
    { size: 12, mines: 25, label: "12×12 · 25 mines" },
    { size: 16, mines: 40, label: "16×16 · 40 mines" },
  ];

  // ---------- helpers ----------
  const $ = (id) => document.getElementById(id);
  const keyOf = (r, c) => `${r},${c}`;
  const parseKey = (k) => {
    const [r, c] = k.split(",").map(Number);
    return { r, c };
  };
  const isAdj = (a, b) => Math.abs(a.r - b.r) + Math.abs(a.c - b.c) === 1;
  const edgeKey = (a, b) => {
    const A = keyOf(a.r, a.c);
    const B = keyOf(b.r, b.c);
    return A < B ? `${A}|${B}` : `${B}|${A}`;
  };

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
    return () => {
      s = (s + 0x6d2b79f5) | 0;
      let t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function randInt(rng, a, b) {
    return a + Math.floor(rng() * (b - a + 1));
  }

  function shuffle(rng, arr) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  // ---------- ZIP engine ----------
  function serpentine(size) {
    const path = [];
    for (let r = 0; r < size; r++) {
      if (r % 2 === 0) for (let c = 0; c < size; c++) path.push({ r, c });
      else for (let c = size - 1; c >= 0; c--) path.push({ r, c });
    }
    return path;
  }

  function transform(path, size, rng) {
    const mode = randInt(rng, 0, 7);
    return path.map(({ r, c }) => {
      let nr = r;
      let nc = c;
      if (mode & 1) nc = size - 1 - nc;
      if (mode & 2) nr = size - 1 - nr;
      if (mode & 4) {
        const t = nr;
        nr = nc;
        nc = t;
      }
      return { r: nr, c: nc };
    });
  }

  /** Build a winding Hamiltonian path via Warnsdorff-biased DFS with serpentine fallback */
  function generatePath(size, rng) {
    const total = size * size;
    const start = { r: randInt(rng, 0, size - 1), c: randInt(rng, 0, size - 1) };
    let best = null;
    let tries = 0;
    const maxTries = size <= 7 ? 40 : 12;

    function freeCount(cell, visited) {
      let n = 0;
      for (const [dr, dc] of [
        [-1, 0],
        [1, 0],
        [0, -1],
        [0, 1],
      ]) {
        const r = cell.r + dr;
        const c = cell.c + dc;
        if (r >= 0 && c >= 0 && r < size && c < size && !visited.has(keyOf(r, c))) n++;
      }
      return n;
    }

    function dfs(path, visited) {
      if (path.length === total) return path;
      if (++tries > 80000) return null;
      const last = path[path.length - 1];
      let opts = [
        { r: last.r - 1, c: last.c },
        { r: last.r + 1, c: last.c },
        { r: last.r, c: last.c - 1 },
        { r: last.r, c: last.c + 1 },
      ].filter(
        (n) =>
          n.r >= 0 &&
          n.c >= 0 &&
          n.r < size &&
          n.c < size &&
          !visited.has(keyOf(n.r, n.c))
      );
      opts = shuffle(rng, opts);
      opts.sort((a, b) => freeCount(a, visited) - freeCount(b, visited));
      for (const n of opts) {
        const k = keyOf(n.r, n.c);
        visited.add(k);
        path.push(n);
        const res = dfs(path, visited);
        if (res) return res;
        path.pop();
        visited.delete(k);
      }
      return null;
    }

    for (let t = 0; t < maxTries; t++) {
      tries = 0;
      const s =
        t === 0
          ? start
          : { r: randInt(rng, 0, size - 1), c: randInt(rng, 0, size - 1) };
      const visited = new Set([keyOf(s.r, s.c)]);
      const found = dfs([s], visited);
      if (found) {
        best = found;
        break;
      }
    }

    if (!best) best = transform(serpentine(size), size, rng);

    // Extra winding: random 2×2 ribbon flips
    best = mutatePath(best, size, rng, size * size * 3);
    return best;
  }

  function mutatePath(path, size, rng, attempts) {
    const cur = path.map((p) => ({ ...p }));
    for (let a = 0; a < attempts; a++) {
      const r = randInt(rng, 0, size - 2);
      const c = randInt(rng, 0, size - 2);
      const keys = [
        keyOf(r, c),
        keyOf(r, c + 1),
        keyOf(r + 1, c),
        keyOf(r + 1, c + 1),
      ];
      const idxs = keys.map((k) => cur.findIndex((p) => keyOf(p.r, p.c) === k));
      if (idxs.some((i) => i < 0)) continue;
      const sorted = idxs.slice().sort((x, y) => x - y);
      // Flip when path snakes through the square as two consecutive pairs
      if (!(sorted[1] === sorted[0] + 1 && sorted[3] === sorted[2] + 1)) continue;
      if (sorted[2] !== sorted[1] + 1) continue;
      const i1 = sorted[1];
      const i2 = sorted[2];
      [cur[i1], cur[i2]] = [cur[i2], cur[i1]];
      let ok = true;
      for (let i = Math.max(1, i1); i <= Math.min(cur.length - 1, i2 + 1); i++) {
        if (!isAdj(cur[i - 1], cur[i])) {
          ok = false;
          break;
        }
      }
      if (!ok) [cur[i1], cur[i2]] = [cur[i2], cur[i1]];
    }
    return cur;
  }

  /**
   * Harder puzzles:
   * - Fewer checkpoints as grids grow (forces long ambiguous stretches)
   * - Many walls on non-solution edges
   */
  function checkpointCountFor(size, rng) {
    // size 4 → ~4–5, size 10 → ~5–7 (sparse)
    const min = Math.max(3, Math.floor(size * 0.45));
    const max = Math.max(min, Math.floor(size * 0.7));
    return randInt(rng, min, max);
  }

  function wallCountFor(size, rng) {
    const cells = size * size;
    // Aggressive walls: ~18–32% of non-solution edges
    const min = Math.floor(cells * 0.35);
    const max = Math.floor(cells * 0.7);
    return randInt(rng, min, max);
  }

  function pickCheckpoints(solution, count, rng) {
    const n = solution.length;
    const indices = [0];
    const mids = [];
    for (let i = 1; i < n - 1; i++) mids.push(i);

    // Prefer uneven spacing so segments vary in length (harder)
    const picks = [];
    const need = count - 2;
    const sorted = shuffle(rng, mids);
    for (const idx of sorted) {
      if (picks.length >= need) break;
      if (picks.every((p) => Math.abs(p - idx) >= Math.max(2, Math.floor(n / (count + 2))))) {
        picks.push(idx);
      }
    }
    while (picks.length < need && sorted.length) {
      const idx = sorted.pop();
      if (!picks.includes(idx)) picks.push(idx);
    }
    picks.sort((a, b) => a - b);
    indices.push(...picks, n - 1);

    const checkpoints = {};
    const numberAt = {};
    indices.forEach((idx, i) => {
      const num = i + 1;
      checkpoints[num] = { ...solution[idx] };
      numberAt[keyOf(solution[idx].r, solution[idx].c)] = num;
    });
    return { checkpoints, numberAt, checkpointCount: indices.length };
  }

  function generateWalls(size, solution, count, rng) {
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
    return new Set(shuffle(rng, candidates).slice(0, Math.min(count, candidates.length)));
  }

  function makeZipPuzzle(size) {
    const seed = `zip-${size}-${Date.now()}-${Math.random()}`;
    const rng = createRng(seed);
    const solution = generatePath(size, rng);
    const cpN = checkpointCountFor(size, rng);
    const { checkpoints, numberAt, checkpointCount } = pickCheckpoints(
      solution,
      cpN,
      rng
    );
    const walls = generateWalls(size, solution, wallCountFor(size, rng), rng);
    return {
      size,
      solution,
      checkpoints,
      numberAt,
      checkpointCount,
      walls,
      seed,
    };
  }

  function isBlocked(walls, a, b) {
    return walls.has(edgeKey(a, b));
  }

  function maxCpOnPath(puzzle, path) {
    let m = 0;
    for (const p of path) {
      const n = puzzle.numberAt[keyOf(p.r, p.c)];
      if (n != null && n > m) m = n;
    }
    return m;
  }

  function validateMove(puzzle, path, next) {
    if (!path.length) {
      const s = puzzle.checkpoints[1];
      if (next.r !== s.r || next.c !== s.c) return { ok: false };
      return { ok: true };
    }
    const last = path[path.length - 1];
    if (!isAdj(last, next)) return { ok: false };
    if (isBlocked(puzzle.walls, last, next)) return { ok: false };
    const visited = new Set(path.map((p) => keyOf(p.r, p.c)));
    if (visited.has(keyOf(next.r, next.c))) return { ok: false };
    const num = puzzle.numberAt[keyOf(next.r, next.c)];
    if (num != null && num !== maxCpOnPath(puzzle, path) + 1) return { ok: false };
    return { ok: true };
  }

  function isComplete(puzzle, path) {
    if (path.length !== puzzle.size * puzzle.size) return false;
    const end = puzzle.checkpoints[puzzle.checkpointCount];
    const last = path[path.length - 1];
    if (last.r !== end.r || last.c !== end.c) return false;
    for (let i = 1; i < path.length; i++) {
      if (!isAdj(path[i - 1], path[i])) return false;
      if (isBlocked(puzzle.walls, path[i - 1], path[i])) return false;
    }
    const seen = new Set();
    for (const p of path) {
      const k = keyOf(p.r, p.c);
      if (seen.has(k)) return false;
      seen.add(k);
    }
    let expect = 1;
    for (const p of path) {
      const n = puzzle.numberAt[keyOf(p.r, p.c)];
      if (n != null) {
        if (n !== expect) return false;
        expect++;
      }
    }
    return expect === puzzle.checkpointCount + 1;
  }

  // ---------- Minesweeper ----------
  function makeMineField(size, mineCount) {
    const mines = new Set();
    while (mines.size < mineCount) {
      mines.add(keyOf(Math.floor(Math.random() * size), Math.floor(Math.random() * size)));
    }
    const counts = {};
    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        const k = keyOf(r, c);
        if (mines.has(k)) {
          counts[k] = -1;
          continue;
        }
        let n = 0;
        for (let dr = -1; dr <= 1; dr++) {
          for (let dc = -1; dc <= 1; dc++) {
            if (!dr && !dc) continue;
            if (mines.has(keyOf(r + dr, c + dc))) n++;
          }
        }
        counts[k] = n;
      }
    }
    return { size, mineCount, mines, counts };
  }

  // ---------- App state ----------
  const state = {
    game: "zip",
    zipSize: 6,
    mineIdx: 0,
    zip: null,
    path: [],
    drawing: false,
    mine: null,
    opened: new Set(),
    flagged: new Set(),
    mineOver: false,
    mineWon: false,
  };

  const stage = $("stage");
  const statusEl = $("status");
  const sizeSelect = $("sizeSelect");
  const btnUndo = $("btnUndo");

  function setStatus(msg, cls = "") {
    statusEl.textContent = msg || "";
    statusEl.className = "status" + (cls ? " " + cls : "");
  }

  function fillSizeSelect() {
    sizeSelect.innerHTML = "";
    if (state.game === "zip") {
      for (let n = ZIP_MIN; n <= ZIP_MAX; n++) {
        const opt = document.createElement("option");
        opt.value = String(n);
        opt.textContent = `${n}×${n}`;
        if (n === state.zipSize) opt.selected = true;
        sizeSelect.appendChild(opt);
      }
      btnUndo.hidden = false;
    } else {
      MINE_SIZES.forEach((m, i) => {
        const opt = document.createElement("option");
        opt.value = String(i);
        opt.textContent = m.label;
        if (i === state.mineIdx) opt.selected = true;
        sizeSelect.appendChild(opt);
      });
      btnUndo.hidden = true;
    }
  }

  // ---------- ZIP UI ----------
  function startZip() {
    state.zip = makeZipPuzzle(state.zipSize);
    state.path = [];
    setStatus("");
    renderZip();
  }

  function renderZip() {
    const p = state.zip;
    const size = p.size;
    const board = document.createElement("div");
    board.className = "zip-board";
    board.style.gridTemplateColumns = `repeat(${size}, var(--cell))`;
    board.id = "zipBoard";

    const pathIdx = new Map(state.path.map((c, i) => [keyOf(c.r, c.c), i]));
    const pathSet = new Set(pathIdx.keys());
    const nextNum = maxCpOnPath(p, state.path) + 1;
    const nextCp = p.checkpoints[nextNum];
    const tip = state.path[state.path.length - 1];

    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        const cell = document.createElement("div");
        cell.className = "zip-cell";
        cell.dataset.r = r;
        cell.dataset.c = c;
        if (c === size - 1) cell.classList.add("edge-right");
        if (r === size - 1) cell.classList.add("edge-bottom");

        const k = keyOf(r, c);
        const num = p.numberAt[k];
        if (num != null) {
          const span = document.createElement("span");
          span.className = "num";
          span.textContent = String(num);
          cell.appendChild(span);
          if (nextCp && nextCp.r === r && nextCp.c === c) cell.classList.add("next");
        }

        if (pathSet.has(k)) {
          cell.classList.add("in-path");
          const idx = pathIdx.get(k);
          // center dot for path cells without number (or always subtle)
          if (num == null) {
            const dot = document.createElement("div");
            dot.className = "dot";
            cell.appendChild(dot);
          }
          if (idx < state.path.length - 1) {
            const nxt = state.path[idx + 1];
            if (nxt.r === r && nxt.c === c + 1) {
              const seg = document.createElement("div");
              seg.className = "seg seg-h right";
              cell.appendChild(seg);
            } else if (nxt.r === r && nxt.c === c - 1) {
              const seg = document.createElement("div");
              seg.className = "seg seg-h left";
              cell.appendChild(seg);
            } else if (nxt.r === r + 1 && nxt.c === c) {
              const seg = document.createElement("div");
              seg.className = "seg seg-v down";
              cell.appendChild(seg);
            } else if (nxt.r === r - 1 && nxt.c === c) {
              const seg = document.createElement("div");
              seg.className = "seg seg-v up";
              cell.appendChild(seg);
            }
          }
          // also draw inbound half from previous for continuous look
          if (idx > 0) {
            const prev = state.path[idx - 1];
            if (prev.r === r && prev.c === c - 1) {
              const seg = document.createElement("div");
              seg.className = "seg seg-h left";
              cell.appendChild(seg);
            } else if (prev.r === r && prev.c === c + 1) {
              const seg = document.createElement("div");
              seg.className = "seg seg-h right";
              cell.appendChild(seg);
            } else if (prev.r === r - 1 && prev.c === c) {
              const seg = document.createElement("div");
              seg.className = "seg seg-v up";
              cell.appendChild(seg);
            } else if (prev.r === r + 1 && prev.c === c) {
              const seg = document.createElement("div");
              seg.className = "seg seg-v down";
              cell.appendChild(seg);
            }
          }
        }

        if (tip && tip.r === r && tip.c === c) cell.classList.add("active");

        // walls on right / bottom edges of this cell
        if (c + 1 < size && isBlocked(p.walls, { r, c }, { r, c: c + 1 })) {
          const w = document.createElement("div");
          w.className = "wall wall-right";
          cell.appendChild(w);
        }
        if (r + 1 < size && isBlocked(p.walls, { r, c }, { r: r + 1, c })) {
          const w = document.createElement("div");
          w.className = "wall wall-bottom";
          cell.appendChild(w);
        }

        board.appendChild(cell);
      }
    }

    stage.innerHTML = "";
    stage.appendChild(board);
    bindZipPointerOnce();
  }

  function cellFromPoint(x, y) {
    const el = document.elementFromPoint(x, y);
    if (!el) return null;
    const cell = el.closest(".zip-cell");
    if (!cell) return null;
    return { r: +cell.dataset.r, c: +cell.dataset.c, el: cell };
  }

  function tryAdd(cell) {
    if (!cell || !state.zip) return;
    if (state.path.length >= 2) {
      const prev = state.path[state.path.length - 2];
      if (prev.r === cell.r && prev.c === cell.c) {
        state.path.pop();
        setStatus("");
        renderZip();
        return;
      }
    }
    const tip = state.path[state.path.length - 1];
    if (tip && tip.r === cell.r && tip.c === cell.c) return;

    const res = validateMove(state.zip, state.path, cell);
    if (!res.ok) {
      if (cell.el) {
        cell.el.classList.add("invalid");
        setTimeout(() => cell.el.classList.remove("invalid"), 200);
      }
      return;
    }
    state.path.push({ r: cell.r, c: cell.c });
    renderZip();
    if (isComplete(state.zip, state.path)) {
      setStatus("Complete", "win");
    }
  }

  function onZipDown(e) {
    if (state.game !== "zip") return;
    if (!e.target.closest(".zip-board")) return;
    e.preventDefault();
    state.drawing = true;
    const pt = e.touches ? e.touches[0] : e;
    tryAdd(cellFromPoint(pt.clientX, pt.clientY));
  }

  function onZipMove(e) {
    if (!state.drawing || state.game !== "zip") return;
    e.preventDefault();
    const pt = e.touches ? e.touches[0] : e;
    tryAdd(cellFromPoint(pt.clientX, pt.clientY));
  }

  function onZipUp() {
    state.drawing = false;
  }

  function bindZipPointerOnce() {
    if (bindZipPointerOnce.done) return;
    bindZipPointerOnce.done = true;
    document.addEventListener("mousedown", onZipDown);
    window.addEventListener("mousemove", onZipMove);
    window.addEventListener("mouseup", onZipUp);
    document.addEventListener("touchstart", onZipDown, { passive: false });
    window.addEventListener("touchmove", onZipMove, { passive: false });
    window.addEventListener("touchend", onZipUp);
  }

  function undoZip() {
    if (!state.path.length) return;
    state.path.pop();
    setStatus("");
    renderZip();
  }

  // ---------- Minesweeper UI ----------
  function startMines() {
    const cfg = MINE_SIZES[state.mineIdx];
    state.mine = makeMineField(cfg.size, cfg.mines);
    state.opened = new Set();
    state.flagged = new Set();
    state.mineOver = false;
    state.mineWon = false;
    setStatus(`${cfg.mines} mines`);
    renderMines();
  }

  function renderMines() {
    const m = state.mine;
    const wrap = document.createElement("div");
    const meta = document.createElement("div");
    meta.className = "mine-meta";
    meta.textContent = `Flags ${state.flagged.size}/${m.mineCount}`;
    wrap.appendChild(meta);

    const board = document.createElement("div");
    board.className = "mine-board";
    board.style.gridTemplateColumns = `repeat(${m.size}, var(--cell))`;

    for (let r = 0; r < m.size; r++) {
      for (let c = 0; c < m.size; c++) {
        const k = keyOf(r, c);
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "mine-cell";
        btn.dataset.r = r;
        btn.dataset.c = c;

        if (state.opened.has(k)) {
          btn.classList.add("open");
          if (m.counts[k] === -1) {
            btn.classList.add("boom");
            btn.textContent = "●";
          } else if (m.counts[k] > 0) {
            btn.classList.add("n" + m.counts[k]);
            btn.textContent = String(m.counts[k]);
          }
        } else if (state.flagged.has(k)) {
          btn.classList.add("flag");
          btn.textContent = "⚑";
        }

        btn.addEventListener("click", (e) => {
          e.preventDefault();
          openCell(r, c);
        });
        btn.addEventListener("contextmenu", (e) => {
          e.preventDefault();
          toggleFlag(r, c);
        });

        board.appendChild(btn);
      }
    }

    wrap.appendChild(board);
    stage.innerHTML = "";
    stage.appendChild(wrap);
  }

  function openCell(r, c) {
    if (state.mineOver || state.mineWon) return;
    const k = keyOf(r, c);
    if (state.flagged.has(k) || state.opened.has(k)) return;
    const m = state.mine;

    if (m.mines.has(k)) {
      // reveal all mines
      for (const mk of m.mines) state.opened.add(mk);
      state.mineOver = true;
      setStatus("Boom", "lose");
      renderMines();
      return;
    }

    // flood fill zeros
    const stack = [{ r, c }];
    while (stack.length) {
      const cur = stack.pop();
      const ck = keyOf(cur.r, cur.c);
      if (
        cur.r < 0 ||
        cur.c < 0 ||
        cur.r >= m.size ||
        cur.c >= m.size ||
        state.opened.has(ck) ||
        state.flagged.has(ck)
      )
        continue;
      state.opened.add(ck);
      if (m.counts[ck] === 0) {
        for (let dr = -1; dr <= 1; dr++) {
          for (let dc = -1; dc <= 1; dc++) {
            if (!dr && !dc) continue;
            stack.push({ r: cur.r + dr, c: cur.c + dc });
          }
        }
      }
    }

    checkMineWin();
    renderMines();
  }

  function toggleFlag(r, c) {
    if (state.mineOver || state.mineWon) return;
    const k = keyOf(r, c);
    if (state.opened.has(k)) return;
    if (state.flagged.has(k)) state.flagged.delete(k);
    else state.flagged.add(k);
    renderMines();
  }

  function checkMineWin() {
    const m = state.mine;
    const total = m.size * m.size;
    if (state.opened.size === total - m.mineCount) {
      state.mineWon = true;
      setStatus("Cleared", "win");
    }
  }

  // ---------- navigation ----------
  function switchGame(name) {
    state.game = name;
    document.querySelectorAll(".nav-item").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.game === name);
    });
    fillSizeSelect();
    if (name === "zip") startZip();
    else startMines();
  }

  function onNew() {
    if (state.game === "zip") startZip();
    else startMines();
  }

  function onSizeChange() {
    if (state.game === "zip") {
      state.zipSize = +sizeSelect.value;
      startZip();
    } else {
      state.mineIdx = +sizeSelect.value;
      startMines();
    }
  }

  // ---------- init ----------
  document.querySelectorAll(".nav-item").forEach((btn) => {
    btn.addEventListener("click", () => switchGame(btn.dataset.game));
  });
  $("btnNew").addEventListener("click", onNew);
  $("btnUndo").addEventListener("click", undoZip);
  sizeSelect.addEventListener("change", onSizeChange);

  window.addEventListener("keydown", (e) => {
    if (state.game !== "zip" || !state.zip) return;
    if (e.key === "z" && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      undoZip();
      return;
    }
    const map = {
      ArrowUp: [-1, 0],
      ArrowDown: [1, 0],
      ArrowLeft: [0, -1],
      ArrowRight: [0, 1],
    };
    if (!map[e.key]) return;
    e.preventDefault();
    if (!state.path.length) {
      tryAdd({ ...state.zip.checkpoints[1] });
      return;
    }
    const tip = state.path[state.path.length - 1];
    const [dr, dc] = map[e.key];
    tryAdd({ r: tip.r + dr, c: tip.c + dc });
  });

  fillSizeSelect();
  startZip();
})();
