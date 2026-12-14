// Contract check for the opt-in, disposable web host. No credential or profile is read here.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { binding, draftKey, rebuild, sha } from "../src/index.ts";

const [origin, phase] = process.argv.slice(2);
assert.match(origin, /^http:\/\/127\.0\.0\.1:\d{4,5}$/);
assert(["initial", "complete", "offline", "closed"].includes(phase));
const log = [];
async function call(body, status = 200, patch = {}) {
  const res = await fetch(origin + "/api/workspace/fixture", {
    method: "POST", signal: AbortSignal.timeout(12000), cache: "no-store", redirect: "error",
    headers: { Origin: origin, "Sec-Fetch-Site": "same-origin", "Content-Type": "application/json", ...patch },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  assert.doesNotMatch(text, /"token"|"short_code"|"authorization"|Bearer |"cookie"|eyJ[\w-]{10,}\./i);
  const reply = JSON.parse(text);
  log.push({ action: body.action, project: body.target?.project, status: res.status, problem: reply.problem,
    start: body.query?.start, from: reply.from, to: reply.to, time: new Date().toISOString() });
  assert.equal(res.status, status, JSON.stringify(log.at(-1)));
  assert.match(res.headers.get("cache-control"), /no-store/);
  return reply;
}
const list = { action: "list" };
if (phase === "offline" || phase === "closed") {
  const res = await call(list, phase === "closed" ? 404 : 503);
  assert.equal(res.problem, phase === "closed" ? "unavailable" : "offline");
  console.log(JSON.stringify({ phase, log }, null, 2));
} else {
  const projects = await call(list);
  assert.equal(projects.length, 2);
  await call(list, 403, { Origin: "https://example.invalid" });
  await call(list, 403, { "Sec-Fetch-Site": "cross-site" });
  const views = [];
  for (const item of projects) {
    const target = binding(item);
    const other = projects.find(p => p.project !== item.project);
    assert(other && other.attachment !== item.attachment && other.run !== item.run);
    for (const field of ["attachment", "run", "project"]) {
      const wrong = { ...target, [field]: other[field] };
      await call({ action: "inspect", target: wrong }, 403);
      await call({ action: "report", target: wrong }, 403);
    }
    await call({ action: "launch_start", target }, 403);
    await call({ action: "timeline", target, query: { run_id: other.run } }, 403);
    const plan = await call({ action: "inspect", target });
    assert.deepEqual(binding(plan), target);
    assert.equal(plan.seal.validation, "passed");
    assert.equal(plan.seal.approval, "approved");
    assert.equal(plan.seal.decision, "person");
    assert.equal(plan.seal.findings.refusals, 0);
    const read = query => call({ action: "timeline", target, query });
    const signal = new AbortController().signal;
    const selection = { run_id: item.run, limit: 100 };
    const first = await rebuild(read, selection, signal);
    const again = await rebuild(read, selection, signal, first);
    assert.deepEqual(first.rows, again.rows.slice(0, first.to));
    assert.equal(first.to, first.rows.length);
    let report, evidence;
    if (plan.accepted) {
      report = await call({ action: "report", target });
      assert.equal(report.hash, "sha256:" + createHash("sha256").update(report.text).digest("hex"));
      assert.equal(Buffer.byteLength(report.text), report.bytes);
      assert.equal(first.to, again.to);
      evidence = await call({ action: "members", target });
      assert.equal(evidence.members.length, item.project === "atlas" ? 3 : 6);
      for (const [index, member] of evidence.members.entries()) {
        const key = "k0" + index;
        assert.equal(member.key, key);
        assert.equal(member.address, "fan/item:" + key + "/work");
        assert.equal(member.text, key);
        assert.equal(member.hash, "sha256:" + createHash("sha256").update(key).digest("hex"));
      }
      await call({ action: "members", target: { ...target, attachment: other.attachment } }, 403);
      await call({ action: "members", target, address: "foreign" }, 403);
    } else {
      assert.equal(phase, "initial");
      await call({ action: "report", target }, 403);
    }
    views.push({ plan, report, evidence, boundary: first.to, eventsDigest: await sha(first.rows) });
  }
  assert.notEqual(draftKey(views[0].plan), draftKey(views[1].plan));
  console.log(JSON.stringify({ phase, views, log }, null, 2));
}
