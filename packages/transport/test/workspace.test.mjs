import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import {
  binding, blankDesk, draftKey, editDesk, projection, protocol, resolveBinding, restoreDesk, StreamError, workspaceQuery,
} from "../src/index.ts";
import { capture, dispatch, service } from "../../../src/lib/fixture-host.ts";

const hash = data => "sha256:" + createHash("sha256").update(data).digest("hex");
function fixture(project) {
  return {
    project, attachment: randomUUID(), run: randomUUID(), title: "Local project",
    workflow: "Test", workflowId: randomUUID(),
    seal: {
      plan: hash("plan"), configuration: hash("configuration"), validation: "passed",
      findings: { refusals: 0, open: 0, warnings: ["FORECAST_UNAVAILABLE"] },
      approval: "approved", decision: "person", stages: [],
    },
  };
}
const a = fixture("atlas");
const b = fixture("harbor");
const target = binding(a);
const items = [a, b];
const query = { protocol, projection, limit: 100, run_id: a.run, start: "current" };
const problem = code => error => error instanceof StreamError && error.code === code;

test("unsent drafts, child agents and thread selection remain independent", () => {
  let desk = blankDesk();
  const edit = event => { desk = editDesk(desk, event); };
  edit({ kind: "type", text: "unfinished" });
  edit({ kind: "focus", stage: "fan/item:k01/work" });
  edit({ kind: "type", text: "first" });
  edit({ kind: "focus", stage: "fan/item:k02/work" });
  edit({ kind: "type", text: "second" });
  edit({ kind: "new", id: "next" });
  edit({ kind: "rename", title: "Parallel" });
  edit({ kind: "type", text: "separate" });
  edit({ kind: "thread", id: "main" });
  assert.deepEqual(restoreDesk(JSON.parse(JSON.stringify(desk))), desk);
  assert.equal(desk.stage, "chat");
  assert.deepEqual(desk.threads[0].messages, {
    chat: "unfinished", "fan/item:k01/work": "first", "fan/item:k02/work": "second",
  });
  assert.equal(desk.threads[1].messages.chat, "separate");
  assert.throws(() => edit({ kind: "thread", id: "other" }), problem("scope"));
  assert.throws(() => restoreDesk({ ...desk, threads: desk.threads.concat(desk.threads) }), problem("schema"));
  assert.throws(() => edit({ kind: "focus", stage: "__proto__" }), problem("scope"));
});

test("all editor placements share one revision and refuse obsolete changes", () => {
  const note = { instruction: "Follow up", requestedModel: "unverified" };
  const edit = { kind: "propose", base: 0, stage: "read", note };
  const changed = editDesk(blankDesk(), edit);
  assert.throws(() => editDesk(changed, edit), problem("stale"));
  assert.throws(() => editDesk(changed, { kind: "discard", base: 0, stage: "read" }), problem("stale"));
  const reverted = editDesk(changed, { kind: "discard", base: 1, stage: "read" });
  assert.equal(reverted.revision, 2);
  assert.deepEqual(reverted.notes, {});
  assert.deepEqual(changed.notes.read, note);
});

test("one binding per run, project and attachment, independent of display names", () => {
  assert.equal(resolveBinding(items, target), a);
  for (const key of ["project", "attachment", "run"]) {
    assert.throws(() => resolveBinding(items, { ...target, [key]: b[key] }), problem("scope"));
    assert.throws(() => resolveBinding([a, { ...b, [key]: a[key] }], target), problem("scope"));
  }
  assert.notEqual(draftKey(a), draftKey(b));
  assert.notEqual(draftKey(a), draftKey({ ...a, attachment: randomUUID() }));
  assert.notEqual(draftKey(a), draftKey({ ...a, seal: { ...a.seal, configuration: hash("edited") } }));
});

test("a renderer cannot supply a server, another run, an act or a wider selection", async () => {
  let calls = 0;
  const read = async () => { calls++; };
  for (const patch of [{ run_id: b.run }, { server: "other" }, { limit: 101 }, { path: [] },
    { start: "current", cursor: "stale" }, { start: "resume" }, { start: "history" }, { projection: "other" }]) {
    await assert.rejects(dispatch({ action: "timeline", target, query: { ...query, ...patch } }, items, read), problem("scope"));
  }
  for (const request of [{ action: "launch_start", target }, { action: "list", target },
    { action: "report", target, url: "other" }, { action: "report", target: { ...target, project: b.project } }]) {
    await assert.rejects(dispatch(request, items, read), problem("scope"));
  }
  assert.equal(calls, 0);
  for (const q of [query, { ...query, start: "history", through: "cut" },
    { ...query, start: "resume", through: "cut", cursor: "mark" }])
    assert.deepEqual(workspaceQuery(target, q), q);
});

test("only short-lived loopback fixture profiles are accepted, with closed listings", async () => {
  const record = { ...a, token: "hidden", seal: { ...a.seal, person: "hidden" } };
  const profile = { mode: "disposable-map-v1", items: [record], origin: "http://127.0.0.1:5000",
    expires: Date.now() + 60000, token: "x".repeat(40) };
  const signal = new AbortController().signal;
  assert.deepEqual(capture(record), a);
  assert.deepEqual(service(profile, signal).items, [a]);
  for (const change of [{ mode: "other" }, { expires: Date.now() - 100 }, { expires: Date.now() + 900000 },
    { origin: "http://127.0.0.1:5000/redirect" }, { origin: "https://example.invalid" }, { items: [a, a] }]) {
    assert.throws(() => service({ ...profile, ...change }, signal), StreamError);
  }
  const show = { run_id: a.run, workflow_id: a.workflowId, accepted: false, position: 5, status: "active" };
  const list = await dispatch({ action: "list" }, [a], async () => show);
  assert.deepEqual(list, [{ ...target, title: a.title, workflow: a.workflow }]);
  await assert.rejects(dispatch({ action: "inspect", target }, items,
    async () => ({ ...show, workflow_id: b.workflowId })), problem("scope"));
  await assert.rejects(dispatch({ action: "report", target }, items, async () => show), problem("unavailable"));
});

test("reopen a fixed, accepted revision and check identity, acceptance, coverage and bytes", async () => {
  const text = "München";
  const data = Buffer.from(text);
  const size = data.length;
  const digest = hash(data);
  const id = randomUUID();
  const show = { run_id: a.run, workflow_id: a.workflowId, accepted: true, position: 8, status: "ended" };
  const revision = { revision: 1, revision_id: id, acceptance_position: 7, submission_position: 5,
    availability: "present", size, hash: digest, media_type: "text/plain" };
  const body = { state: "available", availability: "present", revision_ref: id, hash: digest, offset: 0,
    returned_bytes: size, total_bytes: size, next_offset: null, data_base64: data.toString("base64") };
  const read = (r, d) => async (op, payload) => {
    assert.equal(payload.run_id, a.run);
    if (op === "run_show") return show;
    assert.equal(payload.revision, 1);
    assert.equal(payload.address, "read");
    if (op === "run_output") return { state: "available", revision: { ...revision, ...r } };
    assert.equal(op, "run_output_body");
    return { ...body, ...d };
  };
  const request = { action: "report", target };
  assert.deepEqual(await dispatch(request, items, read()), {
    submitted: 5, accepted: 7, hash: digest, bytes: size, revision: id, text,
  });
  for (const patch of [{ revision_ref: b.run }, { next_offset: 1 }, { total_bytes: size + 1 },
    { data_base64: Buffer.alloc(size).toString("base64") }, { availability: "held" }]) {
    await assert.rejects(dispatch(request, items, read({}, patch)), StreamError);
  }
  for (const patch of [{ acceptance_position: 10 }, { acceptance_position: 4 }, { revision: 2 }])
    await assert.rejects(dispatch(request, items, read(patch)), problem("stale"));
});

test("map reads follow only fixed members and require exact custody witnesses", async () => {
  const source = randomUUID();
  const rows = ["k00", "k01", "k02"].map(key => ({
    key, status: "accepted",
    outputs: { out: { address: "fan/item:" + key + "/work", revision_id: randomUUID(), output: "out",
      attempt: 1, revision: 1, hash: hash(key), size: 3, media_type: "text/plain" } },
  }));
  const calls = [];
  const query = { action: "members", target };
  function serviceWith(index) {
    return async (op, q) => {
      calls.push([op, q.address]);
      assert.equal(q.run_id, a.run);
      if (op === "run_show")
        return { run_id: a.run, workflow_id: a.workflowId, status: "ended", accepted: true, position: 60 };
      const map = q.address === "fan";
      const row = rows.find(x => x.outputs.out.address === q.address);
      assert(map || row);
      const data = Buffer.from(map ? JSON.stringify(index) : row.key);
      const id = map ? source : row.outputs.out.revision_id;
      if (op === "run_output") return { state: "available", revision: {
        availability: "present", revision: 1, revision_id: id, hash: hash(data), size: data.length,
        submission_position: map ? 41 : 4, acceptance_position: map ? 49 : 14,
        media_type: map ? "application/json" : "text/plain",
      } };
      assert.equal(op, "run_output_body");
      return { state: "available", availability: "present", revision_ref: id, hash: hash(data),
        data_base64: data.toString("base64"), offset: 0, total_bytes: data.length, returned_bytes: data.length,
        next_offset: null };
    };
  }
  const result = await dispatch(query, items, serviceWith(rows));
  assert.deepEqual(result.members.map(m => m.text), ["k00", "k01", "k02"]);
  for (const mutate of [
    index => index.pop(),
    index => { index[1].key = "k00"; },
    index => { index[0].status = "held"; },
    index => { index[1].outputs.out.revision_id = randomUUID(); },
    index => { index[0].outputs.out.address = "other"; },
    index => { index[1].outputs.out.hash = hash("wrong"); },
  ]) {
    const index = structuredClone(rows);
    mutate(index);
    await assert.rejects(dispatch(query, items, serviceWith(index)), StreamError);
  }
  assert(!calls.some(([,addr]) => addr === "other"));
  await assert.rejects(dispatch({ ...query, address: "other" }, items, serviceWith(rows)), problem("scope"));
});
