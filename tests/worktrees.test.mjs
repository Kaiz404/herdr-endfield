import { test } from "node:test";
import assert from "node:assert/strict";
import { parseWorktrees, parsePrs, buildLanes, phases, timeAxis, clock, look, STAGE, worktreeOf } from "../skin/mods/endfield/worktrees.js";

const H = 3600000, D = 24 * H;
const NOW = Date.parse("2026-12-01T15:00:00Z");

const PORCELAIN = [
  "worktree D:/code/repo", "HEAD aaa111", "branch refs/heads/main", "",
  "worktree D:/code/repo/.claude/worktrees/map", "HEAD bbb222", "branch refs/heads/worktree-map", "",
  "worktree D:/code/repo-detached", "HEAD ccc333", "detached", "",
  "worktree D:/code/gone", "HEAD ddd444", "branch refs/heads/old", "prunable gitdir file points to non-existent location", "",
  "worktree D:/code/bare.git", "bare", "",
].join("\n");

test("porcelain: main, linked, detached and prunable checkouts; a bare entry has no checkout", () => {
  assert.deepEqual(parseWorktrees(PORCELAIN), [
    { path: "D:/code/repo", branch: "main", head: "aaa111", prunable: false },
    { path: "D:/code/repo/.claude/worktrees/map", branch: "worktree-map", head: "bbb222", prunable: false },
    { path: "D:/code/repo-detached", branch: null, head: "ccc333", prunable: false },
    { path: "D:/code/gone", branch: "old", head: "ddd444", prunable: true },
  ]);
});

test("porcelain with CRLF line ends reads the same", () => {
  assert.deepEqual(parseWorktrees(PORCELAIN.replace(/\n/g, "\r\n")), parseWorktrees(PORCELAIN));
});

const GH = JSON.stringify([
  { number: 4, headRefName: "draft-one", state: "OPEN", isDraft: true, createdAt: "2026-12-01T10:00:00Z", mergedAt: null, closedAt: null, url: "u4" },
  { number: 3, headRefName: "open-one", state: "OPEN", isDraft: false, createdAt: "2026-12-01T09:00:00Z", mergedAt: null, closedAt: null, url: "u3" },
  { number: 2, headRefName: "merged-one", state: "MERGED", isDraft: false, createdAt: "2026-11-30T09:00:00Z", mergedAt: "2026-12-01T08:00:00Z", closedAt: "2026-12-01T08:00:00Z", url: "u2" },
  { number: 1, headRefName: "closed-one", state: "CLOSED", isDraft: false, createdAt: "2026-11-29T09:00:00Z", mergedAt: null, closedAt: "2026-11-30T08:00:00Z", url: "u1" },
]);

test("PRs: draft, open, merged and closed, with times in ms", () => {
  const [d, o, m, c] = parsePrs(GH);
  assert.deepEqual([d.state, o.state, m.state, c.state], ["draft", "open", "merged", "closed"]);
  assert.equal(d.openedAt, Date.parse("2026-12-01T10:00:00Z"));
  assert.equal(d.closedAt, null);
  assert.equal(m.closedAt, Date.parse("2026-12-01T08:00:00Z"));
  assert.equal(c.closedAt, Date.parse("2026-11-30T08:00:00Z"));
  assert.equal(m.branch, "merged-one");
});

test("PRs: output gh could not produce reads as none", () => {
  for (const bad of ["", "gh: command not found", "{}", "null"]) assert.deepEqual(parsePrs(bad), []);
});

const tree = (path, branch) => ({ path, branch, head: "x", prunable: false });
const pr = (number, branch, state, openedAt, closedAt = null) => ({ number, branch, state, openedAt, closedAt, url: "" });
const base = (over = {}) => ({ repo: "r", trunk: "main", worktrees: [tree("D:/code/repo", "main")], info: {}, prs: [], members: [], now: NOW, ...over });
const byBranch = (lanes) => Object.fromEntries(lanes.map((l) => [l.branch, l]));

test("stage: a worktree with an agent and no PR is working, one with neither is idle; a draft or open PR is in review", () => {
  const L = byBranch(buildLanes(base({
    worktrees: [tree("D:/code/repo", "main"), tree("D:/code/a", "a"), tree("D:/code/b", "b"), tree("D:/code/c", "c"), tree("D:/code/d", "d")],
    prs: [pr(1, "b", "draft", NOW - H), pr(2, "c", "open", NOW - H)],
    members: [{ address: "t1", folder: "D:/code/a", status: "working" }],
  })));
  assert.equal(L.main.stage, "trunk");
  assert.equal(L.a.stage, "working");
  assert.equal(L.d.stage, "idle");
  assert.equal(L.b.stage, "review");
  assert.equal(L.c.stage, "review");
  assert.deepEqual(look(L.a).word(L.a), ["Working"]);
  assert.deepEqual(look(L.d).word(L.d), ["Idle"]);
});

test("idle worktrees past maxIdle fold into a count on the trunk, newest kept, while working ones all stay", () => {
  const idle = [1, 2, 3, 4, 5].map((n) => tree(`D:/code/i${n}`, `i${n}`));
  const info = Object.fromEntries([1, 2, 3, 4, 5].map((n) => [`i${n}`, { lastAt: NOW - n * H }]));
  const lanes = buildLanes(base({
    worktrees: [tree("D:/code/repo", "main"), ...idle, tree("D:/code/w", "w")],
    info, maxIdle: 2,
    members: [{ address: "t1", folder: "D:/code/w", status: "working" }],
  }));
  assert.deepEqual(lanes.map((l) => l.branch), ["main", "w", "i1", "i2"]);
  assert.equal(lanes[0].folded, 3);
  assert.equal(buildLanes(base({ worktrees: [tree("D:/code/repo", "main"), idle[0]] }))[0].folded, 0);
});

test("stage: a blocked agent on a lane overlays it with Needs you in the signal hue", () => {
  const lanes = buildLanes(base({
    worktrees: [tree("D:/code/repo", "main"), tree("D:/code/a", "a")],
    prs: [pr(1, "a", "open", NOW - H)],
    members: [{ address: "t1", folder: "D:/code/a", status: "blocked" }],
  }));
  const a = byBranch(lanes).a;
  assert.equal(a.stage, "review");
  assert.equal(a.asking, true);
  assert.deepEqual(look(a).word(a), ["Needs you"]);
  assert.equal(look(a).hue, "signal");
  assert.equal(byBranch(lanes).main.asking, false);
});

test("stage: merged with its worktree on disk is cleanup; merged with none is removed", () => {
  const L = byBranch(buildLanes(base({
    worktrees: [tree("D:/code/repo", "main"), tree("D:/code/kept", "kept")],
    prs: [pr(1, "kept", "merged", NOW - D, NOW - 2 * H), pr(2, "gone", "merged", NOW - D, NOW - 3 * H)],
  })));
  assert.equal(L.kept.stage, "cleanup");
  assert.deepEqual(STAGE.cleanup.word(L.kept), ["Merged", "cleanup due"]);
  assert.equal(L.gone.stage, "removed");
  assert.equal(L.gone.worktree, null);
});

test("stage: a closed, unmerged PR with no worktree is dropped", () => {
  const lanes = buildLanes(base({ prs: [pr(1, "nope", "closed", NOW - D, NOW - H)] }));
  assert.deepEqual(lanes.map((l) => l.branch), ["main"]);
});

test("shipped lanes outside the window or past the cap are dropped, newest kept", () => {
  const prs = [1, 2, 3, 4, 5].map((n) => pr(n, `s${n}`, "merged", NOW - 2 * D, NOW - n * H));
  prs.push(pr(9, "old", "merged", NOW - 20 * D, NOW - 8 * D));
  const lanes = buildLanes(base({ prs, maxShipped: 4 }));
  assert.deepEqual(lanes.map((l) => l.branch), ["main", "s1", "s2", "s3", "s4"]);
});

test("order: trunk, then live branches by latest commit, then shipped by when they shipped", () => {
  const lanes = buildLanes(base({
    worktrees: [tree("D:/code/repo", "main"), tree("D:/code/old", "old"), tree("D:/code/new", "new"), tree("D:/code/done", "done")],
    info: { old: { lastAt: NOW - 5 * H }, new: { lastAt: NOW - H } },
    prs: [pr(1, "done", "merged", NOW - D, NOW - 2 * H), pr(2, "shipped", "merged", NOW - D, NOW - H)],
  }));
  assert.deepEqual(lanes.map((l) => l.branch), ["main", "new", "old", "shipped", "done"]);
});

test("members: Windows paths in another case and with backslashes land on the deepest worktree", () => {
  const lanes = buildLanes(base({
    worktrees: [tree("D:/Code/Repo", "main"), tree("D:/Code/Repo/.claude/worktrees/map", "map")],
    members: [
      { address: "t1", folder: "d:\\code\\repo\\.CLAUDE\\worktrees\\map\\skin" },
      { address: "t2", folder: "D:\\code\\repo\\src" },
    ],
  }));
  const L = byBranch(lanes);
  assert.deepEqual(L.map.members.map((m) => m.address), ["t1"]);
  assert.deepEqual(L.main.members.map((m) => m.address), ["t2"]);
});

test("members: a child with no pane follows its parent; one outside every repo is on no lane", () => {
  const lanes = buildLanes(base({
    worktrees: [tree("D:/code/repo", "main"), tree("D:/code/a", "a")],
    members: [
      { address: "p", folder: "D:/code/a" },
      { address: "kid", folder: null, parent: "p" },
      { address: "far", folder: "E:/elsewhere" },
      { address: "sibling", folder: "D:/code/ab" },
    ],
  }));
  const L = byBranch(lanes);
  assert.deepEqual(L.a.members.map((m) => m.address), ["p", "kid"]);
  const all = lanes.flatMap((l) => l.members.map((m) => m.address));
  assert.ok(!all.includes("far"), "a member outside every worktree is not shown");
  assert.ok(!all.includes("sibling"), "a folder that only shares a name prefix is not inside the worktree");
});

test("worktreeOf: no folder is in no worktree", () => {
  assert.equal(worktreeOf(null, ["D:/code/repo"]), null);
});

test("phases: work from the fork, review from the PR, merged from the merge, in time order", () => {
  const [, lane] = buildLanes(base({
    worktrees: [tree("D:/code/repo", "main"), tree("D:/code/a", "a")],
    info: { a: { forkAt: NOW - 10 * H } },
    prs: [pr(1, "a", "merged", NOW - 4 * H, NOW - H)],
  }));
  assert.deepEqual(phases(lane, NOW), [
    { from: NOW - 10 * H, to: NOW - 4 * H, phase: "work" },
    { from: NOW - 4 * H, to: NOW - H, phase: "review" },
    { from: NOW - H, to: NOW, phase: "merged" },
  ]);
});

test("phases: an open branch works until now", () => {
  const [, lane] = buildLanes(base({ worktrees: [tree("D:/code/repo", "main"), tree("D:/code/a", "a")], info: { a: { forkAt: NOW - 2 * H } } }));
  assert.deepEqual(phases(lane, NOW), [{ from: NOW - 2 * H, to: NOW, phase: "work" }]);
});

test("timeAxis: the earliest fork maps to x0, now to x1, monotonically, ticks inside", () => {
  for (const span of [5 * H, 3 * D]) {
    const lanes = buildLanes(base({ worktrees: [tree("D:/code/repo", "main"), tree("D:/code/a", "a")], info: { a: { forkAt: NOW - span } } }));
    const ax = timeAxis(lanes, NOW, 200, 800);
    assert.equal(ax.x(NOW - span), 200);
    assert.equal(ax.x(NOW), 800);
    let last = -Infinity;
    for (let t = NOW - span; t <= NOW; t += span / 20) { assert.ok(ax.x(t) >= last); last = ax.x(t); }
    assert.ok(ax.ticks.length > 0, "some ticks");
    for (const k of ax.ticks) {
      assert.ok(ax.x(k.at) >= 200 && ax.x(k.at) <= 800, `${k.label} inside`);
      assert.ok(k.label.length > 0 && k.label.length <= 5, `${k.label} is short`);
    }
    assert.ok(ax.ticks.length <= 8, "not crowded");
  }
});

test("timeAxis: a fork older than a week is clamped to a week ago", () => {
  const lanes = buildLanes(base({ worktrees: [tree("D:/code/repo", "main"), tree("D:/code/a", "a")], info: { a: { forkAt: NOW - 30 * D } } }));
  const ax = timeAxis(lanes, NOW, 0, 700);
  assert.equal(ax.x(NOW - 7 * D), 0);
  assert.equal(ax.x(NOW - 30 * D), 0);
  assert.equal(ax.x(NOW - 3.5 * D), 350);
});

test("timeAxis: across days, each local midnight is a tick named by its weekday", () => {
  const lanes = buildLanes(base({ worktrees: [tree("D:/code/repo", "main"), tree("D:/code/a", "a")], info: { a: { forkAt: NOW - 3 * D } } }));
  const midnights = timeAxis(lanes, NOW, 0, 600).ticks.filter((k) => new Date(k.at).getHours() === 0);
  assert.ok(midnights.length >= 2, "three days cross at least two midnights");
  for (const k of midnights) assert.equal(k.label, ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][new Date(k.at).getDay()]);
});

test("clock: within the last day a label is the minute, before that the weekday", () => {
  const t = NOW - 2 * H, d = new Date(t);
  assert.equal(clock(t, NOW), `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`);
  assert.match(clock(NOW - 3 * D, NOW), /^(Sun|Mon|Tue|Wed|Thu|Fri|Sat)$/);
});
