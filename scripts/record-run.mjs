import { io } from "socket.io-client";
import { readFileSync, openSync, writeSync, fsyncSync, closeSync } from "node:fs";

const [origin, application, run, tokenFile, output] = process.argv.slice(2);
if (!output) throw new Error("Expected API origin, application, run ID, operator-token file and new JSONL file");
const fd = openSync(output, "wx", 0o600);
const socket = io(origin + "/missions", {
  transports: ["websocket"], auth: { application_id: application, token: readFileSync(tokenFile, "utf8").trim() },
  extraHeaders: { Origin: "http://127.0.0.1:3101" }, autoConnect: false,
});
const cursors = new Map();
const seen = new Set();
const pending = new Map();
let subscription;
function record(type, data) {
  writeSync(fd, JSON.stringify({ type, received_at: new Date().toISOString(), data }) + "\n");
}
function remember(cursor) {
  const pos = cursor.position.lastIndexOf(":");
  const key = cursor.stream + "/" + (pos < 0 ? "" : cursor.position.slice(0,pos));
  cursors.set(key,cursor);
  return key;
}
socket.on("connect", () => {
  socket.emit("subscribe", { request_id: crypto.randomUUID(), application_id: application,
    target: {kind:"run", id:run}, streams:["mission_events","provider_frames"],
    cursors:cursors.size ? [...cursors.values()] : [{stream:"mission_events",position:"0"}] });
});
socket.on("subscribed", data => { subscription = data.subscription_id; record("subscribed",data); console.log("Subscribed"); });
socket.on("snapshot", data => { remember(data.covered); record("snapshot",data); });
for (const type of ["mission_event","provider_frame"]) socket.on(type, row => {
  if (!seen.has(row.event_id)) { record(type,row); seen.add(row.event_id); }
  pending.set(remember(row.cursor),row.cursor);
});
const timer = setInterval(() => {
  if (pending.size && socket.connected && subscription) {
    fsyncSync(fd);
    socket.emit("ack",{subscription_id:subscription,cursors:[...pending.values()]});
    pending.clear();
  }
},125);
for (const type of ["lineage","resync_required","stream_error"]) socket.on(type, data => {
  record(type,data);
  if (type === "stream_error" || data.detached) { console.error(type, data.code); stop(1); }
});
socket.on("connect_error", err => { console.error(err.message); stop(1); });
socket.on("disconnect", reason => { subscription=undefined; pending.clear(); record("disconnect",{reason}); });
function stop(code) { clearInterval(timer); socket.disconnect(); fsyncSync(fd); closeSync(fd); process.exit(code); }
process.on("SIGINT",()=>stop(0));
process.on("SIGTERM",()=>stop(0));
socket.connect();
