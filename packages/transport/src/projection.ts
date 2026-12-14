import { heads, type Head, type RunFact } from "./generated.ts";
import { ensure, type Cut, type Page } from "./wire.ts";

export type Projection = Cut & { rows: RunFact[]; seen: number | null };
export type Card = { title: string; value: string; seq: number };
export type View = {
  head: Head;
  cutoff: number;
  availability: "available" | "partial" | "unavailable";
  rows: Card[];
  next?: { scope: string; head: Head; cutoff: number; offset: number };
};

export function empty(page: Page): Projection {
  return {
    run_id: page.run_id, scope: page.scope, to: 0, rows: [], seen: null,
    cursor: page.history_cursor,
  };
}

// Always validate the wire page before folding. A smaller duplicate cannot move the checkpoint.
export function append(state: Projection, page: Page): Projection {
  ensure(state.scope === page.scope && state.run_id === page.run_id, "scope");
  ensure(page.state === "changes" && page.from <= state.to, "gap");
  ensure(state.to === state.rows.length && page.to === page.from + page.items.length, "gap");
  const seen = new Set(state.rows.map(row => row.id));
  const suffix: RunFact[] = [];
  for (const [index, fact] of page.items.entries()) {
    ensure(fact.seq === page.from + index + 1, "gap");
    const existing = state.rows[fact.seq - 1];
    if (existing) {
      ensure(existing.id === fact.id && existing.digest === fact.digest, "conflict");
    } else {
      ensure(!seen.has(fact.id), "conflict");
      seen.add(fact.id);
      suffix.push(fact);
    }
  }
  if (!suffix.length) return state;
  return { ...state, rows: state.rows.concat(suffix), to: page.to, cursor: page.cursor };
}

export function remember(state: Projection, expected: Cut): Projection {
  ensure(expected.run_id === state.run_id && expected.scope === state.scope, "scope");
  ensure(state.cursor === expected.cursor && state.to === expected.to, "stale");
  return { ...state, seen: state.to };
}

function key(row: RunFact) {
  const p = row.payload;
  return "entry" in p ? [p.address, p.entry, p.reopened].join("#") : row.id;
}

export function snapshotRows(rows: RunFact[]) {
  const kept = new Map<string, RunFact>();
  for (const row of rows) {
    if (row.kind === "stage.admitted" || row.kind === "entry.opened") kept.set(key(row), row);
    if (row.kind === "entry.closed") kept.delete(key(row));
  }
  return [...kept.values()];
}

export function compareSnapshot(page: Page, state: Projection) {
  ensure(page.state === "snapshot" && state.run_id === page.run_id && state.scope === page.scope, "scope");
  ensure(page.cursor === state.cursor && page.to === state.to, "gap");
  const expected = snapshotRows(state.rows);
  ensure(page.items.length === expected.length && expected.every((row, index) =>
    row.id === page.items[index].id && row.digest === page.items[index].digest &&
    row.seq === page.items[index].seq), "conflict");
}

const terminal = new Set(["stage.accepted", "stage.rejected", "stage.failed", "stage.skipped", "stage.cancelled"]);
const trail = new Set(["web_search", "web_read", "knowledge_read", "input_opened", "file_read"]);
const lane = /(?:^|\/)(item:[^/]+|iteration:[^/]+)(?:\/|$)/;

function build(state: Projection) {
  const lists: Record<Head, Card[]> = {
    outline: [], activity: [], agents: [], trail: [], checklist: [], meters: [], grid: [], since: [],
  };
  const outline = new Map<string, Card>();
  const activity = new Map<string, Card>();
  const grid = new Map<string, Card>();
  const sessions = new Map<string, Card>();
  let micros = 0n;
  let payments = 0;
  let unknown = 0;
  let sinceCost = 0n;
  let sinceCount = 0;
  for (const row of state.rows) {
    const p = row.payload;
    const seq = row.seq;
    const title = p.address || "Run";
    const fresh = state.seen !== null && seq > state.seen;
    if (row.kind.startsWith("stage.") || row.kind.startsWith("run.")) {
      const unit = title + "#" + p.attempt;
      const card = { title: p.attempt ? title + " · attempt " + p.attempt : title, value: row.kind, seq };
      if (p.attempt && outline.get(title + "#0")?.value === "stage.ready") outline.delete(title + "#0");
      outline.set(unit, card);
      const match = title.match(lane);
      if (match) grid.set(title.slice(0, match.index! + match[0].length), card);
      if (row.kind === "stage.waiting") activity.set(unit, { ...card, value: "Waiting · reason unavailable" });
      else activity.delete(unit);
      if (fresh && (terminal.has(row.kind) || row.kind === "stage.waiting")) lists.since.push(card);
    }
    if (row.kind.startsWith("subagent.")) lists.agents.push({ title, value: row.kind, seq });
    if (fresh && row.kind === "request.opened") lists.since.push({ title, value: row.kind, seq });
    if (!("entry" in p)) continue;
    if (row.kind === "entry.opened") {
      activity.set(key(row), { title, value: p.type, seq });
      continue;
    }
    activity.delete(key(row));
    if (p.state === "abandoned") {
      lists.activity.push({ title, value: p.abandoned || "abandoned", seq });
      continue;
    }
    if (p.type === "session_started" || p.type === "session_ended") {
      sessions.set(title, { title, value: p.type, seq });
    }
    if (trail.has(p.type)) {
      lists.trail.push({ title: p.type, value: title + " · " + p.entry, seq });
    }
    if (p.type === "checklist") lists.checklist.push({ title, value: "Checklist entry · " + p.entry, seq });
    if (p.usage) {
      const [whole, fraction = ""] = p.usage.usd.split(".");
      const cost = BigInt(whole + fraction.padEnd(6, "0"));
      micros += cost;
      payments++;
      if (fresh) { sinceCost += cost; sinceCount++; }
      lists.meters.push({ title, value: p.usage.quantity + " units · USD " + p.usage.usd, seq });
    } else if (p.type === "model_call") unknown++;
  }
  lists.outline = [...outline.values()];
  lists.grid = [...grid.values()];
  lists.activity.push(...activity.values());
  lists.agents.push(...sessions.values());
  const usd = (v: bigint) => (v / 1000000n).toString() + "." + (v % 1000000n).toString().padStart(6, "0");
  if (payments) lists.meters.unshift({ title: "Posted usage", value: "USD " + usd(micros), seq: state.to });
  if (unknown) lists.meters.push({ title: "Unpriced model calls", value: String(unknown), seq: state.to });
  if (sinceCount) lists.since.push({ title: "New postings", value: "USD " + usd(sinceCost), seq: state.to });
  return lists;
}

function bounded(state: Projection, head: Head, rows: Card[], offset: number): View {
  ensure(Number.isSafeInteger(offset) && offset >= 0 && offset <= rows.length);
  const unavailable = head === "since" ? state.seen === null :
    (head === "trail" || head === "checklist" || head === "meters") && !rows.length;
  const partial = head !== "outline" || state.rows.some(row => row.kind === "stage.waiting");
  const view: View = { head, cutoff: state.to, availability: unavailable ? "unavailable" :
    partial ? "partial" : "available", rows: [] };
  for (let i = offset; i < rows.length; i++) {
    const row = rows[i];
    const clip = (s: string) => s.length > 760 ? s.slice(0, 759) + "…" : s;
    view.rows.push({ title: clip(row.title), value: clip(row.value), seq: row.seq });
    if (JSON.stringify(view).length > 1760) {
      view.rows.pop();
      view.next = { scope: state.scope, head, offset: i, cutoff: state.to };
      break;
    }
  }
  ensure(JSON.stringify(view).length <= 2000);
  return view;
}

export function project(state: Projection): View[] {
  const lists = build(state);
  return heads.map(head => bounded(state, head, lists[head], 0));
}

export function continueView(state: Projection, next: NonNullable<View["next"]>): View {
  ensure(next.scope === state.scope && next.cutoff === state.to, "stale");
  return bounded(state, next.head, build(state)[next.head], next.offset);
}
