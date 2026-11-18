"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { io, type Socket } from "socket.io-client";
import { MissionMap, type MissionMapEvent } from "@belllabs/mission-control-react";
import { Workspace, type OperatorRun } from "./workspace";
import { LineageList, mergeLineage, type Lineage, type LineageNotice } from "./lineage";

type Cursor = { stream: string; position: string; generation?: number };
type Envelope = {
  event_id: string; kind: string; occurred_at: string; cursor: Cursor;
  stream: "mission_events" | "provider_frames"; execution_ref?: string; generation?: number;
  payload?: { unit_key?: string; lane_profile?: string } | null;
  subordinate_ref?: { native_child_ref?: string } | null;
};
type EventRow = MissionMapEvent & { cursor: Cursor };

export default function StreamMonitor({ endpoint }: { endpoint: string }) {
  const [status, setStatus] = useState("Disconnected");
  const [rows, setRows] = useState<EventRow[]>([]);
  const [session, setSession] = useState<OperatorRun | null>(null);
  const [gap, setGap] = useState("");
  const [lineage, setLineage] = useState<Lineage | null>(null);
  const cleanup = useRef<() => void>(() => {});
  useEffect(() => () => cleanup.current(), []);

  function connect(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    cleanup.current();
    const form = event.currentTarget;
    const data = new FormData(form);
    const application = String(data.get("application")).trim();
    const run = String(data.get("run")).trim();
    const token = String(data.get("token")).trim();
    const socket: Socket = io(endpoint + "/missions", {
      auth: { application_id: application, token },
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
    const onRow = (row: Envelope) => {
      pending.set(remember(row.cursor), row.cursor);
      if (!seen.has(row.event_id)) {
        seen.add(row.event_id);
        if (seen.size > 400) seen.delete(seen.values().next().value!);
        const event: EventRow = {
          id: row.event_id, kind: row.kind, at: row.occurred_at, stream: row.stream, cursor: row.cursor,
          execution: row.execution_ref, generation: row.generation, unit: row.payload?.unit_key,
          lane: row.payload?.lane_profile, child: row.subordinate_ref?.native_child_ref,
        };
        setRows(previous => [...previous, event].slice(-200));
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
    setGap("");
    setLineage(null);
    setSession({ application, run, token });
    setStatus("Connecting");
    socket.on("connect", () => {
      setStatus("Subscribing");
      socket.emit("subscribe", { request_id: crypto.randomUUID(), application_id: application,
        target: { kind: "run", id: run }, streams: ["mission_events", "provider_frames"], include_descendants: true,
        cursors: cursors.size ? [...cursors.values()] : [{ stream: "mission_events", position: "0" }] });
    });
    socket.on("subscribed", ack => {
      subscription = ack.subscription_id;
      setStatus("Following run");
      if (ack.gap) setGap("The backend reported a gap in the replay.");
    });
    socket.on("snapshot", notice => {
      if (notice.covered) remember(notice.covered);
      if (notice.reason === "cursor_expired" || notice.reason === "stale_generation") {
        setGap("Replay coverage changed · " + notice.reason);
      }
    });
    socket.on("mission_event", onRow);
    socket.on("provider_frame", onRow);
    socket.on("lineage", (notice: LineageNotice) => setLineage(previous => mergeLineage(previous, notice)));
    socket.on("resync_required", (notice: { code: string; detached: boolean; replay_from: Cursor[] }) => {
      for (const cursor of notice.replay_from) pending.delete(remember(cursor));
      setGap("Replay continuity changed · " + notice.code);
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
  function close() {
    cleanup.current();
    cleanup.current = () => {};
    setSession(null);
    setRows([]);
    setGap("");
    setLineage(null);
    setStatus("Disconnected");
  }

  return <><section><h2>Run stream</h2>
    <p>Connect with your scoped Mission Control operator session. Open the stream before the run starts to follow its provider frames from the beginning.</p>
    {session ? <><p>{session.application} · {session.run}</p><button onClick={close}>Close stream</button></> :
      <form onSubmit={connect}><label>Application<input name="application" required defaultValue="ai-engineer" /></label>
      <label>Run ID<input name="run" required /></label>
      <label>Operator token<input name="token" required type="password" autoComplete="off" /></label>
      <button>Connect to run</button></form>}
    <p role="status">{status}</p>
    {gap && <p role="status">{gap}</p>}
  </section>
  {session && <><section><h2>Mission map</h2>
    <p>Each room follows an observed activity. The map holds the newest 200 events in delivery order.</p>
    <MissionMap mode="stream" events={rows} />
    {lineage && <LineageList value={lineage} />}
    {rows.length > 0 && <details><summary>Event stream</summary><ol>{[...rows].reverse().map(row =>
      <li key={row.id}><time dateTime={row.at}>{row.at}</time> · {row.kind} · {row.cursor.position}</li>)}</ol></details>}
  </section><Workspace session={session} /></>}
  </>;
}
