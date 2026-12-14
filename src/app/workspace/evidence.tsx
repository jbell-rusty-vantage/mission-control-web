"use client";

import { useEffect, useState } from "react";
import { Mark } from "@belllabs/mission-control-react";
import {
  meanings, project, StreamError, type MapEvidence, type Overview, type Projection, type Report,
} from "@belllabs/mission-control-transport";

export function Evidence({ plan, state }: { plan: Overview; state: Projection }) {
  const { seal } = plan;
  const views = project(state);
  return <div className="mw-stack" id="evidence">
    <div className="mw-card">
      <div className="mw-line"><h2>Run evidence</h2><span className="mw-tag">Service records</span></div>
      <p>Validation, plan and decision came from the launch receipts. Status is a separate run read.
        The timeline counts subscription events.</p>
      <dl className="mw-facts mw-wide">
        {[
          ["Run", plan.run], ["Workflow", plan.workflowId], ["Plan", seal.plan],
          ["Configuration", seal.configuration], ["Approval", seal.approval + " · test " + seal.decision],
          ["Run position", plan.position], ["Events", state.to],
          ["Last event digest", state.rows.at(-1)?.digest ?? "Unavailable"],
        ].map(([name,value]) => <div key={name}><dt>{name}</dt><dd><code>{value}</code></dd></div>)}
      </dl>
    </div>
    <div className="mw-card">
      <h2>Saved views</h2><p>Summaries at event {state.to}. The browser saves these with the cursor.</p>
      {views.map(view => <details key={view.head}>
        <summary>{view.head} <small>· {view.availability}</small></summary>
        {view.rows.map((row,i) => <div className="mw-detail" key={i}>
          <span>{row.title}</span> {row.value} <small>#{row.seq}</small>
        </div>)}
        {view.next && <small>First page only. Search the timeline for more.</small>}
      </details>)}
    </div>
  </div>;
}

export function History({ state, focus }: { state: Projection; focus(stage: string): void }) {
  const [filter, setFilter] = useState("");
  const [limit, setLimit] = useState(20);
  const [boundary, hold] = useState<number>();
  const needle = filter.trim().toLowerCase();
  const rows = state.rows.slice(0, boundary ?? state.to).filter(row => {
    const p = row.payload;
    if (needle.startsWith("#")) return "#" + row.seq === needle;
    return [row.seq, row.kind, p.address, "entry" in p ? p.type : ""].join(" ")
      .toLowerCase().replaceAll("_", " ").includes(needle.replaceAll("_", " "));
  }).reverse();
  return <div className="mw-card" id="timeline">
    <div className="mw-line"><h2>Timeline</h2><small>{rows.length} {rows.length === 1 ? "event" : "events"} · newest first</small></div>
    <div className="mw-line">
      <small>{boundary === undefined ? "Following event " + state.to :
        "Held at event " + boundary + " · " + (state.to - boundary) + " newer"}</small>
      <button className="mw-link" onClick={() => hold(boundary === undefined ? state.to : undefined)}>
        {boundary === undefined ? "Hold position" : "Follow newest"}
      </button>
    </div>
    <label className="mw-search"><Mark name="search" />
      <input type="search" aria-label="Filter events" placeholder="Find a stage, event or #position" value={filter}
        onChange={e => { setFilter(e.target.value); setLimit(20); if (e.target.value) hold(boundary ?? state.to); }} />
    </label>
    {rows.slice(0, limit).map(row => {
      const p = row.payload;
      const entry = "entry" in p ? p : null;
      return <details key={row.id} className="mw-event" onToggle={e => {
        if (e.currentTarget.open) hold(previous => previous ?? state.to);
      }}>
        <summary><code>#{row.seq}</code> {entry ? entry.type.replaceAll("_"," ") : row.kind.replaceAll("."," ")}
          {entry && " · " + (row.kind === "entry.opened" ? "opened" : entry.state)}
          <small>{p.address || "Run"} · {new Date(row.at).toLocaleTimeString()}</small></summary>
        <p>{meanings[row.kind]}</p>
        <p>Attempt {p.attempt}{entry && " · Session " + entry.session + " · Generation " + entry.generation}</p>
        {entry?.output && <p>{entry.output.name} · revision {entry.output.revision} · {entry.output.id}</p>}
        <code>{row.digest}</code>
        {entry && <button className="mw-secondary" onClick={() => focus(p.address)}>Inspect agent</button>}
      </details>;
    })}
    {rows.length === 0 && <p>No events match this filter.</p>}
    {rows.length > limit && <button className="mw-secondary" onClick={() => setLimit(limit + 30)}>Show older events</button>}
  </div>;
}

type Read = (signal: AbortSignal) => Promise<Report>;
type OpenMembers = (signal: AbortSignal) => Promise<MapEvidence>;

function Inputs({ read }: { read: OpenMembers }) {
  const [data, setData] = useState<MapEvidence>();
  const [problem, setProblem] = useState("");
  const [version, setVersion] = useState(0);
  useEffect(() => {
    if (!version) return;
    const controller = new AbortController();
    read(controller.signal).then(result => {
      if (!controller.signal.aborted) setData(result);
    }).catch(e => {
      if (!controller.signal.aborted) setProblem(e instanceof StreamError ? e.code : "offline");
    });
    return () => controller.abort();
  }, [version, read]);
  if (!data) return <>
    {problem && <p role="status">Map evidence unavailable · {problem}</p>}
    <button className="mw-secondary" disabled={!!version && !problem} onClick={() => {
      setProblem(""); setVersion(version + 1);
    }}>{problem ? "Retry map evidence" : version ? "Checking member records…" : "Open map results"}</button>
  </>;
  return <div className="mw-stack">
    <h2>Map results</h2>
    <p>{data.members.length} child outputs verified against the accepted map. These are separate service reads.</p>
    <details>
      <summary>Map revision · {data.source.bytes} bytes</summary>
      <code>{data.source.revision}<br />{data.source.hash}</code>
    </details>
    {data.members.map(m => <details key={m.revision}>
      <summary>{m.key} · {m.bytes} bytes · {m.address}</summary>
      <pre>{m.text}</pre>
      <p>Submitted {m.submitted} · accepted {m.accepted}</p>
      <code>{m.revision}<br />{m.hash}</code>
    </details>)}
  </div>;
}

export function Output({ read, evidence, members }: { read: Read; evidence(): void; members: OpenMembers }) {
  const [value, setValue] = useState<Report>();
  const [failure, setFailure] = useState("");
  const [version, setVersion] = useState(0);
  useEffect(() => {
    const active = new AbortController();
    setFailure("");
    setValue(undefined);
    read(active.signal).then(data => {
      if (!active.signal.aborted) setValue(data);
    }).catch(e => {
      if (!active.signal.aborted) setFailure(e instanceof StreamError ? e.code : "offline");
    });
    return () => active.abort();
  }, [read, version]);
  return <div className="mw-card" id="report">
    <div className="mw-line"><h2>Worker output</h2>{value && <span className="mw-tag" data-tone="ok">Hash verified</span>}</div>
    <p>Read stage · out · attempt 1 · revision 1</p>
    {value ? <>
      <pre>{value.text}</pre>
      <p>The scripted worker returned the text above. Any path in the text belongs to the worker sandbox.</p>
      <dl className="mw-facts mw-wide">
        <div><dt>Size</dt><dd>{value.bytes} bytes</dd></div>
        <div><dt>Revision</dt><dd><code>{value.revision}</code></dd></div>
        <div><dt>SHA-256</dt><dd><code>{value.hash.slice(7)}</code></dd></div>
        <div><dt>Run positions</dt><dd>Submitted {value.submitted} · accepted {value.accepted}</dd></div>
      </dl>
      <Inputs read={members} />
      <button className="mw-link" onClick={evidence}>See run evidence <Mark name="arrow" /></button>
    </> : <p role="status">{failure ? "Output unavailable · " + failure : "Reading the output and checking the bytes…"}</p>}
    {failure && <button className="mw-secondary" onClick={() => setVersion(version + 1)}>Retry read</button>}
  </div>;
}
