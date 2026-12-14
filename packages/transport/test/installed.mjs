// Run against an explicitly provisioned loopback fixture. Read the short-lived
// credential from stdin only. Nothing in the output grants access to the API.
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { io } from "socket.io-client";
import {
  append, checkpoint, continueView, empty, heads, pageOf, project, projection, protocol,
  Reader, rebuild, sha, slotFor, verifyFrame,
} from "../src/index.ts";

let input = "";
for await (const chunk of process.stdin) input += chunk;
const { endpoint, run, token, file, phase, attachment } = JSON.parse(input);
assert.match(endpoint, /^http:\/\/127\.0\.0\.1:\d+$/);
assert(["interrupt", "resume"].includes(phase));
const target = { run_id: run, limit: 100 };
const slot = await slotFor(attachment, target);
const controller = new AbortController();
const db = new DatabaseSync(file);
db.exec("CREATE TABLE IF NOT EXISTS state (slot TEXT PRIMARY KEY, writer TEXT, data TEXT)");
const store = {
  async take(key, writer) {
    const row = db.prepare("INSERT INTO state(slot, writer) VALUES(?,?) ON CONFLICT(slot) DO UPDATE SET writer=excluded.writer RETURNING data").get(key, writer);
    return row.data ? JSON.parse(row.data) : undefined;
  },
  async commit(key, writer, next) {
    const data = JSON.stringify({ writer, projection: next, views: project(next) });
    const update = db.prepare("UPDATE state SET data=? WHERE slot=? AND writer=?").run(data, key, writer);
    assert.equal(update.changes, 1);
  },
  async clear(key, writer) {
    db.prepare("DELETE FROM state WHERE slot=? AND writer=?").run(key, writer);
  },
};
const ledger = [];
async function read(query, signal) {
  const res = await fetch(endpoint + "/v1/reads/run_subscription", {
    method: "POST", signal, redirect: "error", cache: "no-store",
    headers: { "Content-Type": "application/json", Authorization: "Bearer " + token,
      "MC-Request-Id": crypto.randomUUID().replaceAll("-", "") },
    body: JSON.stringify(query),
  });
  assert.equal(res.status, 200);
  const receipt = (await res.json()).reply.receipt;
  ledger.push([receipt.state, receipt.from, receipt.to]);
  return receipt;
}
const snapshot = await pageOf(await read({ ...target, protocol, projection, start: "current" }), target);
const reader = new Reader(slot, target, store);
let state = empty(snapshot);
if (phase === "interrupt") {
  assert.equal(await store.take(slot, reader.writer), undefined);
} else {
  const saved = JSON.parse(db.prepare("SELECT data FROM state WHERE slot=?").get(slot).data);
  assert.equal(saved.projection.to, 100);
  state = await reader.open(read, controller.signal);
  assert.equal(ledger[2][1], saved.projection.to);
  assert.equal(state.to, snapshot.to);
}
const socket = io(endpoint, {
  autoConnect: false, forceNew: true, reconnection: false, transports: ["websocket"],
  path: "/socket.io", auth: { token, request_id: crypto.randomUUID().replaceAll("-", "") },
});
const limit = phase === "interrupt" ? 100 : 37;
const deliveries = [];
try {
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("deadline")), 30000);
    const fail = () => { clearTimeout(timer); reject(new Error("Unexpected stream control")); };
    for (const name of ["connect_error", "gap", "resync", "behind"]) socket.on(name, fail);
    let binding;
    socket.on("connect", () => {
      binding = socket.timeout(10000).emitWithAck("subscribe", {
        ...target, limit, protocol, projection, start: "history", through: snapshot.cut_cursor,
      }).then(reply => {
        assert.equal(reply.state, "subscribed");
        if (phase === "resume") reader.bind(reply);
        return reply;
      });
    });
    socket.on("changes", async (raw, ack) => {
      try {
        const session = await binding;
        verifyFrame(raw, session, deliveries.length + 1, { ...target, limit });
        const page = await pageOf(raw, target);
        const row = { generation: raw.generation, delivery: raw.delivery, from: page.from, to: page.to };
        if (phase === "interrupt") {
          state = append(state, page);
          await store.commit(slot, reader.writer, state);
          deliveries.push({ ...row, committed: state.to, acknowledged: false });
          clearTimeout(timer);
          socket.disconnect();
          resolve();
          return;
        }
        const before = checkpoint(reader.current);
        const receipt = await reader.accept(raw);
        assert.deepEqual(checkpoint(reader.current), before);
        deliveries.push({ ...row, committed: reader.current.to, acknowledged: true });
        ack(receipt);
        if (!page.more) {
          clearTimeout(timer);
          resolve();
        }
      } catch (error) { clearTimeout(timer); reject(error); }
    });
    socket.connect();
  });
} finally {
  socket.disconnect();
}
const views = project(state);
assert.deepEqual(views.map(v => v.head), [...heads]);
const counts = {};
for (let view of views) {
  let count = 0;
  for (;;) {
    assert(JSON.stringify(view).length <= 2000);
    count += view.rows.length;
    if (!view.next) break;
    assert(view.rows.length);
    view = continueView(state, view.next);
  }
  counts[view.head] = count;
}
if (phase === "resume") {
  const fresh = await rebuild(read, { ...target, limit: 83 }, controller.signal);
  assert.deepEqual(fresh, state);
  assert.deepEqual(project(fresh), views);
  assert.equal(deliveries.at(-1).to, fresh.to);
}
const saved = JSON.parse(db.prepare("SELECT data FROM state WHERE slot=?").get(slot).data);
assert.deepEqual(saved.projection, state);
assert.deepEqual(saved.views, views);
db.close();
console.log(JSON.stringify({ run, phase, cut: snapshot.to, applied: state.to, ledger,
  digest: await sha(state.rows), views, counts, deliveries }));
