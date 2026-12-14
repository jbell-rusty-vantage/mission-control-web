import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import {
  binding, draftKey, projection, protocol, resolveBinding, StreamError, workspaceQuery,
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
