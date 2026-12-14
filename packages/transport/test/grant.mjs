// Installed loopback test. One test person and one subtree, with an ephemeral host store.
import assert from "node:assert/strict";
import { io } from "socket.io-client";
import { follow, project, sha, StreamError } from "../src/index.ts";

let input = "";
for await (const chunk of process.stdin) input += chunk;
const { run_id, path, origin, cookie, page } = JSON.parse(input);
assert(/^http:\/\/localhost:\d+$/.test(origin));
const request = () => crypto.randomUUID().replaceAll("-", "");
const host = {
  attachment: crypto.randomUUID(),
  async read(query, signal) {
    const res = await fetch(origin + "/v1/reads/run_subscription", {
      method: "POST", signal, redirect: "error", cache: "no-store",
      headers: { "Content-Type": "application/json", Cookie: cookie, Origin: origin,
        "X-MC-Page": page, "MC-Request-Id": request() },
      body: JSON.stringify(query),
    });
    if (!res.ok) throw new StreamError("unavailable");
    return (await res.json()).reply.receipt;
  },
  socket() {
    return io(origin, {
      extraHeaders: { Cookie: cookie, Origin: origin }, auth: { page, request_id: request() },
      autoConnect: false, forceNew: true, reconnection: false, transports: ["websocket"],
    });
  },
};
let cache;
const store = {
  async take(slot, writer) { this.writer = writer; return cache; },
  async commit(slot, writer, state) {
    assert.equal(writer, this.writer);
    cache = { writer, projection: state, views: project(state) };
  },
  async clear(slot, writer) { if (writer === this.writer) cache = undefined; },
};
const events = [];
const deadline = AbortSignal.timeout(27000);
await follow(host, { run_id, path }, store, deadline, event => {
  const { phase, state, reason } = event;
  if (state) {
    assert.equal(cache.projection, state);
    assert(state.rows.every(row => (row.payload.address + "/").startsWith(path.join("/") + "/")));
  }
  const row = { phase, reason, count: state?.to, head: state?.rows.at(-1)?.kind };
  events.push(row);
  console.log(JSON.stringify(row));
});
assert.equal(events.at(-1).reason, "unavailable");
assert.equal(cache, undefined);
console.log(JSON.stringify({ invalidated: true, digest: await sha(events) }));
