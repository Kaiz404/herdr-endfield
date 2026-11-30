// map: every git worktree of the repos the open panes are in, as branch rails off the trunk, with
// the agents working in each at its tip. Two roles draw it: `map`, the right panel's rails (now at
// the top, each worktree a lane forking off the trunk), and `mapwide`, the same lanes laid along a
// time axis over the work area, a work-stack child like the report. Clicking a lane in either one
// selects it in both (shared "endfield.map.sel"). The model is worktrees.js; this file reads git
// and gh into it and draws it.

import { div, svg } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { panes, spaces, layout, shared, setShared, exec, checking, window as appWindow } from "herdr";
import { palette, root, chip, statusMark, micro, wide, spaced, pad2, path, pill, hatch, hazard, ticks, barcode, growDisc, find, Entrance, ASSETS, modPx } from "./kit.js";
import { roster } from "./roster.js";
import { rank } from "./fleet.js";
import { REPORT, toggleMap, goTo } from "./report.js";
import { parseWorktrees, parsePrs, buildLanes, phases, timeAxis, clock, look } from "./worktrees.js";

const KEY = "endfield.map";
const SEL = "endfield.map.sel";
const POLL_MS = 20000;
const FRESH_MS = 15000;
const GIT = { timeout: 10000 };
const GH = ["pr", "list", "--state", "all", "--limit", "30", "--json", "number,headRefName,state,isDraft,createdAt,mergedAt,closedAt,url"];

// One store for every copy (module code is shared): what git and gh said, per repo.
// tops: a folder's repo ({on, top, common, name}), or null when it is in none. info: a branch's
// fork and drift, kept while its tip and the trunk's stay where they were.
const STORE = { repos: [], loaded: false, busy: null, at: 0, sig: "", tops: new Map(), info: new Map() };

const git = (args, { cwd, on }) => exec("git", args, { cwd, on, ...GIT }).catch(() => ({ code: -1, stdout: "", stderr: "" }));
const line = (r) => (r.code === 0 ? r.stdout.trim() : "");
const repoName = (common) => {
  const c = common.replace(/[\\/]+$/, "");
  const parts = (c.endsWith("/.git") ? c.slice(0, -5) : c).split(/[\\/]/);
  return parts.pop().replace(/\.git$/, "");
};

async function locate(key, { on, cwd }) {
  const [top, common] = await Promise.all([
    git(["rev-parse", "--path-format=absolute", "--show-toplevel"], { cwd, on }),
    git(["rev-parse", "--path-format=absolute", "--git-common-dir"], { cwd, on }),
  ]);
  if (top.code === 0 && common.code === 0) STORE.tops.set(key, { on, top: line(top), common: line(common), name: repoName(line(common)) });
  else if (/not a git repository/i.test(top.stderr + common.stderr)) STORE.tops.set(key, null);
}

async function branchInfo(repo, branch, head, base, baseSha) {
  const key = JSON.stringify([repo.on, repo.common, branch, head, baseSha]);
  if (STORE.info.has(key)) return STORE.info.get(key);
  const ref = `refs/heads/${branch}`;
  const [mb, tip, lr] = await Promise.all([
    git(["merge-base", base, ref], { cwd: repo.top, on: repo.on }),
    git(["log", "-1", "--format=%ct", ref], { cwd: repo.top, on: repo.on }),
    git(["rev-list", "--left-right", "--count", `${base}...${ref}`], { cwd: repo.top, on: repo.on }),
  ]);
  const fork = line(mb) ? await git(["log", "-1", "--format=%ct", line(mb)], { cwd: repo.top, on: repo.on }) : null;
  const secs = (r) => (r && Number(line(r)) ? Number(line(r)) * 1000 : null);
  const [behind, ahead] = line(lr) ? line(lr).split(/\s+/).map(Number) : [0, 0];
  const info = { forkAt: secs(fork), lastAt: secs(tip), ahead: ahead || 0, behind: behind || 0 };
  if (mb.code === 0 && tip.code === 0 && lr.code === 0) STORE.info.set(key, info);
  return info;
}

async function readRepo(t) {
  const list = await git(["worktree", "list", "--porcelain"], { cwd: t.top, on: t.on });
  if (list.code !== 0) return null;
  const worktrees = parseWorktrees(list.stdout);
  const main = worktrees[0]?.path ?? t.top;
  const origin = line(await git(["symbolic-ref", "--short", "refs/remotes/origin/HEAD"], { cwd: main, on: t.on }));
  const trunk = origin ? origin.replace(/^origin\//, "") : worktrees[0]?.branch ?? null;
  if (!trunk) return null;
  const base = origin ? `refs/remotes/${origin}` : `refs/heads/${trunk}`;
  const baseSha = line(await git(["rev-parse", base], { cwd: main, on: t.on }));
  const repo = { ...t, top: main };
  const info = {};
  await Promise.all(worktrees.filter((w) => w.branch && w.branch !== trunk && !w.prunable)
    .map(async (w) => { info[w.branch] = await branchInfo(repo, w.branch, w.head, base, baseSha); }));
  const pr = await exec("gh", GH, { cwd: main, on: t.on, timeout: 15000 }).catch(() => null);
  const gh = pr?.code === 0;
  return { key: JSON.stringify([t.on, t.common]), on: t.on, name: t.name, top: main, trunk, worktrees, info, prs: gh ? parsePrs(pr.stdout) : [], gh };
}

const machineByTab = () => new Map(spaces().flatMap((s) => (s.tabs ?? []).map((tab) => [tab.id, s.machine ?? null])));

async function load() {
  STORE.at = Date.now();
  const machine = machineByTab();
  const folders = new Map();
  for (const p of panes()) if (p.cwd) {
    const on = machine.get(p.tab) ?? null;
    folders.set(JSON.stringify([on, p.cwd]), { on, cwd: p.cwd });
  }
  await Promise.all([...folders].filter(([k]) => !STORE.tops.has(k)).map(([k, f]) => locate(k, f)));
  const repos = new Map();
  for (const k of folders.keys()) {
    const t = STORE.tops.get(k);
    if (t) repos.set(JSON.stringify([t.on, t.common]), t);
  }
  const read = (await Promise.all([...repos.values()].map(readRepo))).filter(Boolean).sort((a, b) => a.name.localeCompare(b.name));
  const sig = JSON.stringify(read);
  STORE.repos = read;
  STORE.loaded = true;
  if (sig !== STORE.sig) {
    STORE.sig = sig;
    setShared(KEY, Date.now());
  }
}

/** Reads every repo again, at most every 15s, one read at a time for all copies. Never rejects. */
export function refresh() {
  if (STORE.busy || Date.now() - STORE.at < FRESH_MS) return STORE.busy ?? Promise.resolve();
  STORE.busy = (async () => { try { await load(); } catch {} finally { STORE.busy = null; } })();
  return STORE.busy;
}

const shown = () => {
  const L = layout(), panel = find(L, "panel");
  return (Boolean(panel) && !panel.hidden && find(L, "panel-body")?.active === "map") || find(L, REPORT.stack)?.active === REPORT.map;
};

// The panel and the wide view read git while one of them is in view and the window is: on their
// timer, and on a render once the last read is stale (the person just opened one).
const stale = () => !STORE.busy && Date.now() - STORE.at >= FRESH_MS;
function kick(cx) {
  if (!checking() && stale() && shown() && appWindow()?.visible !== false) cx.spawn(async () => { await refresh(); });
}
function startPolling(cx) {
  if (checking()) return;
  cx.timer.every(POLL_MS, (cx) => kick(cx));
  kick(cx);
}

// Every repo's lanes now, with the roster's members on them (a member's folder is its pane's).
function model() {
  const now = Date.now();
  const cwd = new Map(panes().map((p) => [p.pane, p.cwd]));
  const machine = new Map(spaces().map((s) => [s.id, s.machine ?? null]));
  const members = [...roster().all.values()].map((m) => ({ ...m, folder: m.pane ? cwd.get(m.pane) ?? null : null, on: machine.get(m.space) ?? null }));
  const repos = STORE.repos.map((r) => ({ ...r, lanes: buildLanes({ repo: r.key, trunk: r.trunk, worktrees: r.worktrees, info: r.info, prs: r.prs, members: members.filter((m) => m.on === r.on), now }) }));
  const all = repos.flatMap((r) => r.lanes);
  const want = shared(SEL);
  const sel = all.some((l) => l.id === want) ? want : null;
  return { now, repos, all, sel };
}

const pick = (id, sel) => setShared(SEL, id === sel ? null : id);
const leadOf = (lane) => [...lane.members].sort((a, b) => rank(b.status) - rank(a.status))[0] ?? null;
const hueOf = (C, lane) => C[look(lane).hue];
const dimOf = (lane, sel) => (sel && sel !== lane.id ? 0.3 : 1) * (lane.stage === "removed" ? 0.6 : 1);

/** Lanes by what they ask of the person: the footer's and the wide view's counts, each with its hue on paper and on the ink bar. */
function tally(C, lanes) {
  const n = (f) => lanes.filter((l) => !l.trunk && f(l)).length;
  return [
    { label: "Working", n: n((l) => !l.asking && l.stage === "working"), hue: C.flow, bar: C.flow },
    { label: "Needs you", n: n((l) => l.asking), hue: C.signal, bar: C.signal },
    { label: "In review", n: n((l) => !l.asking && l.stage === "review"), hue: C.hairStrong, bar: C.barText },
    { label: "Cleanup", n: n((l) => !l.asking && l.stage === "cleanup"), hue: C.fresh, bar: C.fresh },
  ];
}

// A PR's state as a badge: merged is solid, open is the flow hue, a draft is dashed.
const PR_BADGE = {
  draft: (C) => ({ fg: C.muted, edge: C.hairStrong, dashed: true }),
  open: (C) => ({ fg: C.flow, edge: C.flow }),
  merged: (C) => ({ fg: C.ground, edge: C.text, bg: C.text }),
  closed: (C) => ({ fg: C.muted, edge: C.hairStrong }),
  none: (C) => ({ fg: C.muted, edge: C.hairStrong }),
};
function prBadge(C, lane) {
  const b = PR_BADGE[lane.pr?.state ?? "none"](C);
  const label = lane.pr ? `#${lane.pr.number} ${lane.pr.state}` : lane.trunk ? "Base" : "No PR";
  return div().flex_none().h(16).px(5).flex().items_center().rounded(2).border_1().border_color(b.edge)
    .when(Boolean(b.dashed), (el) => el.border_dashed()).when(Boolean(b.bg), (el) => el.bg(b.bg))
    .child(micro(label, b.fg));
}

const branchText = (lane, size) => div().min_w(0).truncate().text_size(size).font_semibold()
  .when(lane.stage === "removed", (el) => el.line_through()).child(lane.branch ?? "detached");

// Rails are 2px; a removed branch's are 1px dashed.
const vline = (x, y, h, color, o, dashed) => (dashed
  ? div().absolute().left(x).top(y).w(0).h(Math.max(0, h)).border_l(1).border_dashed().border_color(color).opacity(o)
  : div().absolute().left(x - 1).top(y).w(2).h(Math.max(0, h)).bg(color).opacity(o));
const hline = (x, y, w, color, o, dashed) => (dashed
  ? div().absolute().left(x).top(y).w(Math.max(0, w)).h(0).border_t(1).border_dashed().border_color(color).opacity(o)
  : div().absolute().left(x).top(y - 1).w(Math.max(0, w)).h(2).bg(color).opacity(o));
// A merge ring and a hollow diamond are filled with the ground they sit on (`bg`).
const ring = (bg, x, y, d, color, o) => div().absolute().left(x - d / 2).top(y - d / 2).size(d).rounded_full().bg(bg).border(2).border_color(color).opacity(o);
const diamond = (bg, x, y, d, color, o, hollow) => div().absolute().left(x - d / 2).top(y - d / 2).size(d).opacity(o)
  .child(svg(`${ASSETS}/diamond.svg`).absolute().left(0).top(0).size(d).text_color(color))
  .when(hollow, (el) => el.child(svg(`${ASSETS}/diamond.svg`).absolute().left(d / 4).top(d / 4).size(d / 2).text_color(bg)));

function repoHead(C, repo, i) {
  return h_flex().gap(8).items_center().py(6)
    .child(div().w(22).h(16).flex().items_center().justify_center().rounded(3).bg(C.selBg).child(micro(pad2(i + 1), C.selText, 9)))
    .child(wide(repo.name, C.text, 10));
}

// ---- the panel: vertical rails, now at the top

const RAIL = { row: 54, top: 4, lane0: 14, lane: 16 };

export class MapPanel {
  init(_props, cx) {
    this.entrance = new Entrance(2);
    this.entrance.start(cx);
    startPolling(cx);
  }

  graph(C, repo, ri, sel) {
    const { row, top, lane0, lane: step } = RAIL;
    const lanes = repo.lanes, n = lanes.length;
    const cy = (k) => top + k * row + 24;
    const forkBase = cy(n - 1) + 36;
    const forkY = (k) => forkBase + (k - 1) * 10;
    const baseY = forkBase + (n - 1) * 10 + 8;
    const labelX = lane0 + n * step + 6;
    const trunk = lanes[0];
    const rows = lanes.map((l, k) => div().id(`map-row-${ri}-${k}`).absolute().left(0).right(0).top(cy(k) - 24).h(48).rounded(3).cursor_pointer()
      .when(l.id === sel, (el) => el.bg(C.raised)).when(l.id !== sel, (el) => el.hover((s) => s.bg(C.sunken)))
      .on_click(() => pick(l.id, sel)));
    const rails = [vline(lane0, 0, baseY, C.text, dimOf(trunk, sel), false)];
    lanes.forEach((l, k) => {
      if (l.trunk) return;
      const x = lane0 + k * step, c = hueOf(C, l), o = dimOf(l, sel), gone = l.stage === "removed";
      rails.push(vline(x, cy(k), forkY(k) - cy(k), c, o, gone), hline(lane0, forkY(k), x - lane0, c, o, gone));
      if (l.pr?.state === "merged") rails.push(hline(lane0, cy(k), x - lane0, c, o, gone), ring(C.ground, lane0, cy(k), 10, c, o));
    });
    const tips = lanes.flatMap((l, k) => {
      const x = l.trunk ? lane0 : lane0 + k * step, lead = leadOf(l), o = dimOf(l, sel);
      const node = lead
        ? div().absolute().left(x - 10).top(cy(k) - 10).opacity(o).child(chip(C, lead.ident, lead.status, { size: 20, ground: C.ground }))
        : diamond(C.ground, x, cy(k), 16, hueOf(C, l), o, l.stage === "removed");
      const sub = lead
        ? h_flex().min_w(0).gap(6).items_center().child(micro(lead.label, C.muted).flex_none()).child(statusMark(C, lead.status, { size: 10 }) ?? div())
          .when(l.members.length > 1, (el) => el.child(micro(`+${l.members.length - 1}`, C.muted)))
        : spaced(look(l).word(l), C.muted);
      const label = v_flex().absolute().left(labelX).right(8).top(cy(k) - 24).h(48).justify_center().gap(5).opacity(o)
        .child(h_flex().gap(6).items_center().child(branchText(l, 12.5).flex_1()).child(prBadge(C, l)))
        .child(h_flex().min_w(0).gap(6).items_center().when(l.asking, (el) => el.child(hazard(C, 4, 11))).child(sub));
      return [node, label];
    });
    return div().relative().w_full().h(baseY + 24 + (trunk.folded ? 18 : 0))
      .children([...rows, ...rails, ...tips])
      .when(n > 1, (el) => el.child(div().absolute().left(labelX).top(baseY - 4).child(micro(`◀ forked from ${trunk.branch}`, C.muted))))
      .when(trunk.folded > 0, (el) => el.child(div().absolute().left(labelX).top(baseY + 14).child(micro(`+${trunk.folded} idle worktrees`, C.dim))));
  }

  card(C, lane, repo) {
    const L = look(lane);
    const blocked = lane.members.find((m) => m.status === "blocked") ?? null;
    const lead = blocked ?? leadOf(lane);
    const drift = lane.trunk ? micro("Base", C.muted)
      : lane.worktree ? spaced([`+${lane.ahead}`, `-${lane.behind}`, `vs ${repo.trunk}`], C.muted, { gap: 6 })
        : micro("Worktree removed", C.muted);
    const pr = lane.pr;
    return v_flex().flex_none().mx(12).mb(12).bg(C.raised).border_1().border_color(C.hair).rounded(3).overflow_hidden()
      .child(div().h(3).bg(hueOf(C, lane)))
      .child(v_flex().px(12).pt(10).pb(12).gap(9)
        .child(h_flex().gap(8).items_center().child(spaced(L.word(lane), C.muted)).child(div().flex_1()).child(drift))
        .child(branchText(lane, 14))
        .when(Boolean(blocked), (el) => el.child(h_flex().gap(8).items_center().bg(C.sunken).pr(10).rounded(2)
          .child(hazard(C, 4, 30)).child(div().min_w(0).truncate().text_size(12).child(`${blocked.label} needs your input`))))
        .children(lane.members.map((m) => h_flex().id(`map-agent-${m.address}`).gap(8).items_center().cursor_pointer().rounded(2)
          .hover((s) => s.bg(C.sunken)).tooltip("Focus its pane").on_click(() => goTo(m))
          .child(chip(C, m.ident, m.status, { size: 20, ground: C.raised }))
          .child(div().flex_1().min_w(0).truncate().text_size(12).font_medium().child(m.title || m.label))
          .child(statusMark(C, m.status, { size: 10 }) ?? div())))
        .when(Boolean(lead) || Boolean(pr), (el) => el.child(h_flex().gap(6).flex_wrap()
          .when(Boolean(lead), (el) => el.child(pill(C, "map-focus", blocked ? "Answer" : "Focus pane", { kind: blocked ? "primary" : "ink", action: () => goTo(lead) })))
          .when(Boolean(pr), (el) => el.child(pill(C, "map-pr", "Open PR", { kind: "ghost", knob: null, tip: `PR #${pr?.number} in the browser`,
            action: () => { exec("gh", ["pr", "view", String(pr.number), "--web"], { cwd: repo.top, on: repo.on, timeout: 15000 }).catch(() => {}); } }))))));
  }

  render(cx) {
    const C = palette();
    kick(cx);
    const { repos, all, sel } = model();
    const open = find(layout(), REPORT.stack)?.active === REPORT.map;
    const chosen = all.find((l) => l.id === sel);
    const note = (text) => div().px(14).py(10).text_size(12).text_color(C.muted).child(text);
    return root(C, this.entrance.apply(v_flex().size_full().bg(C.ground)
      .child(v_flex().flex_none().px(14).pt(14).pb(12).gap(8)
        .child(h_flex().gap(10).items_center()
          .child(path("Branch rails", C.text, C.muted, { size: 15, weight: 600 }))
          .child(div().flex_1())
          .child(pill(C, "map-expand", open ? "Expanded" : "Expand", { kind: open ? "ink" : "ghost", knob: null, h: 24,
            tip: open ? "Back to the panes" : "The same lanes over the work area, on a time axis", action: () => toggleMap(!open) })))
        .child(h_flex().gap(8).items_center().child(micro("Now", C.text)).child(div().flex_1().overflow_hidden().child(ticks(C.tick, 400)))))
      .child(v_flex().id("map-scroll").flex_1().min_h(0).overflow_y_scrollbar().px(12)
        .when(!STORE.loaded, (el) => el.child(note("Reading git")))
        .when(STORE.loaded && repos.length === 0, (el) => el.child(note("No git worktrees in the open spaces")))
        .children(repos.map((r, i) => v_flex().flex_none()
          .when(repos.length > 1, (el) => el.child(repoHead(C, r, i)))
          .child(this.graph(C, r, i, sel))))
        .when(repos.some((r) => !r.gh), (el) => el.child(note("PR state needs gh, signed in"))))
      .when(Boolean(chosen), (el) => el.child(this.card(C, chosen, repos.find((r) => r.key === chosen.repo))))
      .child(h_flex().relative().h(44).flex_none().px(14).gap(14).items_center().bg(C.bar).overflow_hidden()
        .child(hatch(C.barHatch))
        .children(tally(C, all).map((t) => h_flex().relative().gap(5).items_end()
          .child(wide(pad2(t.n), t.bar, 15)).child(micro(t.label, C.barMuted)))))));
  }
}

// ---- the wide view: the same lanes along a time axis, over the work area

const WIDE = { x0: 200, nowRoom: 96, trunk: 56, gap: 82, head: 24, tail: 44 };
const PHASE_HUE = { work: "flow", review: "text" };
const PIN_HUE = { fork: "text", pr: "text", merged: "fresh", closed: "muted" };
const EVENT_WORD = { fork: () => "Forked", pr: (l) => `PR #${l.pr?.number}`, merged: () => "Merged", closed: () => "Closed" };

export class MapWide {
  init(_props, cx) {
    this.width = 900;
    this.entrance = new Entrance(2);
    this.entrance.start(cx);
    startPolling(cx);
  }

  // One repo's lanes from `top`: its trunk line, each lane's fork, rail, merge and pins.
  section(C, repo, ri, top, ax, x1, now, sel, multi) {
    const trunkY = top + (multi ? WIDE.head : 0) + WIDE.trunk;
    const ly = (k) => trunkY + k * WIDE.gap;
    const back = [], fore = [];
    if (multi) fore.push(div().absolute().left(28).top(top + 4).child(repoHead(C, repo, ri)));
    repo.lanes.forEach((l, k) => {
      const y = ly(k), on = l.id === sel, o = dimOf(l, sel), lead = leadOf(l);
      back.push(div().id(`mapw-row-${ri}-${k}`).absolute().left(16).right(16).top(y - 30).h(60).rounded(3).cursor_pointer()
        .when(on, (el) => el.bg(C.ground)).when(!on, (el) => el.hover((s) => s.bg(C.sunken)))
        .on_click(() => pick(l.id, sel)));
      let endX = x1;
      if (l.trunk) fore.push(hline(WIDE.x0 - 20, y, x1 - WIDE.x0 + 20, C.text, o, false));
      else {
        const fx = ax.x(l.events[0]?.at ?? l.lastAt ?? ax.start);
        const end = l.events.find((e) => e.kind === "merged" || e.kind === "closed");
        endX = end ? ax.x(end.at) : x1;
        const gone = l.stage === "removed", quiet = l.stage === "idle";
        fore.push(vline(fx, trunkY, y - trunkY, quiet ? C.muted : C.flow, o, false));
        const ph = phases(l, now).filter((p) => p.phase !== "merged");
        const rail = ph.length ? ph : [{ from: null, to: null, phase: "work" }];
        rail.forEach((p, i) => {
          const from = p.from == null ? fx : ax.x(p.from), to = p.to == null ? endX : Math.min(endX, ax.x(p.to));
          const last = i === rail.length - 1 && !end;
          fore.push(hline(from, y, to - from, last && l.asking ? C.signal : quiet ? C.muted : C[PHASE_HUE[p.phase]], o, false));
        });
        if (end?.kind === "merged") {
          fore.push(vline(endX, trunkY, y - trunkY, gone ? C.muted : C.fresh, o, gone), ring(C.raised, endX, trunkY, 12, gone ? C.muted : C.fresh, o));
          if (gone) fore.push(hline(endX, y, x1 - endX, hueOf(C, l), o * 0.6, true));
        }
        let lastX = -Infinity, row = 0;
        for (const e of l.events) {
          const x = ax.x(e.at);
          fore.push(diamond(C.ground, x, y, 10, C[PIN_HUE[e.kind]], o, on));
          if (!on) continue;
          row = x - lastX < 74 ? (row + 1) % 2 : 0;
          lastX = x;
          fore.push(div().absolute().left(x - 4).top(y + 10 + row * 14).child(spaced([clock(e.at, now), EVENT_WORD[e.kind](l)], C.muted, { gap: 5 })));
        }
      }
      fore.push(v_flex().absolute().left(28).top(y - 16).w(150).gap(6).opacity(o)
        .child(branchText(l, 12.5)).child(h_flex().child(prBadge(C, l))));
      if (lead) {
        const tipX = endX - 12;
        fore.push(div().id(`mapw-chip-${ri}-${k}`).absolute().left(tipX).top(y - 12).opacity(o).cursor_pointer().tooltip("Focus its pane")
          .on_click((_e, cx) => { cx.stop_propagation(); goTo(lead); })
          .child(chip(C, lead.ident, lead.status, { size: 24, ground: C.raised })));
        fore.push(v_flex().absolute().left(tipX - 232).top(y - 34).w(220).items_end().gap(4).opacity(o)
          .child(div().max_w(220).truncate().text_size(12).font_medium().child(lead.title || lead.label))
          .child(h_flex().gap(6).items_center().when(l.asking, (el) => el.child(hazard(C, 4, 10))).child(statusMark(C, lead.status, { size: 10 }) ?? div())));
      }
    });
    const folded = repo.lanes[0]?.folded ?? 0;
    if (folded) fore.push(div().absolute().left(28).top(ly(repo.lanes.length - 1) + 30).child(micro(`+${folded} idle worktrees`, C.dim)));
    return { back, fore, bottom: ly(repo.lanes.length - 1) + WIDE.tail + (folded ? 16 : 0) };
  }

  render(cx) {
    const C = palette();
    kick(cx);
    const { now, repos, all, sel } = model();
    const x1 = Math.max(WIDE.x0 + 120, this.width - WIDE.nowRoom);
    const ax = timeAxis(all, now, WIDE.x0, x1);
    const multi = repos.length > 1;
    const back = [], fore = [];
    let top = 20;
    repos.forEach((r, i) => {
      const s = this.section(C, r, i, top, ax, x1, now, sel, multi);
      back.push(...s.back);
      fore.push(...s.fore);
      top = s.bottom;
    });
    const height = Math.max(top, 200);
    const axis = [
      // A tick right before now would print under the Now label.
      ...ax.ticks.filter((t) => ax.x(t.at) < x1 - 60).flatMap((t) => [div().absolute().left(ax.x(t.at)).top(0).w(1).h(height).bg(C.hair), div().absolute().left(ax.x(t.at) + 4).top(0).child(micro(t.label, C.muted))]),
      div().absolute().left(x1 - 1).top(16).w(2).h(height - 16).bg(C.signal),
      div().absolute().left(x1 + 6).top(0).child(spaced(["Now", clock(now, now)], C.text, { gap: 5 })),
    ];
    const onDisk = all.filter((l) => l.worktree && !l.trunk).length;
    const swatch = (label, color, dashed) => h_flex().gap(6).items_center()
      .child(dashed ? div().w(14).h(0).border_t(1).border_dashed().border_color(color) : div().w(14).h(3).bg(color)).child(micro(label, C.muted));
    const bracket = (x, y) => div().absolute().size(10).border_color(C.text)
      .when(x === "l", (el) => el.left(-7).border_l(1.5)).when(x === "r", (el) => el.right(-7).border_r(1.5))
      .when(y === "t", (el) => el.top(-7).border_t(1.5)).when(y === "b", (el) => el.bottom(-7).border_b(1.5));
    return root(C, this.entrance.apply(div().size_full().p(10).bg(C.sunken).child(v_flex().id("mapwide").relative().size_full().bg(C.raised).border_1().border_color(C.hairStrong).rounded(4)
      .on_size_change((size, cx) => { const w = modPx(size.width); if (Math.abs(w - this.width) > 1) { this.width = w; cx.notify(); } })
      .child(bracket("l", "t")).child(bracket("r", "t")).child(bracket("l", "b")).child(bracket("r", "b"))
      .child(h_flex().px(20).pt(16).pb(14).gap(14).items_end().border_b(1).border_color(C.hair)
        .child(v_flex().gap(8)
          .child(h_flex().gap(8).items_center()
            .child(spaced([pad2(repos.length), multi ? "repos" : repos[0]?.name ?? "No repo", `${onDisk} worktrees on disk`], C.muted, { rest: C.dim }))
            .child(barcode(C.cross, 34)))
          .child(div().text_size(18).font_semibold().child("// Map")))
        .child(div().flex_1())
        .child(h_flex().gap(22).items_end().children(tally(C, all).map((t) => v_flex().gap(6).items_end().pl(12).border_l(2).border_color(t.hue)
          .child(micro(t.label, C.muted)).child(wide(pad2(t.n), C.text, 22)))))
        .child(div().id("mapwide-close").relative().size(30).ml(8).rounded_full().border_1().border_color(C.hairStrong).flex().items_center().justify_center().cursor_pointer()
          .on_hover((over, cx) => { this.hot = over; cx.notify(); })
          .tooltip("Close the map").on_click(() => toggleMap(false))
          .child(growDisc("mapwide-close-disc", 30, 30, 28, Boolean(this.hot), C.red))
          .child(div().relative().text_size(11).text_color(this.hot ? C.ink : C.text).child("×"))))
      .child(v_flex().id("mapwide-lanes").flex_1().min_h(0).overflow_y_scrollbar().pt(14)
        .when(!STORE.loaded, (el) => el.child(div().px(28).text_size(12).text_color(C.muted).child("Reading git")))
        .when(STORE.loaded && repos.length === 0, (el) => el.child(div().px(28).text_size(12).text_color(C.muted).child("No git worktrees in the open spaces")))
        .when(repos.length > 0, (el) => el.child(div().relative().w_full().h(height).flex_none().children([...back, ...axis, ...fore]))))
      .child(h_flex().h(34).flex_none().px(20).gap(16).items_center().border_t(1).border_color(C.hair)
        .child(swatch("Working", C.flow)).child(swatch("Review", C.text)).child(swatch("Needs you", C.signal))
        .child(swatch("Merged", C.fresh)).child(swatch("Removed", C.muted, true))
        .when(repos.some((r) => !r.gh), (el) => el.child(micro("PR state needs gh", C.muted)))
        .child(div().flex_1())
        .child(spaced(["Click a lane", "the sidebar follows"], C.muted, { gap: 16 }))
        .child(barcode(C.cross, 40))))));
  }
}
