"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { io } from "socket.io-client";

type Row = { position: number; address: string; kind: string; type: string };
type RecordMap = Record<string, unknown>;
const object = (v: unknown): v is RecordMap => !!v && typeof v === "object" && !Array.isArray(v);
const mark = (v: unknown): v is string => typeof v === "string" && /^[a-zA-Z0-9_-]{1,128}$/.test(v);

// Pinned run_feed compatibility view. Its positions, cursor and ACK are not
// mc.subscription/1. Never mix these rows with a workspace checkpoint.
export default function StreamMonitor({ endpoint }: { endpoint: string }) {
  const [status, setStatus] = useState("Disconnected");
  const [rows, setRows] = useState<Row[]>([]);
  const [active, setActive] = useState(false);
  const cleanup = useRef<() => void>(() => {});
  useEffect(() => () => cleanup.current(), []);
  useEffect(() => {
    if (status !== "Connecting" && status !== "Reading the snapshot") return;
    const pending = window.setTimeout(() => {
      cleanup.current();
      setStatus("Subscription timed out. Check the authenticated gateway.");
    }, 15000);
    return () => window.clearTimeout(pending);
  }, [status]);

  function connect(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    cleanup.current();
    const run = String(new FormData(event.currentTarget).get("run") ?? "").trim();
    if (!/^[a-f\d]{8}(-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(run)) {
      setStatus("Enter a run UUID.");
      return;
    }
    const socket = io(endpoint, {
      path: "/socket.io", auth: { request_id: crypto.randomUUID().replaceAll("-", "") },
      transports: ["websocket"], autoConnect: false, forceNew: true, reconnection: false,
    });
    let disposed = false;
    let generation: string | undefined;
    let visible: Row[] = [];
    let position = 0;
    let epoch = 0;
    let received = 0;
    let starting = true;
    function stop(reason: string) {
      if (disposed) return;
      disposed = true;
      generation = undefined;
      visible = [];
      socket.removeAllListeners();
      socket.disconnect();
      setRows([]);
      setActive(false);
      setStatus(reason);
    }
    cleanup.current = () => stop("Disconnected");
    function subscribe(cursor?: string) {
      if (disposed) return;
      setStatus("Connecting");
      generation = undefined;
      starting = !cursor;
      const current = ++epoch;
      const target = { run_id: run, limit: 100, ...(cursor ? { cursor } : {}) };
      socket.emit("subscribe", target, (result: unknown) => {
        if (disposed || epoch !== current) return;
        if (!object(result) || result.state !== "subscribed" || !mark(result.generation)) {
          stop("Subscription rejected. Verify the run and current access.");
          return;
        }
        generation = result.generation;
        setStatus(starting ? "Reading the snapshot" : "Following the feed from history");
      });
    }
    function receive(kind: "snapshot" | "changes", page: unknown, ack: unknown) {
      if (disposed || !generation || !object(page) || page.generation !== generation) return;
      if (page.state !== kind || page.run_id !== run || page.prefix !== "" ||
          typeof ack !== "function" || !mark(page.cursor) || !Array.isArray(page.items) ||
          page.items.length > 100 || !Number.isSafeInteger(page.high_water) ||
          (kind === "snapshot") !== starting) {
        stop("Feed mismatch. Reconnect to read the authorized history.");
        return;
      }
      const here = generation;
      if (kind === "snapshot") {
        // The first page only describes open entries and admissions. Rebuild
        // from zero on every new connection before displaying any facts.
        const beginning = page.history_cursor;
        if (!mark(beginning)) { stop("History unavailable."); return; }
        ack({ generation: here, cursor: page.cursor });
        generation = undefined;
        queueMicrotask(() => subscribe(beginning));
        return;
      }
      const additions: Row[] = [];
      for (const item of page.items) {
        if (!object(item) || typeof item.position !== "number" || !Number.isSafeInteger(item.position) ||
            item.position <= position || item.position > Number(page.high_water) ||
            typeof item.kind !== "string" || typeof item.type !== "string" ||
            !["event", "entry.opened", "entry.closed"].includes(item.type) ||
            ["class", "terms", "data", "body", "message", "payload"].some(k => k in item) ||
            item.kind === "reasoning") {
          stop("Invalid feed page. No receipt sent.");
          return;
        }
        position = item.position;
        additions.push({
          position, kind: item.kind, type: item.type,
          address: typeof item.address === "string" && item.address ? item.address : "Run",
        });
      }
      visible = [...visible, ...additions].slice(-200);
      received += additions.length;
      setRows(visible);
      setStatus("Following run · " + received + " records through position " + position);
      ack({ generation: here, cursor: page.cursor });
    }
    setRows([]);
    setStatus("Connecting");
    setActive(true);
    socket.on("connect", () => subscribe());
    socket.on("snapshot", (page, ack) => receive("snapshot", page, ack));
    socket.on("changes", (page, ack) => receive("changes", page, ack));
    for (const event of ["gap", "resync"]) {
      socket.on(event, (notice: unknown) => {
        if (generation && object(notice) && notice.generation === generation)
          stop("Feed interrupted. Check access or narrow the run, then reconnect.");
      });
    }
    socket.on("connect_error", () => stop("Connection unavailable. Check the authenticated gateway."));
    socket.on("disconnect", () => stop("Disconnected. Reconnect for a fresh history."));
    socket.connect();
  }

  return <section>
    <h2>Run feed</h2>
    <p>For an authenticated Mission Control gateway. This compatibility view reads public entry changes
      and lifecycle events. It keeps the latest 200 records in memory. Reconnecting reads history again.</p>
    <form onSubmit={connect}>
      <label>Run ID<input name="run" disabled={active} autoComplete="off" required /></label>
      {!active && <button type="submit">Connect to run</button>}
    </form>
    {active && <button type="button" onClick={() => cleanup.current()}>Disconnect</button>}
    <p role="status">{status}</p>
    {rows.length > 0 && <ol aria-label="Run feed records">{[...rows].reverse().map(row =>
      <li key={row.position}>#{row.position} · {row.kind} · {row.type} · {row.address}</li>)}</ol>}
  </section>;
}
