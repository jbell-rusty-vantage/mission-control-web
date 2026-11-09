"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { io, type Socket } from "socket.io-client";

type Cursor = { stream: string; position: string; generation?: number };
type EventRow = { event_id: string; kind: string; occurred_at: string; cursor: Cursor };

export default function StreamMonitor({ endpoint }: { endpoint: string }) {
  const [status, setStatus] = useState("Disconnected");
  const [rows, setRows] = useState<EventRow[]>([]);
  const [active, setActive] = useState(false);
  const cleanup = useRef<() => void>(() => {});
  useEffect(() => () => cleanup.current(), []);

  function connect(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    cleanup.current();
    const form = event.currentTarget;
    const data = new FormData(form);
    const application = String(data.get("application")).trim();
    const run = String(data.get("run")).trim();
    const socket: Socket = io(endpoint + "/missions", {
      auth: { application_id: application, token: String(data.get("token")).trim() },
      transports: ["websocket"], autoConnect: false, forceNew: true,
    });
    form.reset();
    const cursors = new Map<string, Cursor>();
    const pending = new Map<string, Cursor>();
    const seen = new Set<string>();
    let subscription = "";
    let timer: ReturnType<typeof setTimeout> | undefined;
    const remember = (cursor: Cursor) => {
      const split = cursor.position.lastIndexOf(":");
      const key = cursor.stream + "/" + (split < 0 ? "" : cursor.position.slice(0, split));
      cursors.set(key, cursor);
      return key;
    };
    const onRow = (row: EventRow) => {
      pending.set(remember(row.cursor), row.cursor);
      if (!seen.has(row.event_id)) {
        seen.add(row.event_id);
        if (seen.size > 400) seen.delete(seen.values().next().value!);
        setRows(previous => [row, ...previous].slice(0, 200));
      }
      if (!timer) timer = setTimeout(() => {
        timer = undefined;
        if (subscription && pending.size && socket.connected) {
          socket.emit("ack", { subscription_id: subscription, cursors: [...pending.values()] });
          pending.clear();
        }
      }, 125);
    };
    setRows([]);
    setActive(true);
    setStatus("Connecting");
    socket.on("connect", () => {
      setStatus("Subscribing");
      socket.emit("subscribe", { request_id: crypto.randomUUID(), application_id: application,
        target: { kind: "run", id: run }, streams: ["mission_events", "provider_frames"],
        cursors: cursors.size ? [...cursors.values()] : [{ stream: "mission_events", position: "0" }] });
    });
    socket.on("subscribed", ack => { subscription = ack.subscription_id; setStatus(ack.gap ? "Replay has a gap" : "Following run"); });
    socket.on("snapshot", notice => { if (notice.covered) remember(notice.covered); if (notice.reason === "cursor_expired" || notice.reason === "stale_generation") setStatus("Replay has a gap"); });
    socket.on("mission_event", onRow);
    socket.on("provider_frame", onRow);
    socket.on("resync_required", notice => {
      setStatus("Replay continuity changed: " + notice.code);
      if (notice.detached) socket.disconnect();
    });
    socket.on("stream_error", error => setStatus("Stream error: " + error.code));
    socket.on("connect_error", error => setStatus("Connection failed: " + error.message));
    socket.on("disconnect", reason => { subscription = ""; pending.clear(); setStatus("Disconnected: " + reason); });
    cleanup.current = () => {
      clearTimeout(timer); socket.removeAllListeners(); socket.disconnect(); socket.auth = {};
    };
    socket.connect();
  }
  return <section><h2>Run stream</h2>
    <p>Connect with your Mission Control operator session. The timeline shows the latest 200 events.</p>
    {active ? <button onClick={() => { cleanup.current(); setActive(false); setStatus("Disconnected"); }}>Close stream</button> :
      <form onSubmit={connect}><label>Application<input name="application" required defaultValue="ai-engineer" /></label>
      <label>Run ID<input name="run" required /></label>
      <label>Operator token<input name="token" required type="password" autoComplete="off" /></label>
      <button>Connect to run</button></form>}
    <p role="status">{status}</p>
    <ol>{rows.map(row => <li key={row.event_id}><time>{row.occurred_at}</time> · {row.kind} · {row.cursor.position}</li>)}</ol>
  </section>;
}
