"use client";

import { useEffect, useState } from "react";
import { Mark, ProjectRail } from "@belllabs/mission-control-react";
import {
  draftKey, follow, indexedStore, StreamError,
  type Listing, type Observation, type Overview, type Problem, type Projection,
} from "@belllabs/mission-control-transport";
import { browserHost } from "./browser-host";
import { Review } from "./review";

const store = indexedStore("mc-disposable-projections-1");
const last = "mc.fixture.current";
const failure = (e: unknown): Problem => e instanceof StreamError ? e.code : "offline";

function Notice({ title, explanation, retry }: {
  title: string; explanation: string; retry?: () => void;
}) {
  return <div className="mw-notice">
    <span className="mw-icon"><Mark name="lanes" /></span>
    <h1>{title}</h1>
    <p>{explanation}</p>
    <div className="mw-group">
      {retry && <button className="mw-primary" onClick={retry}>Try again</button>}
      <a href="/stream">Open monitor</a>
    </div>
  </div>;
}

export function Workspace() {
  const [catalog, setCatalog] = useState<Listing[]>([]);
  const [selected, setSelected] = useState("");
  const [problem, setProblem] = useState<Problem>();
  const [version, bump] = useState(0);
  const [search, setSearch] = useState("");
  function retry() {
    setCatalog([]);
    setProblem(undefined);
    bump(x => x + 1);
  }
  useEffect(() => {
    const active = new AbortController();
    const clear = () => { active.abort(); setCatalog([]); setSelected(""); setSearch(""); };
    const back = (event: PageTransitionEvent) => { if (event.persisted) retry(); };
    window.addEventListener("pagehide", clear);
    window.addEventListener("pageshow", back);
    browserHost.list(active.signal).then(items => {
      if (active.signal.aborted) return;
      let prior: string | null = null;
      try { prior = sessionStorage.getItem(last); } catch { /* no persisted selection */ }
      const item = items.find(p => p.attachment === prior) ?? items[0];
      if (!item) { setProblem("unavailable"); return; }
      setCatalog(items);
      setSelected(item.project);
    }).catch(e => { if (!active.signal.aborted) setProblem(failure(e)); });
    return () => {
      active.abort();
      window.removeEventListener("pagehide", clear);
      window.removeEventListener("pageshow", back);
    };
  }, [version]);
  const item = catalog.find(p => p.project === selected);
  const projects = catalog.filter(p => (p.title + " " + p.workflow + " " + p.run)
    .toLowerCase().includes(search.trim().toLowerCase()))
    .map(p => ({ id: p.project, label: p.title, detail: p.workflow }));
  function choose(id: string) {
    const chosen = catalog.find(row => row.project === id);
    if (!chosen) return;
    try { sessionStorage.setItem(last, chosen.attachment); } catch { /* tabs may disable storage */ }
    setSelected(id);
    setSearch("");
  }
  const rail = { projects, current: selected, onChoose: choose, filter: search, onSearch: setSearch };
  const unavailable = problem === "unavailable";
  return <div className="mw">
    {item ? <Connected key={item.attachment} item={item} rail={rail} retry={retry} /> : <>
      <ProjectRail {...rail} />
      <Notice title={problem ? (unavailable ? "No workspace attached" : "Workspace unavailable") : "Opening workspace"}
        explanation={problem ? (unavailable
          ? "This view needs a local map fixture. Start the disposable lab and its loopback host, then try again. No run has been opened."
          : "The local session could not be verified. Check the lab connection and reload the project list.")
          : "Checking which projects this local session can read."} retry={problem ? retry : undefined} />
    </>}
  </div>;
}

type Live = { plan: Overview; state: Projection; time: string };
function Connected({ item, rail, retry }: {
  item: Listing; rail: React.ComponentProps<typeof ProjectRail>; retry(): void;
}) {
  const [status, setStatus] = useState<Observation>({ phase: "connecting" });
  const [live, setLive] = useState<Live>();
  const [paused, setPaused] = useState(false);
  const [port] = useState(() => browserHost.bind(item));
  useEffect(() => {
    if (paused) return;
    const active = new AbortController();
    let current: Overview | undefined;
    const host = {
      attachment: port.attachment,
      read: async (...args: Parameters<typeof port.read>) => {
        if (args[0].start === "current") current = await port.inspect(args[1]);
        return port.read(...args);
      },
    };
    void follow(host, { run_id: item.run, limit: 100 }, store, active.signal, event => {
      if (active.signal.aborted) return;
      setStatus(event);
      if ("state" in event && current && current.run === event.state.run_id) {
        setLive({ plan: current, state: event.state, time: new Date().toLocaleTimeString() });
      } else setLive(undefined);
    }).catch(e => {
      if (active.signal.aborted) return;
      setLive(undefined);
      setStatus({ phase: "stopped", reason: failure(e) });
    });
    return () => active.abort();
  }, [item, paused, port]);
  function toggle() {
    setLive(undefined);
    setStatus({ phase: "connecting" });
    setPaused(!paused);
  }
  if (live && !paused) return <Review key={draftKey(live.plan)} {...live} rail={rail}
    report={port.report} members={port.members} disconnect={toggle} />;
  const reason = "reason" in status ? status.reason : "";
  const label = paused ? "Disconnected" : status.phase === "connecting" ? "Checking access" :
    status.phase === "reconnecting" ? "Reconnecting" :
      reason === "scope" || reason === "unavailable" ? "Attachment rejected" : "Updates stopped";
  return <>
    <ProjectRail {...rail} />
    <div className="mw-content">
      <div className="mw-toolbar"><span>{item.title} / {item.workflow}</span>
        <button className="mw-secondary" onClick={toggle}>{paused ? "Reconnect" : "Disconnect"}</button></div>
      <div role="status">
        <Notice title={label} retry={status.phase === "stopped" ? retry : undefined}
          explanation={paused ? "Run details are hidden. Reconnect to check access and resume from the last saved event."
            : status.phase === "connecting" ? "Checking the attachment and rebuilding the authorized timeline."
            : "The previous view is stale. Run details will stay hidden until the service verifies this attachment. " +
              (reason ? "Reason · " + reason : "")} />
      </div>
    </div>
  </>;
}
