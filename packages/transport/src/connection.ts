import { Reader, slotFor, type Read } from "./reader.ts";
import { type Projection } from "./projection.ts";
import { type Store } from "./store.ts";
import {
  ensure, isObject, StreamError, type Ack, type Problem, type Query, type Selection,
} from "./wire.ts";

// Ports carry only a single authenticated attachment. Keep credentials and OS work in the host.
export interface SocketPort {
  on(event: string, listener: (data: unknown, respond?: (ack: Ack) => void) => void): unknown;
  connect(): unknown;
  disconnect(): unknown;
  timeout(ms: number): { emitWithAck(event: "subscribe", query: Query): Promise<unknown> };
}
export type Host = {
  attachment: string;
  read: Read;
  socket?: () => SocketPort;
};
export type Observation =
  | { phase: "connecting" }
  | { phase: "live" | "polling"; state: Projection }
  | { phase: "reconnecting" | "stopped"; reason: Problem };
type Notify = (event: Observation) => void;

function delay(ms: number, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    signal.throwIfAborted();
    const done = () => { signal.removeEventListener("abort", abort); resolve(); };
    const timer = setTimeout(done, ms);
    function abort() { clearTimeout(timer); reject(signal.reason); }
    signal.addEventListener("abort", abort, { once: true });
  });
}

function listen(socket: SocketPort, reader: Reader, signal: AbortSignal, notify: Notify) {
  return new Promise<never>((_, reject) => {
    signal.throwIfAborted();
    let finished = false;
    let binding: Promise<void> | undefined;
    const timer = setTimeout(() => stop(new StreamError("offline")), 12000);
    const abort = () => stop(signal.reason);
    function stop(error: unknown) {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      signal.removeEventListener("abort", abort);
      reader.disconnect();
      socket.disconnect();
      reject(error);
    }
    signal.addEventListener("abort", abort, { once: true });
    for (const event of ["disconnect", "connect_error"]) {
      socket.on(event, () => stop(new StreamError("offline")));
    }
    socket.on("connect", () => {
      if (finished || binding) return;
      binding = socket.timeout(8000).emitWithAck("subscribe", reader.query()).then(raw => {
        if (finished) return;
        reader.bind(raw);
        clearTimeout(timer);
        notify({ phase: "live", state: reader.current! });
      }).catch(stop);
    });
    async function receive(name: string, raw: unknown, respond?: (ack: Ack) => void) {
      await binding;
      if (finished || !reader.matches(raw)) return;
      ensure(isObject(raw));
      if (name !== "changes") {
        if (raw.reason === "unavailable" || raw.reason === "unsupported") throw new StreamError(raw.reason);
        throw new StreamError(name === "behind" ? "behind" : "gap");
      }
      ensure(typeof respond === "function" && raw.state === name);
      const ack = await reader.accept(raw);
      if (finished || signal.aborted) return;
      respond(ack);
      notify({ phase: "live", state: reader.current! });
    }
    for (const event of ["gap", "behind", "resync", "changes", "snapshot"]) {
      socket.on(event, (raw, ack) => { void receive(event, raw, ack).catch(stop); });
    }
    socket.connect();
  });
}

export function retryDelay(attempt: number, random = Math.random) {
  return Math.min(4000, 500 * 2 ** Math.min(attempt, 3) * (1 + 0.25 * random()));
}

// A fresh read authenticates every reconnect. Never show local rows until that succeeds.
// HTTP-only hosts repeat a bounded recovery read and do not advertise live delivery.
export async function follow(
  host: Host, target: Selection, store: Store, signal: AbortSignal, notify: Notify,
) {
  const slot = await slotFor(host.attachment, target);
  let attempt = 0;
  let outage: number | undefined;
  if (signal.aborted) return;
  notify({ phase: "connecting" });
  while (!signal.aborted) {
    const reader = new Reader(slot, target, store);
    const connected = (event: Observation) => {
      if (signal.aborted) return;
      if (event.phase === "polling" || event.phase === "live") {
        attempt = 0;
        outage = undefined;
      }
      notify(event);
    };
    try {
      const state = await reader.open(host.read, signal);
      if (host.socket) {
        await listen(host.socket(), reader, signal, connected);
      } else {
        connected({ phase: "polling", state });
        await delay(2000, signal);
      }
    } catch (error) {
      if (signal.aborted) return;
      const reason = error instanceof StreamError ? error.code : "offline";
      const recover = ["offline", "busy", "behind", "gap"].includes(reason);
      outage ??= Date.now();
      if (!recover || Date.now() - outage >= 30000) {
        connected({ phase: "stopped", reason });
        if (!recover) await reader.revoke();
        return;
      }
      connected({ phase: "reconnecting", reason });
      if (reason === "gap") await reader.revoke();
      await delay(retryDelay(attempt++), signal).catch(() => {});
    } finally {
      reader.disconnect();
    }
  }
}
