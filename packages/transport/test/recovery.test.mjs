// Synthetic protocol cases. The installed witness lives in installed.mjs.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  append, checkpoint, compareSnapshot, continueView, empty, follow, heads, pageOf, project,
  projection, protocol, Reader, rebuild, remember, retryDelay, sha, slotFor, StreamError,
} from "../src/index.ts";

const target = { run_id: "run-1" };
const session = { subscription: "channel", generation: "first" };
const binding = { ...session, protocol, projection, state: "subscribed" };
const controller = () => new AbortController();
const failure = code => error => error instanceof StreamError && error.code === code;
const payload = { attempt: 1, address: "fan/item:a%2Fb/work" };
async function fact(seq, kind, fields = {}) {
  const value = { kind, at: "2026-12-12T00:00:00Z", payload: { ...payload, ...fields },
    id: seq.toString(16).padStart(64, "0") };
  return { ...value, seq, digest: await sha(value) };
}
const entry = { session: 1, generation: 1, entry: "entry-1", type: "model_call", reopened: 0 };
const rows = await Promise.all([
  fact(1, "stage.admitted"),
  fact(2, "entry.opened", { ...entry, state: "open" }),
  fact(3, "entry.closed", { ...entry, state: "closed", usage: { quantity: "2", usd: "0.000004" } }),
  fact(4, "stage.accepted"),
  fact(5, "run.ended"),
]);
function page(from, items, high = from + items.length) {
  const to = from + items.length;
  return { ...target, state: "changes", protocol, projection, scope: "scope", heads: [...heads].sort(),
    detail: "activity", from, to, items, more: to < high, high_water: high, cursor: "c" + to,
    history_cursor: "c0", cut_cursor: "c" + high };
}
const snapshot = { ...page(0, rows), state: "snapshot", items: [rows[0]] };
const read = async query => query.start === "current" ? snapshot :
  page(Number(query.cursor?.slice(1) ?? 0), rows.slice(Number(query.cursor?.slice(1) ?? 0)));

function storage() {
  return {
    commits: 0,
    async take(key, writer) { this.writer = writer; return this.saved; },
    async commit(key, writer, next) {
      if (this.writer !== writer) throw new StreamError("superseded");
      this.commits++;
      this.saved = structuredClone({ writer, projection: next, views: project(next) });
    },
    async clear(key, writer) { if (this.writer === writer) this.saved = undefined; },
  };
}

test("fixed-cut recovery, narrow snapshot and expired mark", async () => {
  const signal = controller().signal;
  const baseline = await rebuild(read, target, signal);
  const narrow = await rebuild(async q => {
    if (q.start === "current") return { state: "narrow_prefix", protocol, projection, cut_cursor: "c5" };
    assert.equal(q.through, "c5");
    return read(q);
  }, target, signal);
  assert.deepEqual(narrow, baseline);
  const expired = await rebuild(async q => {
    if (q.cursor === "c5") return { state: "gap" };
    return read(q);
  }, target, signal, baseline);
  assert.deepEqual(expired, baseline);
  const damaged = structuredClone(baseline);
  damaged.rows[1].payload.entry = "changed";
  assert.deepEqual(await rebuild(read, target, signal, damaged), baseline);
  assert.throws(() => compareSnapshot({ ...snapshot, items: [] }, baseline), failure("conflict"));
});

test("no stale delivery credit or cursor regression on smaller duplicates", async () => {
  const store = storage();
  const reader = new Reader("slot", target, store);
  await reader.open(read, controller().signal);
  reader.bind(binding);
  const frame = { ...session, ...page(0, rows.slice(0, 2), 5), delivery: 1 };
  await assert.rejects(reader.accept({ ...frame, generation: "replaced" }), failure("stale"));
  assert.deepEqual(await reader.accept(frame), { ...session, delivery: 1, cursor: "c2" });
  assert.equal(reader.current.cursor, "c5");
  assert.equal(store.commits, 1);
  await assert.rejects(reader.accept(frame), failure("stale"));
  const changed = await fact(1, "stage.failed");
  await assert.rejects(reader.accept({ ...frame, items: [changed, rows[1]], delivery: 2 }), failure("conflict"));
  assert.throws(() => append(reader.current, page(5, [{ ...rows[0], seq: 6 }])), failure("conflict"));
  assert.equal(store.commits, 1);
});

test("write failure or superseded writer cannot acknowledge a new frame or erase the replacement", async () => {
  const store = storage();
  const reader = new Reader("slot", target, store);
  await reader.open(read, controller().signal);
  reader.bind(binding);
  const replacement = new Reader("slot", target, store);
  await replacement.open(read, controller().signal);
  const late = await fact(6, "output.edited", { revision: "next", parent: "old" });
  await assert.rejects(reader.accept({ ...session, ...page(5, [late]), delivery: 1 }), failure("superseded"));
  await reader.revoke();
  assert.equal(store.saved.writer, replacement.writer);
  replacement.bind(binding);
  const ack = await replacement.accept({ ...session, ...page(5, [late]), delivery: 1 });
  assert.equal(ack.cursor, "c6");
  assert.equal(store.saved.projection.rows.at(-1).kind, "output.edited");
  await assert.rejects(replacement.markSeen({ ...checkpoint(replacement.current), to: 5 }), failure("stale"));
});

test("closed payloads reject new keys, hidden material, invalid scope and out-of-order facts", async () => {
  const wrong = [
    ["schema", await fact(1, "entry.opened", { ...entry, type: "reasoning", state: "open" })],
    ["schema", await fact(1, "command.accepted", { command: "private_value" })],
    ["schema", await fact(1, "entry.opened", { ...entry, state: "open", body: "no" })],
    ["unsupported", await fact(1, "entry.unknown")],
    ["gap", rows[1]],
    ["digest", { ...rows[0], digest: "changed" }],
  ];
  for (const [code, row] of wrong) await assert.rejects(pageOf(page(0, [row]), target), failure(code));
  await assert.rejects(pageOf({ ...snapshot, hidden: 3 }, target), failure("schema"));
  await assert.rejects(pageOf(snapshot, { ...target, path: ["fan", "item:other"] }), failure("scope"));
  await assert.rejects(pageOf(snapshot, { ...target, depth: 2 }), failure("scope"));
  await pageOf(snapshot, { ...target, path: ["fan", "item:a/b"] });
  assert.notEqual(await slotFor("first", target), await slotFor("second", target));
  assert.notEqual(await slotFor("first", target), await slotFor("first", { ...target, path: ["fan"] }));
  assert.equal(await slotFor("first", target), await slotFor("first", { ...target, limit: 4 }));
});

test("eight bounded views, exact postings, abandonment and backfill, stale continuation", async () => {
  let state = empty(snapshot);
  state = append(state, page(0, rows.slice(0, 2)));
  state = remember(state, checkpoint(state));
  state = append(state, page(2, rows.slice(2)));
  const additions = [
    await fact(6, "entry.opened", { ...entry, entry: "second", state: "open" }),
    await fact(7, "entry.closed", { ...entry, entry: "second", state: "abandoned", abandoned: "worker_lost" }),
    await fact(8, "entry.opened", { ...entry, entry: "second", reopened: 1, state: "open", filled_in: true }),
    await fact(9, "entry.closed", { ...entry, entry: "second", reopened: 1, state: "closed" }),
    await fact(10, "entry.closed", { ...entry, entry: "third", type: "checklist", state: "closed" }),
    await fact(11, "entry.closed", { ...entry, entry: "fourth", type: "knowledge_read", state: "closed" }),
    await fact(12, "subagent.begin"),
    ...await Promise.all(Array.from({ length: 70 }, (_, i) =>
      fact(13 + i, "stage.ready", { address: "fan/item:k" + i, attempt: 0 }))),
  ];
  state = append(state, await pageOf(page(5, additions), target));
  const views = project(state);
  assert.deepEqual(views.map(v => v.head), [...heads]);
  assert(views.every(v => v.rows.length && JSON.stringify(v).length <= 2000));
  assert.equal(views[1].rows[0].value, "worker_lost");
  assert.equal(views[5].rows[0].value, "USD 0.000004");
  assert.equal(views[7].rows.at(-1).value, "USD 0.000004");
  let view = views[6], count = 0;
  for (;;) {
    count += view.rows.length;
    if (!view.next) break;
    assert.throws(() => continueView(state, { ...view.next, cutoff: 0 }), failure("stale"));
    view = continueView(state, view.next);
    assert(view.rows.length > 0);
  }
  assert.equal(count, 71);
});

test("generation loss hides local rows, reauthenticates and clears a revoked scope", async () => {
  const store = storage(), phases = [];
  const listeners = new Map();
  let number = 0;
  const socket = () => ({
    on(name, handler) { listeners.set(name, handler); },
    timeout() { return this; },
    async emitWithAck(event, query) {
      assert.equal(event, "subscribe");
      assert.equal(query.cursor, "c5");
      return binding;
    },
    connect() { listeners.get("connect")(); },
    disconnect() {},
  });
  await follow({ attachment: "first", socket, read }, target, store, controller().signal, event => {
    phases.push(event.phase);
    if (event.phase === "live") {
      listeners.get("gap")({ ...binding, generation: "other", reason: "unavailable" });
      if (number++ === 0) listeners.get("disconnect")();
      else listeners.get("gap")({ ...binding, reason: "unavailable" });
    } else assert(!event.state);
  });
  assert.deepEqual(phases, ["connecting", "live", "reconnecting", "live", "stopped"]);
  assert.equal(store.saved, undefined);
  assert.equal(retryDelay(0, () => 0), 500);
  assert.equal(retryDelay(12), 4000);
});
