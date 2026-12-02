// github: the right panel's Issues and PRs tabs, as roles `issues` and `prs` (one class, the role
// picks the kind). Each reads the focused folder's repo with gh, behind a filter bar, and opens an
// item's detail in place. A folder that holds clones (no repo itself) reads its first child repo.

import { div } from "gpui-kit";
import { v_flex, h_flex, TextView, InputState, Input } from "gpui-base";
import { spaces, panes, focused, exec, layout, checking, window as appWindow } from "herdr";
import { palette, root, micro, spaced, path, pill, find } from "./kit.js";

const KINDS = {
  issues: { title: "Issues", noun: "issues", cmd: "issue", fields: "number,title,state,author,labels,comments,updatedAt",
    view: "number,title,state,author,labels,body,comments,createdAt",
    states: { open: "is:open", closed: "is:closed", all: "" },
    who: [["assigned", "Assigned to me", "assignee:@me"], ["created", "Created by me", "author:@me"], ["mentioned", "Mentions me", "mentions:@me"]] },
  prs: { title: "Pull requests", noun: "pull requests", cmd: "pr", fields: "number,title,state,author,labels,isDraft,reviewDecision,headRefName,updatedAt",
    view: "number,title,state,author,labels,body,comments,createdAt,isDraft,reviewDecision,headRefName,baseRefName,additions,deletions,changedFiles,statusCheckRollup",
    // GitHub counts merged PRs as closed; Closed here means closed without merging.
    states: { open: "is:open", merged: "is:merged", closed: "is:closed is:unmerged", all: "" },
    who: [["review", "Review requested", "review-requested:@me"], ["assigned", "Assigned to me", "assignee:@me"], ["created", "Created by me", "author:@me"]] },
};
const SORTS = [["created-desc", "Newest"], ["created-asc", "Oldest"], ["updated-desc", "Recently updated"], ["comments-desc", "Most commented"]];
const DEFAULTS = { state: "open", who: null, sort: "created-desc" };
const LIMIT = 50;
const POLL_MS = 60000;
const GH = { timeout: 20000 };
const cap = (s) => s[0].toUpperCase() + s.slice(1);

// Status is a word plus a glyph. Open is the usual case, so a row names only the others.
const STATE = {
  OPEN: (C) => ["◇ Open", C.flow],
  CLOSED: (C, pr) => ["✕ Closed", pr ? C.error : C.muted],
  MERGED: (C) => ["◆ Merged", C.text],
};
const REVIEW = {
  APPROVED: (C) => ["✓ Approved", C.text],
  CHANGES_REQUESTED: (C) => ["! Changes", C.error],
  REVIEW_REQUIRED: (C) => ["○ Review", C.muted],
};

// The focused pane's folder, else the space's: the same rule as Herdr's Changes panel.
function location() {
  const space = spaces().find((s) => s.active), f = focused();
  const pane = f?.pane ? panes().find((p) => p.pane === f.pane) : null;
  const on = f?.pane === null ? (f.terminal?.includes("/") ? f.terminal.split("/")[0] : null) : space?.machine ?? null;
  return { cwd: pane?.cwd || f?.cwd || space?.folder, on };
}
const key = () => JSON.stringify(location());

// Where gh runs: the folder if it is in a repo, else its first direct child that is one.
// ponytail: one level down and first match only; children with different remotes show the first.
async function repoFolder(cwd, on) {
  if ((await exec("git", ["-C", cwd, "rev-parse", "--show-toplevel"], { on, timeout: 10000 })).code === 0) return { cwd, sub: null };
  const r = !on && appWindow()?.platform === "windows"
    ? await exec("powershell", ["-NoProfile", "-Command", "[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false); & { param($p) foreach ($d in Get-ChildItem -LiteralPath $p -Directory -Force -ErrorAction SilentlyContinue) { if (Test-Path -LiteralPath (Join-Path $d.FullName '.git')) { $d.FullName; break } } } '" + cwd.replace(/['‘’‚‛]/g, "$&$&") + "'"], { on, timeout: 10000 })
    : await exec("sh", ["-c", 'for d in "$1"/*/; do [ -e "$d.git" ] && { printf "%s" "${d%/}"; exit 0; }; done', "repo", cwd], { on, timeout: 10000 });
  const found = r.stdout.trim();
  return found ? { cwd: found, sub: found.split(/[\\/]/).pop() } : null;
}

function ago(iso) {
  const s = Math.max(0, (Date.now() - Date.parse(iso)) / 1000);
  if (s < 3600) return `${Math.max(1, Math.round(s / 60))}m`;
  if (s < 86400) return `${Math.round(s / 3600)}h`;
  return `${Math.round(s / 86400)}d`;
}

export class GitHubPanel {
  init(props, cx) {
    this.kind = KINDS[props?.role] ? props.role : "issues";
    this.items = []; this.error = null; this.loading = false; this.key = null; this.at = 0;
    this.detail = null; this.menu = null; this.text = ""; this.labelList = null; this.repo = undefined;
    this.handle = cx.focus_handle();
    // State, who and sort are remembered per tab; labels belong to one repo, so they reset with the folder.
    let saved = {};
    try { saved = JSON.parse(localStorage.getItem(`endfield.github.${this.kind}`) ?? "{}") ?? {}; } catch {}
    const spec = KINDS[this.kind];
    this.f = {
      state: saved.state in spec.states ? saved.state : DEFAULTS.state,
      who: spec.who.some((w) => w[0] === saved.who) ? saved.who : null,
      sort: SORTS.some((s) => s[0] === saved.sort) ? saved.sort : DEFAULTS.sort,
      labels: [],
    };
    this.input = InputState.new({ placeholder: "Filter by title or #number" });
    this.input.on("change", (_e, cx) => { this.text = this.input.value(); cx.notify(); });
    if (!checking()) cx.timer.every(5000, (cx) => { if (this.shown() && Date.now() - this.at > POLL_MS) { this.refresh(cx); cx.notify(); } });
  }

  // gh runs only while this tab is the open panel and the window is up.
  shown() {
    const L = layout(), panel = find(L, "panel");
    return Boolean(panel) && !panel.hidden && find(L, "panel-body")?.active === this.kind && appWindow()?.visible !== false;
  }

  // The GitHub search for the filters, e.g. `is:open assignee:@me label:"bug" sort:created-desc`.
  query() {
    const spec = KINDS[this.kind], f = this.f;
    return [spec.states[f.state], spec.who.find((w) => w[0] === f.who)?.[2], ...f.labels.map((l) => `label:"${l.replace(/"/g, "")}"`), `sort:${f.sort}`]
      .filter(Boolean).join(" ");
  }

  changed() { return this.f.state !== DEFAULTS.state || Boolean(this.f.who) || this.f.labels.length > 0 || this.f.sort !== DEFAULTS.sort; }

  set(patch, cx) {
    this.f = { ...this.f, ...patch };
    const { state, who, sort } = this.f;
    localStorage.setItem(`endfield.github.${this.kind}`, JSON.stringify({ state, who, sort }));
    this.refresh(cx);
    cx.notify();
  }

  clear(cx) {
    this.input.set_value(""); this.text = ""; this.menu = null;
    this.set({ ...DEFAULTS, labels: [] }, cx);
  }

  refresh(cx) {
    const k = key(), { cwd, on } = location();
    if (k !== this.key) { this.key = k; this.items = []; this.error = null; this.repo = undefined; this.detail = null; this.menu = null; this.f.labels = []; }
    this.at = Date.now();
    if (!cwd) { this.error = "No folder"; return; }
    if (this.loading) return;
    this.loading = true;
    const spec = KINDS[this.kind], q = this.query();
    const current = () => this.key === k && this.query() === q;
    cx.spawn(async (cx) => {
      try {
        if (this.repo === undefined) {
          const repo = await repoFolder(cwd, on);
          if (this.key !== k) return;
          this.repo = repo;
        }
        if (!this.repo) { this.items = []; this.error = "No git repository here or one folder down"; return; }
        const r = await exec("gh", [spec.cmd, "list", "--state", "all", "--limit", String(LIMIT), "--search", q, "--json", spec.fields], { cwd: this.repo.cwd, on, ...GH });
        if (!current()) return;
        if (r.code !== 0) { this.items = []; this.error = (r.stderr || r.stdout).trim().split("\n")[0] || "gh failed"; return; }
        this.items = JSON.parse(r.stdout); this.error = null;
      } catch (e) {
        if (current()) { this.items = []; this.error = /start|not found|ENOENT/i.test(String(e)) ? "Needs the GitHub CLI, gh, signed in" : String(e); }
      } finally {
        this.loading = false;
        // The folder or the filters changed while this read ran, and their own refresh was skipped.
        if (!current()) this.refresh(cx);
        cx.notify();
      }
    });
  }

  loadLabels(cx) {
    if (!this.repo || this.labelList?.cwd === this.repo.cwd) return;
    const list = { cwd: this.repo.cwd, items: null };
    this.labelList = list;
    cx.spawn(async (cx) => {
      try {
        const r = await exec("gh", ["label", "list", "--limit", "200", "--json", "name,color"], { cwd: list.cwd, on: location().on, ...GH });
        list.items = r.code === 0 ? JSON.parse(r.stdout).sort((a, b) => a.name.localeCompare(b.name)) : [];
      } catch { list.items = []; }
      cx.notify();
    });
  }

  toggleMenu(name, cx) {
    this.menu = this.menu === name ? null : name;
    if (this.menu === "labels") this.loadLabels(cx);
    cx.notify();
  }

  web(n) {
    if (this.repo) exec("gh", [KINDS[this.kind].cmd, "view", String(n), "--web"], { cwd: this.repo.cwd, on: location().on, ...GH }).catch(() => {});
  }

  // The list stays loaded under the detail, so Back is instant.
  show(n, cx) {
    if (!this.repo) return;
    const k = this.key, d = { number: n, data: null, error: null };
    this.detail = d; this.menu = null;
    this.handle.focus();
    cx.spawn(async (cx) => {
      try {
        const r = await exec("gh", [KINDS[this.kind].cmd, "view", String(n), "--json", KINDS[this.kind].view], { cwd: this.repo.cwd, on: location().on, ...GH });
        if (this.detail !== d || this.key !== k) return;
        if (r.code !== 0) d.error = (r.stderr || r.stdout).trim().split("\n")[0] || "gh failed";
        else d.data = JSON.parse(r.stdout);
      } catch (e) { d.error = String(e); }
      cx.notify();
    });
    cx.notify();
  }

  back(cx) { this.detail = null; cx.notify(); }

  stateMark(C, it) { return it.state === "OPEN" ? null : STATE[it.state]?.(C, this.kind === "prs") ?? null; }
  reviewMark(C, it) {
    if (this.kind !== "prs") return null;
    return it.isDraft ? ["◌ Draft", C.dim] : REVIEW[it.reviewDecision]?.(C) ?? null;
  }

  // A label is its own colour as a square, so the text stays the row's.
  labels(C, it, max = 3) {
    return (it.labels ?? []).slice(0, max).map((l) => h_flex().flex_none().gap(4).items_center()
      .child(div().size(7).flex_none().bg(`#${l.color}`))
      .child(micro(l.name, C.muted, 9)));
  }

  // CI: check runs carry status and conclusion, commit statuses a state.
  checks(C, it) {
    const runs = it.statusCheckRollup ?? [];
    if (!runs.length) return null;
    const result = (c) => {
      const s = (c.conclusion || c.state || c.status || "").toUpperCase();
      return ["SUCCESS", "NEUTRAL", "SKIPPED"].includes(s) ? "ok" : ["FAILURE", "ERROR", "TIMED_OUT", "CANCELLED", "ACTION_REQUIRED", "STARTUP_FAILURE"].includes(s) ? "fail" : "wait";
    };
    const failed = runs.filter((c) => result(c) === "fail"), waiting = runs.filter((c) => result(c) === "wait").length;
    const passed = runs.length - failed.length - waiting;
    return v_flex().gap(4)
      .child(spaced([["Checks", C.muted], failed.length > 0 && [`✕ ${failed.length} failed`, C.error], waiting > 0 && [`▶ ${waiting} running`, C.flow], passed > 0 && [`✓ ${passed} passed`, C.text]], C.muted))
      .children(failed.slice(0, 5).map((c) => div().min_w(0).truncate().text_size(11).text_color(C.muted).child(c.name || c.context)));
  }

  detailView(C) {
    const d = this.detail, it = d.data, pr = this.kind === "prs";
    const mark = it && (STATE[it.state]?.(C, pr) ?? null), review = it && this.reviewMark(C, it);
    return v_flex().id(`gh-${this.kind}-detail`).flex_1().min_h(0).overflow_y_scrollbar().px(14).pt(14).pb(18).gap(12)
      .child(h_flex().gap(8).items_center()
        .child(pill(C, "gh-back", "Back", { kind: "ghost", knob: null, h: 24, tip: "Back to the list (Esc)", action: (_e, cx) => this.back(cx) }))
        .child(micro(`#${d.number}`, C.muted))
        .when(Boolean(mark), (el) => el.child(micro(mark[0], mark[1])))
        .child(div().flex_1())
        .child(pill(C, "gh-web", "Open on GitHub", { kind: "ghost", knob: null, h: 24, action: () => this.web(d.number) })))
      .when(!it, (el) => el.child(div().text_size(12).text_color(d.error ? C.error : C.muted).child(d.error || "Reading GitHub")))
      .when(Boolean(it), (el) => el
        .child(div().text_size(15).font_semibold().child(it.title))
        .child(h_flex().flex_wrap().gap(10).items_center()
          .child(spaced([it.author?.login ?? "?", `${ago(it.createdAt)} ago`], C.muted))
          .when(Boolean(review), (el) => el.child(micro(review[0], review[1])))
          .children(this.labels(C, it, 6)))
        .when(pr, (el) => el.child(spaced([`${it.headRefName} → ${it.baseRefName}`, `${it.changedFiles} files`, [`+${it.additions}`, C.text], [`-${it.deletions}`, C.error]], C.muted)))
        .when(pr, (el) => el.child(this.checks(C, it) ?? div()))
        .child(div().border_t(1).border_color(C.hair).pt(12).text_size(12.5)
          // GitHub text is other people's: no raw HTML.
          .child(it.body?.trim() ? TextView.markdown(`gh-body-${d.number}`, it.body).raw_html(false).selectable(true) : div().text_color(C.muted).child("No description")))
        .child(div().border_t(1).border_color(C.hair).pt(12).child(micro(`${it.comments?.length ?? 0} comments`, C.muted)))
        .children((it.comments ?? []).map((c, i) => v_flex().gap(6).p(10).rounded(3).bg(C.raised).border_1().border_color(C.hair)
          .child(spaced([c.author?.login ?? "?", `${ago(c.createdAt)} ago`], C.muted))
          .child(div().text_size(12.5).child(TextView.markdown(`gh-comment-${d.number}-${i}`, c.body ?? "").raw_html(false).selectable(true))))));
  }

  row(C, it) {
    const mark = this.stateMark(C, it) ?? this.reviewMark(C, it), pr = this.kind === "prs";
    return v_flex().id(`gh-${it.number}`).flex_none().px(8).py(7).gap(5).rounded(3).cursor_pointer().hover((s) => s.bg(C.sunken))
      .on_click((_e, cx) => this.show(it.number, cx))
      .child(h_flex().gap(8).items_center().min_w(0)
        .child(micro(`#${it.number}`, C.muted).flex_none())
        .child(div().flex_1().min_w(0).truncate().text_size(12.5).font_medium().text_color(it.state === "OPEN" ? C.text : C.muted).child(it.title))
        .when(Boolean(mark), (el) => el.child(micro(mark[0], mark[1]).flex_none())))
      .child(h_flex().gap(10).items_center().min_w(0)
        .child(spaced([it.author?.login, pr ? it.headRefName : it.comments?.length ? `${it.comments.length} comments` : null, ago(it.updatedAt)], C.muted).flex_shrink(1))
        .children(this.labels(C, it)));
  }

  toggle(C, id, label, on, action, tip) {
    return pill(C, id, label, { kind: on ? "ink" : "ghost", knob: null, h: 24, tip, action });
  }

  filterBar(C) {
    const spec = KINDS[this.kind], f = this.f;
    const sortName = SORTS.find((s) => s[0] === f.sort)[1];
    return v_flex().flex_none().px(14).pb(10).gap(8).border_b(1).border_color(C.hair)
      .child(h_flex().flex_wrap().gap(6).items_center()
        .children(Object.keys(spec.states).map((s) => this.toggle(C, `gh-state-${s}`, cap(s), f.state === s, (_e, cx) => { this.menu = null; this.set({ state: s }, cx); })))
        .child(div().flex_1())
        .child(this.toggle(C, "gh-sort", `${sortName} ▾`, this.menu === "sort", (_e, cx) => this.toggleMenu("sort", cx), "Sort")))
      // Who is one choice at a time; the chosen one again goes back to everyone's.
      .child(h_flex().flex_wrap().gap(6).items_center()
        .children(spec.who.map(([id, label]) => this.toggle(C, `gh-who-${id}`, label, f.who === id, (_e, cx) => this.set({ who: f.who === id ? null : id }, cx))))
        .child(this.toggle(C, "gh-labels", f.labels.length ? `Labels (${f.labels.length}) ▾` : "Labels ▾", this.menu === "labels" || f.labels.length > 0,
          (_e, cx) => this.toggleMenu("labels", cx))))
      .child(h_flex().gap(8).items_center()
        .child(div().id("gh-text").flex_1().min_w(0).h(28).px(10).flex().items_center().rounded(3).border_1().border_color(C.hairStrong).bg(C.raised).cursor_text()
          .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
          .child(Input.new(this.input).h_full().text_size(12).text_color(C.text)))
        .when(this.changed() || Boolean(this.text), (el) => el.child(this.toggle(C, "gh-clear", "Clear filters", false, (_e, cx) => this.clear(cx)))))
      .when(Boolean(this.menu), (el) => el.child(this.menuView(C)));
  }

  // Sort and Labels open under the bar, so the list stays in view while choosing.
  menuView(C) {
    const option = (id, label, on, action, color) => h_flex().id(id).h(28).flex_none().px(8).gap(8).items_center().rounded(2).cursor_pointer()
      .when(on, (el) => el.bg(C.selBg)).when(!on, (el) => el.hover((s) => s.bg(C.sunken))).on_click(action)
      .child(div().w(12).text_size(11).text_color(on ? C.selText : C.muted).child(on ? "✓" : ""))
      .when(Boolean(color), (el) => el.child(div().size(8).flex_none().bg(`#${color}`)))
      .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(on ? C.selText : C.text).child(label));
    const box = v_flex().id(`gh-menu-${this.menu}`).max_h(240).overflow_y_scrollbar().p(4).gap(1).rounded(3).border_1().border_color(C.hair).bg(C.raised);
    if (this.menu === "sort") return box.children(SORTS.map(([id, label]) => option(`gh-sort-${id}`, label, this.f.sort === id, (_e, cx) => { this.menu = null; this.set({ sort: id }, cx); })));
    const list = this.labelList?.items;
    if (!list) return box.child(div().p(8).text_size(12).text_color(C.muted).child("Reading labels"));
    if (!list.length) return box.child(div().p(8).text_size(12).text_color(C.muted).child("This repository has no labels"));
    const picked = this.f.labels;
    return box
      .children(list.map((l) => option(`gh-label-${l.name}`, l.name, picked.includes(l.name),
        (_e, cx) => this.set({ labels: picked.includes(l.name) ? picked.filter((x) => x !== l.name) : [...picked, l.name] }, cx), l.color)))
      .when(picked.length > 1, (el) => el.child(div().px(8).py(4).text_size(11).text_color(C.muted).child("Shows items with every chosen label")));
  }

  emptyText(shown) {
    if (this.error) return this.error;
    if (this.loading && !this.items.length) return "Reading GitHub";
    if (this.items.length && !shown.length) return `Nothing here matches “${this.text.trim()}”`;
    const what = `${this.f.state === "all" ? "" : `${this.f.state} `}${KINDS[this.kind].noun}`;
    return this.f.who || this.f.labels.length ? `No ${what} match these filters` : `No ${what}`;
  }

  render(cx) {
    const C = palette(), spec = KINDS[this.kind];
    if (!checking() && this.shown() && (key() !== this.key || Date.now() - this.at > POLL_MS)) this.refresh(cx);
    const needle = this.text.trim().toLowerCase().replace(/^#/, "");
    const shown = needle ? this.items.filter((it) => String(it.number).startsWith(needle) || it.title.toLowerCase().includes(needle)) : this.items;
    const count = `${shown.length}${!needle && this.items.length === LIMIT ? "+" : ""}${this.f.state === "all" ? "" : ` ${this.f.state}`}`;
    return root(C, v_flex().size_full().min_h(0).bg(C.ground)
      .track_focus(this.handle)
      .on_key_down((e, cx) => {
        if (e.key !== "escape") return;
        if (this.menu) { this.menu = null; cx.notify(); cx.stop_propagation(); }
        else if (this.detail) { this.back(cx); cx.stop_propagation(); }
      })
      .when(Boolean(this.detail), (el) => el.child(this.detailView(C)))
      .when(!this.detail, (el) => el
        .child(h_flex().flex_none().px(14).pt(14).pb(10).gap(10).items_center()
          .child(path(spec.title, C.text, C.muted, { size: 15, weight: 600 }).flex_shrink(1))
          .child(micro(count, C.muted).flex_none())
          .when(Boolean(this.repo?.sub), (el) => el.child(div().min_w(0).truncate().tooltip(this.repo.cwd).child(micro(`in ${this.repo.sub}`, C.dim))))
          .child(div().flex_1())
          .child(this.toggle(C, "gh-reload", this.loading ? "Reading" : "Reload", false,
            (_e, cx) => { if (!this.loading) { this.repo = undefined; this.labelList = null; } this.refresh(cx); cx.notify(); }, "Read GitHub again")))
        .when(this.repo !== null, (el) => el.child(this.filterBar(C)))
        .child(v_flex().id(`gh-${this.kind}-list`).flex_1().min_h(0).overflow_y_scrollbar().px(6).py(6)
          .when(this.loading && this.items.length > 0, (el) => el.opacity(0.55))
          .children(shown.map((it) => this.row(C, it)))
          .when(!shown.length, (el) => el.child(v_flex().px(8).py(10).gap(10).items_start()
            .child(div().text_size(12).text_color(this.error ? C.error : C.muted).child(this.emptyText(shown)))
            .when(!this.error && (this.changed() || Boolean(this.text)), (el) => el.child(this.toggle(C, "gh-empty-clear", "Clear filters", false, (_e, cx) => this.clear(cx)))))))));
  }
}
