// worktrees: the Map's model, with no Herdr import so tests/ runs it. Git's worktree list and gh's
// PR list come in as text; lanes come out: the trunk, each live worktree's branch, and the branches
// shipped lately, each with its stage, its events in time and the agents working in it.

/** @typedef {{ path: string, branch: string | null, head: string, prunable: boolean }} Worktree */
/** @typedef {{ number: number, branch: string, state: "draft" | "open" | "merged" | "closed", openedAt: number, closedAt: number | null, url: string }} Pr */
/** @typedef {{ address: string, pane?: string | null, parent?: string | null, status?: string, folder?: string | null }} Member */
/** @typedef {{ kind: "fork" | "pr" | "merged" | "closed", at: number }} LaneEvent */
/**
 * @typedef {{ id: string, repo: string, branch: string | null, trunk: boolean, worktree: string | null,
 *   forkAt: number | null, lastAt: number | null, ahead: number, behind: number, pr: Pr | null,
 *   members: Member[], stage: keyof typeof STAGE, asking: boolean, events: LaneEvent[] }} Lane
 */

const DAY = 86400000;
const HOUR = 3600000;

/**
 * Where a branch stands. `word` is the pieces spaced() sets apart, `hue` a palette key. A lane whose
 * agent is blocked reads ASKING instead, whatever its stage.
 */
export const STAGE = {
  trunk: { word: () => ["Trunk"], hue: "text" },
  working: { word: () => ["Working"], hue: "flow" },
  review: { word: (l) => [l.pr?.state === "draft" ? "PR draft" : "PR open"], hue: "text" },
  cleanup: { word: (l) => [l.pr?.state === "closed" ? "Closed" : "Merged", "cleanup due"], hue: "fresh" },
  removed: { word: () => ["Removed"], hue: "muted" },
};
export const ASKING = { word: () => ["Needs you"], hue: "signal" };

/** The row a lane reads as: the asking overlay first, then its stage. */
export const look = (lane) => (lane.asking ? ASKING : STAGE[lane.stage]);

/** `git worktree list --porcelain` → the checkouts on disk. Bare entries have no checkout and drop out. */
export function parseWorktrees(text) {
  const out = [];
  for (const block of String(text ?? "").replace(/\r/g, "").split(/\n\s*\n/)) {
    const lines = block.split("\n").filter(Boolean);
    const path = lines.find((l) => l.startsWith("worktree "))?.slice(9);
    if (!path || lines.includes("bare")) continue;
    const branch = lines.find((l) => l.startsWith("branch "))?.slice(7).replace(/^refs\/heads\//, "") ?? null;
    out.push({ path, branch, head: lines.find((l) => l.startsWith("HEAD "))?.slice(5) ?? "", prunable: lines.some((l) => l === "prunable" || l.startsWith("prunable ")) });
  }
  return out;
}

const ms = (iso) => {
  const t = iso ? Date.parse(iso) : NaN;
  return Number.isFinite(t) && t > 0 ? t : null;
};

/** `gh pr list --json number,headRefName,state,isDraft,createdAt,mergedAt,closedAt,url` → PRs. Anything unreadable is none. */
export function parsePrs(text) {
  let list;
  try { list = JSON.parse(text); } catch { return []; }
  if (!Array.isArray(list)) return [];
  return list.filter((p) => p && typeof p.number === "number" && p.headRefName).map((p) => {
    const s = String(p.state ?? "").toUpperCase();
    const state = s === "MERGED" ? "merged" : s === "CLOSED" ? "closed" : p.isDraft ? "draft" : "open";
    return { number: p.number, branch: p.headRefName, state, openedAt: ms(p.createdAt) ?? 0, closedAt: state === "merged" ? ms(p.mergedAt) ?? ms(p.closedAt) : state === "closed" ? ms(p.closedAt) : null, url: p.url ?? "" };
  });
}

const norm = (p) => String(p ?? "").replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();
const inside = (folder, dir) => folder === dir || folder.startsWith(`${dir}/`);

/** The live worktree a folder is in: the longest path that holds it, or null. */
export function worktreeOf(folder, paths) {
  const f = norm(folder);
  if (!f) return null;
  let best = null;
  for (const p of paths) if (inside(f, norm(p)) && (!best || norm(p).length > norm(best).length)) best = p;
  return best;
}

// A member without a folder of its own (an hc child has no pane) works where its parent does.
function folderOf(m, byAddress) {
  for (let at = m, hops = 0; at && hops < 16; at = at.parent ? byAddress.get(at.parent) : null, hops++) if (at.folder) return at.folder;
  return null;
}

// The newest PR for a branch speaks for it.
function prFor(branch, prs) {
  let best = null;
  for (const p of prs) if (p.branch === branch && (!best || p.openedAt > best.openedAt)) best = p;
  return best;
}

function eventsOf(forkAt, pr) {
  const ev = [];
  if (forkAt != null) ev.push({ kind: "fork", at: forkAt });
  if (pr) ev.push({ kind: "pr", at: pr.openedAt });
  if (pr?.closedAt != null) ev.push({ kind: pr.state === "merged" ? "merged" : "closed", at: pr.closedAt });
  return ev.sort((a, b) => a.at - b.at);
}

/**
 * One repo's lanes, in the order both views draw them: the trunk, live branches by latest commit,
 * then shipped branches by when they shipped. A shipped branch whose worktree is gone shows for
 * `shippedWithin` ms, at most `maxShipped` of them; one still on disk shows until it is removed.
 * A closed, unmerged PR with no worktree is dropped. Members working outside every worktree are not on any lane.
 */
export function buildLanes({ repo, trunk, worktrees, info = {}, prs = [], members = [], now, shippedWithin = 7 * DAY, maxShipped = 4 }) {
  const live = worktrees.filter((w) => !w.prunable);
  const byAddress = new Map(members.map((m) => [m.address, m]));
  const crew = new Map();
  for (const m of members) {
    const at = worktreeOf(folderOf(m, byAddress), live.map((w) => w.path));
    if (at) crew.set(norm(at), [...(crew.get(norm(at)) ?? []), m]);
  }
  const asking = (ms) => ms.some((m) => m.status === "blocked");
  const lane = (fields) => {
    const l = { repo, ahead: 0, behind: 0, forkAt: null, lastAt: null, pr: null, members: [], worktree: null, ...fields };
    return { ...l, id: `${repo}#${l.branch ?? l.worktree}`, asking: asking(l.members), events: l.trunk ? [] : eventsOf(l.forkAt, l.pr) };
  };

  const trunkTree = live.find((w) => w.branch === trunk) ?? null;
  const head = lane({ branch: trunk, trunk: true, stage: "trunk", worktree: trunkTree?.path ?? null, members: trunkTree ? crew.get(norm(trunkTree.path)) ?? [] : [] });

  const onDisk = live.filter((w) => w !== trunkTree);
  const branches = new Set(onDisk.map((w) => w.branch).filter(Boolean));
  const active = [], shipped = [];
  for (const w of onDisk) {
    const i = (w.branch && info[w.branch]) ?? {};
    const pr = w.branch ? prFor(w.branch, prs) : null;
    const stage = !pr ? "working" : pr.state === "draft" || pr.state === "open" ? "review" : "cleanup";
    const l = lane({ branch: w.branch, trunk: false, stage, worktree: w.path, pr, members: crew.get(norm(w.path)) ?? [], forkAt: i.forkAt ?? null, lastAt: i.lastAt ?? null, ahead: i.ahead ?? 0, behind: i.behind ?? 0 });
    (stage === "cleanup" ? shipped : active).push(l);
  }
  const gone = [...new Set(prs.map((p) => p.branch))]
    .filter((b) => b !== trunk && !branches.has(b))
    .map((b) => prFor(b, prs))
    .filter((p) => p.state === "merged" && p.closedAt != null && now - p.closedAt <= shippedWithin)
    .sort((a, b) => b.closedAt - a.closedAt)
    .slice(0, maxShipped)
    .map((p) => lane({ branch: p.branch, trunk: false, stage: "removed", pr: p, forkAt: p.openedAt, lastAt: p.closedAt }));
  shipped.push(...gone);

  active.sort((a, b) => (b.lastAt ?? -Infinity) - (a.lastAt ?? -Infinity));
  shipped.sort((a, b) => (b.pr?.closedAt ?? 0) - (a.pr?.closedAt ?? 0));
  return [head, ...active, ...shipped];
}

const PHASE = { fork: "work", pr: "review", merged: "merged", closed: "merged" };

/** A lane's rail in time: each phase from its event to the next, the last one to `now`. */
export function phases(lane, now) {
  const ev = lane.events.filter((e) => e.at <= now);
  return ev.map((e, i) => ({ from: e.at, to: i + 1 < ev.length ? ev[i + 1].at : now, phase: PHASE[e.kind] }))
    .filter((p, i, all) => p.to > p.from || i === all.length - 1);
}

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const pad2 = (n) => String(n).padStart(2, "0");
const HOUR_STEPS = [1, 2, 3, 4, 6, 12];

/**
 * The wide map's x axis: linear from the earliest fork (no earlier than a week ago) to now, and the
 * ticks inside it: hours when it spans a day or less, else days, each with a short label.
 */
export function timeAxis(lanes, now, x0, x1) {
  const starts = lanes.flatMap((l) => l.events.map((e) => e.at)).filter((t) => t < now);
  const start = Math.max(now - 7 * DAY, Math.min(now - HOUR, ...starts));
  const span = now - start;
  const x = (t) => x0 + ((Math.min(now, Math.max(start, t)) - start) / span) * (x1 - x0);
  const ticks = [];
  if (span <= DAY) {
    const step = (HOUR_STEPS.find((h) => span / (h * HOUR) <= 6) ?? 12) * HOUR;
    const d = new Date(start);
    d.setMinutes(0, 0, 0);
    for (let t = d.getTime(); t <= now; t += HOUR) {
      const at = new Date(t);
      if (t > start && at.getHours() % (step / HOUR) === 0) ticks.push({ at: t, label: `${pad2(at.getHours())}:00` });
    }
  } else {
    const d = new Date(start);
    d.setHours(0, 0, 0, 0);
    for (d.setDate(d.getDate() + 1); d.getTime() <= now; d.setDate(d.getDate() + 1)) ticks.push({ at: d.getTime(), label: DAYS[d.getDay()] });
  }
  return { x, start, ticks };
}

/** A time as the wide map's pin labels read it: the hour today, else the weekday. */
export function clock(t, now) {
  const d = new Date(t), n = new Date(now);
  return d.toDateString() === n.toDateString() ? `${pad2(d.getHours())}:${pad2(d.getMinutes())}` : DAYS[d.getDay()];
}
