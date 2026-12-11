/* Zip + Minesweeper — dark, board-focused */
(function () {
  "use strict";

  const ZIP_MIN = 4;
  const ZIP_MAX = 10;
  const MINE_SIZES = [8, 9, 10, 12, 16];

  const DIFFICULTIES = [
    { id: "easy", label: "Easy" },
    { id: "medium", label: "Medium" },
    { id: "hard", label: "Hard" },
    { id: "expert", label: "Expert" },
  ];

  // Zip: wall ratios are of non-solution edges; sparse checkpoints = harder
  const ZIP_DIFF = {
    easy: { walls: [0.1, 0.2], mutate: 1, gapDiv: 10 },
    medium: { walls: [0.35, 0.5], mutate: 3, gapDiv: 6 },
    hard: { walls: [0.6, 0.78], mutate: 5, gapDiv: 4 },
    expert: { walls: [0.82, 0.96], mutate: 7, gapDiv: 3 },
  };

  // Mines: denser boards on higher difficulty
  const MINE_DIFF = {
    easy: 0.14,
    medium: 0.2,
    hard: 0.3,
    expert: 0.38,
  };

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

  const HISTORY_KEY = "zip_history_v2";
  const HISTORY_MAX = 8;

  function computeCellPx(boardSize) {
    const content = document.querySelector(".content");
    const stageEl = document.getElementById("stage");
    const availW = Math.max(
      240,
      (stageEl?.clientWidth || content?.clientWidth || window.innerWidth - 400) - 16
    );
    const availH = Math.max(
      240,
      (stageEl?.clientHeight || content?.clientHeight || window.innerHeight - 80) - 16
    );
    const n = Math.max(4, boardSize || 6);
    const fit = Math.floor(Math.min(availW, availH) / n);
    // Prefer a comfortable cell; allow up to 56px when space allows
    return Math.max(28, Math.min(56, fit));
  }

  function ensureCellPx(boardSize, force = false) {
    if (!force && state.cellPx > 0 && state.cellForSize === boardSize) {
      return state.cellPx;
    }
    const cs = computeCellPx(boardSize);
    state.cellPx = cs;
    state.cellForSize = boardSize;
    document.documentElement.style.setProperty("--cell", `${cs}px`);
    return cs;
  }

  function loadHistory() {
    try {
      const raw = localStorage.getItem(HISTORY_KEY);
      const list = raw ? JSON.parse(raw) : [];
      return Array.isArray(list) ? list : [];
    } catch {
      return [];
    }
  }

  function saveHistory(list) {
    localStorage.setItem(HISTORY_KEY, JSON.stringify(list.slice(0, HISTORY_MAX)));
  }

  function serializePuzzle(p) {
    return {
      size: p.size,
      difficulty: p.difficulty,
      checkpoints: p.checkpoints,
      numberAt: p.numberAt,
      checkpointCount: p.checkpointCount,
      walls: [...p.walls],
      solution: p.solution,
      seed: p.seed,
    };
  }

  function restorePuzzle(data) {
    return {
      size: data.size,
      difficulty: data.difficulty,
      checkpoints: data.checkpoints,
      numberAt: data.numberAt,
      checkpointCount: data.checkpointCount,
      walls: new Set(data.walls || []),
      solution: data.solution,
      seed: data.seed,
    };
  }

  function captureZipThumb(puzzle, path) {
    const size = puzzle.size;
    const cs = 20;
    const canvas = document.createElement("canvas");
    canvas.width = size * cs;
    canvas.height = size * cs;
    const ctx = canvas.getContext("2d");
    const styles = getComputedStyle(document.documentElement);
    const panel = styles.getPropertyValue("--panel").trim() || "#22262b";
    const border = styles.getPropertyValue("--border").trim() || "#3a3f46";
    const pathColor = styles.getPropertyValue("--path").trim() || "#6dda8b";
    const pathSoft = styles.getPropertyValue("--path-soft").trim() || "rgba(109,218,139,0.22)";
    const wall = styles.getPropertyValue("--wall").trim() || "#f3f2ef";
    const numBg = styles.getPropertyValue("--num-bg").trim() || "#f3f2ef";
    const numFg = styles.getPropertyValue("--num-fg").trim() || "#1b1f23";

    ctx.fillStyle = panel;
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    const pathSet = new Set((path || []).map((p) => keyOf(p.r, p.c)));
    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        const x = c * cs;
        const y = r * cs;
        if (pathSet.has(keyOf(r, c))) {
          ctx.fillStyle = pathSoft;
          ctx.fillRect(x, y, cs, cs);
        }
        ctx.strokeStyle = border;
        ctx.lineWidth = 1;
        ctx.strokeRect(x + 0.5, y + 0.5, cs - 1, cs - 1);
      }
    }

    if (path && path.length > 1) {
      ctx.strokeStyle = pathColor;
      ctx.lineWidth = Math.max(3, cs * 0.22);
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.beginPath();
      path.forEach((p, i) => {
        const x = (p.c + 0.5) * cs;
        const y = (p.r + 0.5) * cs;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.stroke();
    }

    for (const edge of puzzle.walls) {
      const [a, b] = edge.split("|");
      const [r1, c1] = a.split(",").map(Number);
      const [r2, c2] = b.split(",").map(Number);
      ctx.fillStyle = wall;
      if (r1 === r2) {
        const c = Math.max(c1, c2);
        ctx.fillRect(c * cs - 1, r1 * cs + cs * 0.22, 2, cs * 0.56);
      } else {
        const r = Math.max(r1, r2);
        ctx.fillRect(c1 * cs + cs * 0.22, r * cs - 1, cs * 0.56, 2);
      }
    }

    Object.keys(puzzle.numberAt || {}).forEach((k) => {
      const { r, c } = parseKey(k);
      const num = puzzle.numberAt[k];
      const cx = (c + 0.5) * cs;
      const cy = (r + 0.5) * cs;
      const rad = cs * 0.28;
      ctx.fillStyle = numBg;
      ctx.beginPath();
      ctx.arc(cx, cy, rad, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = numFg;
      ctx.font = `bold ${Math.max(8, cs * 0.32)}px sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(String(num), cx, cy + 0.5);
    });

    return canvas.toDataURL("image/png");
  }

  function pushZipHistory(entry) {
    const list = loadHistory().filter((h) => h.id !== entry.id);
    list.unshift(entry);
    saveHistory(list);
    renderHistory();
  }

  function deleteZipHistory(id) {
    const list = loadHistory().filter((h) => h.id !== id);
    saveHistory(list);
    if (state.activeHistoryId === id) state.activeHistoryId = null;
    renderHistory();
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

  function generatePath(size, rng, mutateMult) {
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
    best = mutatePath(best, size, rng, size * size * mutateMult);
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

  function checkpointCountFor(size, diff, rng) {
    const cap = size * size - 1;
    // Dense guidance on easy; near start/end-only on expert
    const ranges = {
      easy: [Math.max(5, Math.round(size * 1.4)), Math.max(6, Math.round(size * 2.0))],
      medium: [Math.max(4, Math.round(size * 0.8)), Math.max(5, Math.round(size * 1.1))],
      hard: [3, Math.max(3, Math.round(size * 0.5))],
      expert: [3, Math.min(4, Math.max(3, Math.floor(size * 0.35)))],
    };
    const [lo, hi] = ranges[diff] || ranges.medium;
    return randInt(rng, Math.min(lo, cap), Math.min(Math.max(lo, hi), cap));
  }

  function pickCheckpoints(solution, count, rng, diff) {
    const n = solution.length;
    const indices = [0];
    const mids = [];
    for (let i = 1; i < n - 1; i++) mids.push(i);

    const picks = [];
    const need = Math.max(0, count - 2);
    const sorted = shuffle(rng, mids);
    const gapDiv = (ZIP_DIFF[diff] || ZIP_DIFF.medium).gapDiv;
    const minGap = Math.max(2, Math.floor(n / gapDiv));
    for (const idx of sorted) {
      if (picks.length >= need) break;
      if (picks.every((p) => Math.abs(p - idx) >= minGap)) picks.push(idx);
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

  function generateWalls(size, solution, diff, rng) {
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
    const cfg = ZIP_DIFF[diff] || ZIP_DIFF.medium;
    const lo = Math.floor(candidates.length * cfg.walls[0]);
    const hi = Math.floor(candidates.length * cfg.walls[1]);
    const count = randInt(rng, lo, Math.max(lo, hi));
    return new Set(shuffle(rng, candidates).slice(0, Math.min(count, candidates.length)));
  }

  function makeZipPuzzle(size, difficulty) {
    const diff = ZIP_DIFF[difficulty] ? difficulty : "medium";
    const seed = `zip-${size}-${diff}-${Date.now()}-${Math.random()}`;
    const rng = createRng(seed);
    const solution = generatePath(size, rng, ZIP_DIFF[diff].mutate);
    const cpN = checkpointCountFor(size, diff, rng);
    const { checkpoints, numberAt, checkpointCount } = pickCheckpoints(
      solution,
      cpN,
      rng,
      diff
    );
    const walls = generateWalls(size, solution, diff, rng);
    return {
      size,
      difficulty: diff,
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

  /** Smooth SVG path through cell centers with rounded corners */
  function buildSmoothPathD(cells, cs) {
    if (!cells.length) return "";
    const pts = cells.map((p) => ({
      x: (p.c + 0.5) * cs,
      y: (p.r + 0.5) * cs,
    }));
    if (pts.length === 1) return `M ${pts[0].x} ${pts[0].y}`;

    const radius = Math.min(cs * 0.42, 20);
    let d = `M ${pts[0].x} ${pts[0].y}`;

    for (let i = 1; i < pts.length - 1; i++) {
      const prev = pts[i - 1];
      const cur = pts[i];
      const next = pts[i + 1];
      const dx1 = cur.x - prev.x;
      const dy1 = cur.y - prev.y;
      const dx2 = next.x - cur.x;
      const dy2 = next.y - cur.y;
      const len1 = Math.hypot(dx1, dy1) || 1;
      const len2 = Math.hypot(dx2, dy2) || 1;
      const turning = Math.abs(dx1 * dy2 - dy1 * dx2) > 0.01;

      if (!turning) {
        d += ` L ${cur.x} ${cur.y}`;
        continue;
      }

      const r = Math.min(radius, len1 / 2, len2 / 2);
      const ax = cur.x - (dx1 / len1) * r;
      const ay = cur.y - (dy1 / len1) * r;
      const bx = cur.x + (dx2 / len2) * r;
      const by = cur.y + (dy2 / len2) * r;
      d += ` L ${ax} ${ay} Q ${cur.x} ${cur.y} ${bx} ${by}`;
    }

    const last = pts[pts.length - 1];
    d += ` L ${last.x} ${last.y}`;
    return d;
  }

  // ---------- Minesweeper ----------
  function mineCountFor(size, difficulty) {
    const density = MINE_DIFF[difficulty] || MINE_DIFF.medium;
    const n = Math.round(size * size * density);
    return Math.max(1, Math.min(n, size * size - 1));
  }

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
    mineSize: 8,
    difficulty: "medium",
    color: "green",
    zip: null,
    path: [],
    drawing: false,
    mine: null,
    opened: new Set(),
    flagged: new Set(),
    mineOver: false,
    mineWon: false,
    zipWon: false,
    cellPx: 0,
    cellForSize: 0,
    activeHistoryId: null,
  };

  const stage = $("stage");
  const statusEl = $("status");
  const congratsEl = $("congrats");
  const sizeSelect = $("sizeSelect");
  const diffSelect = $("diffSelect");
  const colorSelect = $("colorSelect");
  const btnUndo = $("btnUndo");
  const historySidebar = $("historySidebar");
  const historyList = $("historyList");
  const historyEmpty = $("historyEmpty");
  const shell = document.querySelector(".shell");

  function applyColor(color) {
    state.color = color;
    document.documentElement.setAttribute("data-color", color);
    if (colorSelect) colorSelect.value = color;
  }

  function setStatus(msg, cls = "") {
    statusEl.textContent = msg || "";
    statusEl.className = "status" + (cls ? " " + cls : "");
  }

  function setCongrats(on, text = "Congratulations!") {
    if (!congratsEl) return;
    congratsEl.classList.toggle("is-on", !!on);
    if (on) congratsEl.textContent = text;
  }

  function renderHistory() {
    const list = loadHistory();
    historyList.innerHTML = "";
    historyEmpty.hidden = list.length > 0;
    list.slice(0, HISTORY_MAX).forEach((item) => {
      const row = document.createElement("div");
      row.className =
        "history-item" + (state.activeHistoryId === item.id ? " is-active" : "");
      row.title = `${item.size}×${item.size} · ${item.difficultyLabel || item.difficulty}`;

      const img = document.createElement("img");
      img.className = "hi-thumb";
      img.alt = "Completed Zip board";
      img.src = item.thumb || "";
      img.draggable = false;

      const rowMeta = document.createElement("div");
      rowMeta.className = "hi-row";
      const meta = document.createElement("div");
      meta.className = "hi-meta";
      meta.textContent = item.when || "";
      const del = document.createElement("button");
      del.type = "button";
      del.className = "hi-del";
      del.title = "Delete";
      del.setAttribute("aria-label", "Delete history item");
      del.textContent = "✕";
      del.addEventListener("click", (e) => {
        e.stopPropagation();
        deleteZipHistory(item.id);
      });
      rowMeta.appendChild(meta);
      rowMeta.appendChild(del);

      row.appendChild(img);
      row.appendChild(rowMeta);
      row.addEventListener("click", () => loadZipFromHistory(item));
      historyList.appendChild(row);
    });
  }

  function loadZipFromHistory(item) {
    if (!item?.puzzle) return;
    state.game = "zip";
    document.querySelectorAll(".nav-item").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.game === "zip");
    });
    state.zip = restorePuzzle(item.puzzle);
    state.zipSize = state.zip.size;
    state.difficulty = state.zip.difficulty || state.difficulty;
    state.path = (item.path || []).map((p) => ({ r: p.r, c: p.c }));
    state.zipWon = isComplete(state.zip, state.path);
    state.activeHistoryId = item.id;
    setStatus("");
    setCongrats(state.zipWon, "Congratulations!");
    fillControls();
    ensureCellPx(state.zip.size, true);
    renderZip();
    renderHistory();
  }

  function syncSidePanels() {
    const zip = state.game === "zip";
    historySidebar.hidden = !zip;
    shell.classList.toggle("no-history", !zip);
    btnUndo.hidden = !zip;
  }

  function fillControls() {
    sizeSelect.innerHTML = "";
    if (state.game === "zip") {
      for (let n = ZIP_MIN; n <= ZIP_MAX; n++) {
        const opt = document.createElement("option");
        opt.value = String(n);
        opt.textContent = `${n}×${n}`;
        if (n === state.zipSize) opt.selected = true;
        sizeSelect.appendChild(opt);
      }
    } else {
      MINE_SIZES.forEach((n) => {
        const opt = document.createElement("option");
        opt.value = String(n);
        opt.textContent = `${n}×${n}`;
        if (n === state.mineSize) opt.selected = true;
        sizeSelect.appendChild(opt);
      });
    }

    diffSelect.innerHTML = "";
    DIFFICULTIES.forEach((d) => {
      const opt = document.createElement("option");
      opt.value = d.id;
      opt.textContent = d.label;
      if (d.id === state.difficulty) opt.selected = true;
      diffSelect.appendChild(opt);
    });
    syncSidePanels();
  }

  // ---------- ZIP UI ----------
  function startZip(fresh = true) {
    if (fresh || !state.zip) {
      state.zip = makeZipPuzzle(state.zipSize, state.difficulty);
      state.activeHistoryId = null;
    }
    state.path = [];
    state.zipWon = false;
    setStatus("");
    setCongrats(false);
    ensureCellPx(state.zip.size, true);
    renderZip();
    renderHistory();
  }

  function renderZip() {
    const p = state.zip;
    const size = p.size;
    const cs = ensureCellPx(size, false);

    const wrap = document.createElement("div");
    wrap.className = "zip-wrap";
    wrap.id = "zipBoard";

    const board = document.createElement("div");
    board.className = "zip-board";
    board.style.gridTemplateColumns = `repeat(${size}, ${cs}px)`;
    board.style.gridTemplateRows = `repeat(${size}, ${cs}px)`;

    const pathSet = new Set(state.path.map((c) => keyOf(c.r, c.c)));
    const nextNum = maxCpOnPath(p, state.path) + 1;
    const nextCp = p.checkpoints[nextNum];
    const tip = state.path[state.path.length - 1];

    const wallsLayer = document.createElement("div");
    wallsLayer.className = "zip-walls";
    wallsLayer.style.width = `${size * cs}px`;
    wallsLayer.style.height = `${size * cs}px`;

    const numsLayer = document.createElement("div");
    numsLayer.className = "zip-nums";
    numsLayer.style.width = `${size * cs}px`;
    numsLayer.style.height = `${size * cs}px`;

    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        const cell = document.createElement("div");
        cell.className = "zip-cell";
        cell.style.width = `${cs}px`;
        cell.style.height = `${cs}px`;
        cell.dataset.r = r;
        cell.dataset.c = c;
        if (c === size - 1) cell.classList.add("edge-right");
        if (r === size - 1) cell.classList.add("edge-bottom");

        const k = keyOf(r, c);
        if (pathSet.has(k)) cell.classList.add("in-path");
        if (tip && tip.r === r && tip.c === c) cell.classList.add("active");
        board.appendChild(cell);

        if (c + 1 < size && isBlocked(p.walls, { r, c }, { r, c: c + 1 })) {
          const w = document.createElement("div");
          w.className = "wall wall-right";
          w.style.left = `${(c + 1) * cs - 2}px`;
          w.style.top = `${r * cs + cs * 0.19}px`;
          w.style.height = `${cs * 0.62}px`;
          wallsLayer.appendChild(w);
        }
        if (r + 1 < size && isBlocked(p.walls, { r, c }, { r: r + 1, c })) {
          const w = document.createElement("div");
          w.className = "wall wall-bottom";
          w.style.top = `${(r + 1) * cs - 2}px`;
          w.style.left = `${c * cs + cs * 0.19}px`;
          w.style.width = `${cs * 0.62}px`;
          wallsLayer.appendChild(w);
        }

        const num = p.numberAt[k];
        if (num != null) {
          const chip = document.createElement("span");
          chip.className = "num";
          chip.textContent = String(num);
          chip.style.left = `${c * cs}px`;
          chip.style.top = `${r * cs}px`;
          chip.style.width = `${cs * 0.58}px`;
          chip.style.height = `${cs * 0.58}px`;
          chip.style.marginLeft = `${cs * 0.21}px`;
          chip.style.marginTop = `${cs * 0.21}px`;
          if (nextCp && nextCp.r === r && nextCp.c === c) chip.classList.add("next");
          numsLayer.appendChild(chip);
        }
      }
    }

    const svgNS = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(svgNS, "svg");
    svg.classList.add("zip-path-svg");
    svg.setAttribute("viewBox", `0 0 ${size * cs} ${size * cs}`);
    svg.setAttribute("width", String(size * cs));
    svg.setAttribute("height", String(size * cs));

    if (state.path.length) {
      const pathEl = document.createElementNS(svgNS, "path");
      pathEl.setAttribute("class", "path-stroke");
      pathEl.setAttribute("d", buildSmoothPathD(state.path, cs));
      svg.appendChild(pathEl);
    }

    wrap.appendChild(board);
    wrap.appendChild(svg);
    wrap.appendChild(wallsLayer);
    wrap.appendChild(numsLayer);
    stage.innerHTML = "";
    stage.appendChild(wrap);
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
    if (state.zipWon) return;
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
      state.zipWon = true;
      setStatus("");
      setCongrats(true, "Congratulations!");
      const diffId = state.zip.difficulty || state.difficulty;
      const diffLabel =
        DIFFICULTIES.find((d) => d.id === diffId)?.label || diffId;
      const id = `zip-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const entry = {
        id,
        size: state.zip.size,
        difficulty: diffId,
        difficultyLabel: diffLabel,
        when: new Date().toLocaleString(undefined, {
          month: "short",
          day: "numeric",
          hour: "2-digit",
          minute: "2-digit",
        }),
        thumb: captureZipThumb(state.zip, state.path),
        puzzle: serializePuzzle(state.zip),
        path: state.path.map((p) => ({ r: p.r, c: p.c })),
      };
      state.activeHistoryId = id;
      pushZipHistory(entry);
    }
  }

  function onZipDown(e) {
    if (state.game !== "zip") return;
    if (!e.target.closest("#zipBoard")) return;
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
    if (!state.path.length || state.zipWon) return;
    state.path.pop();
    setStatus("");
    setCongrats(false);
    renderZip();
  }

  // ---------- Minesweeper UI ----------
  function startMines(fresh = true) {
    if (fresh || !state.mine) {
      const mines = mineCountFor(state.mineSize, state.difficulty);
      state.mine = makeMineField(state.mineSize, mines);
    }
    state.opened = new Set();
    state.flagged = new Set();
    state.mineOver = false;
    state.mineWon = false;
    setStatus(
      `${state.mine.mineCount} mines · ${DIFFICULTIES.find((d) => d.id === state.difficulty)?.label || ""}`
    );
    setCongrats(false);
    ensureCellPx(state.mine.size, true);
    renderMines();
  }

  function renderMines() {
    const m = state.mine;
    const cs = ensureCellPx(m.size, false);

    const wrap = document.createElement("div");
    const meta = document.createElement("div");
    meta.className = "mine-meta";
    meta.textContent = `Flags ${state.flagged.size}/${m.mineCount}`;
    wrap.appendChild(meta);

    const board = document.createElement("div");
    board.className = "mine-board";
    board.style.gridTemplateColumns = `repeat(${m.size}, ${cs}px)`;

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
      for (const mk of m.mines) state.opened.add(mk);
      state.mineOver = true;
      setStatus("Boom", "lose");
      setCongrats(false);
      renderMines();
      return;
    }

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
      setStatus("");
      setCongrats(true, "Congratulations!");
    }
  }

  // ---------- navigation ----------
  function switchGame(name) {
    state.game = name;
    document.querySelectorAll(".nav-item").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.game === name);
    });
    fillControls();
    if (name === "zip") startZip();
    else startMines();
  }

  function onNew() {
    if (state.game === "zip") startZip(true);
    else startMines(true);
  }

  function onRestart() {
    if (state.game === "zip") startZip(false);
    else startMines(false);
  }

  function onSizeChange() {
    if (state.game === "zip") {
      state.zipSize = +sizeSelect.value;
      startZip(true);
    } else {
      state.mineSize = +sizeSelect.value;
      startMines(true);
    }
  }

  function onDiffChange() {
    state.difficulty = diffSelect.value;
    if (state.game === "zip") startZip(true);
    else startMines(true);
  }

  function onColorChange() {
    applyColor(colorSelect.value);
  }

  // ---------- init ----------
  document.querySelectorAll(".nav-item").forEach((btn) => {
    btn.addEventListener("click", () => switchGame(btn.dataset.game));
  });
  $("btnNew").addEventListener("click", onNew);
  $("btnRestart").addEventListener("click", onRestart);
  $("btnUndo").addEventListener("click", undoZip);
  sizeSelect.addEventListener("change", onSizeChange);
  diffSelect.addEventListener("change", onDiffChange);
  colorSelect.addEventListener("change", onColorChange);
  let resizeTimer = null;
  window.addEventListener("resize", () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      if (state.game === "zip" && state.zip) {
        ensureCellPx(state.zip.size, true);
        renderZip();
      } else if (state.game === "mines" && state.mine) {
        ensureCellPx(state.mine.size, true);
        renderMines();
      }
    }, 120);
  });

  window.addEventListener("keydown", (e) => {
    if (state.game !== "zip" || !state.zip || state.zipWon) return;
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

  applyColor(state.color);
  fillControls();
  renderHistory();
  startZip();
})();
