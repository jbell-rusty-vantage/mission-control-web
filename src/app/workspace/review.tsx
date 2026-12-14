"use client";

import { useState, type ComponentProps } from "react";
import {
  AgentInspector, Mark, ProjectRail, SessionComposer, ThreadList, WorkflowSteps,
} from "@belllabs/mission-control-react";
import {
  blankDesk, draftKey, editDesk, restoreDesk, type Desk, type Edit, type Overview,
  type Projection, type Report, type MapEvidence,
} from "@belllabs/mission-control-transport";
import { Evidence, History, Output } from "./evidence";

type Placement = "inline" | "panel" | "full";
type Tab = "Chat" | "Timeline" | "Report" | "Evidence";
type Props = {
  plan: Overview; state: Projection; time: string; rail: ComponentProps<typeof ProjectRail>;
  report(signal: AbortSignal): Promise<Report>; members(signal: AbortSignal): Promise<MapEvidence>;
  disconnect(): void;
};

function initial(key: string) {
  try {
    const raw = sessionStorage.getItem(key);
    return { draft: raw ? restoreDesk(JSON.parse(raw)) : blankDesk(), storage: "This tab only" };
  } catch {
    return { draft: blankDesk(), storage: "Local draft unavailable" };
  }
}
function title(address: string) {
  return address === "chat" ? "Project chat" : address === "fan" ? "Map inputs" :
    address === "fan/work" ? "Process items" : address === "read" ? "Read results" :
      address.match(/item:([^/]+)/)?.[1] ? "Item " + address.split("item:")[1].split("/")[0] : address;
}
function unit(address: string) {
  return address.replace(/\/item:[^/]+/g, "").split("/attempt:")[0];
}

function Editor({ desk, plan, placement, place, apply, close }: {
  desk: Desk; plan: Overview; placement: Placement; place(value: Placement): void;
  apply(e: Edit): void; close(): void;
}) {
  const agents = plan.seal.stages.filter(s => s.kind === "agent");
  const stage = agents.find(s => s.address === unit(desk.stage)) ?? agents[0];
  if (!stage) return <p>No agent is available to edit.</p>;
  const note = desk.notes[stage.address] ?? { instruction: "", requestedModel: "" };
  const update = (patch: Partial<typeof note>) => apply({ kind: "propose", base: desk.revision,
    stage: stage.address, note: { ...note, ...patch } });
  const changed = Object.keys(desk.notes).length > 0;
  return <div className="mw-card mw-editor">
    <div className="mw-line"><h2>Compose</h2><button aria-label="Close compose" onClick={close}><Mark name="close" /></button></div>
    <div className="mw-pills" aria-label="Compose layout">
      {(["inline", "panel", "full"] as const).map(v => <button key={v} aria-pressed={v === placement}
        onClick={() => place(v)}>{v === "inline" ? "In chat" : v === "panel" ? "Side panel" : "Full screen"}</button>)}
    </div>
    <small>Local proposal · revision {desk.revision}</small>
    <label>Stage
      <select value={stage.address} onChange={e => apply({ kind: "focus", stage: e.target.value })}>
        {agents.map(s => <option key={s.address} value={s.address}>{title(s.address)}</option>)}
      </select>
    </label>
    <label>Requested model<input value={note.requestedModel} maxLength={100} placeholder={stage.model ?? "Unspecified"}
      onChange={e => update({ requestedModel: e.target.value })} /></label>
    <label>Proposed instruction<textarea rows={4} value={note.instruction} maxLength={2000}
      onChange={e => update({ instruction: e.target.value })} placeholder="Describe the change for a new run" /></label>
    {changed && <div className="mw-warning">Approval is stale for this proposal. The host cannot validate a replacement model or submit a changed plan.</div>}
    <div className="mw-line">
      <button className="mw-secondary" disabled={!desk.notes[stage.address]} onClick={() =>
        apply({ kind: "discard", base: desk.revision, stage: stage.address })}>Reset stage</button>
      <button disabled>Launch</button>
    </div>
    <p>The sealed run stays unchanged. Launch requires a checked workflow and a new person decision.</p>
  </div>;
}

export function Review({ plan, state, time, rail, report, members, disconnect }: Props) {
  const key = draftKey(plan);
  const [{ draft: desk, storage }, setSession] = useState(() => initial(key));
  const [rename, setRename] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("Chat");
  const [expanded, expand] = useState(true);
  const [editor, setEditor] = useState<Placement | null>(null);
  const { seal } = plan;
  const thread = desk.threads.find(t => t.id === desk.selected)!;
  const chat = desk.stage === "chat";
  const stage = seal.stages.find(s => s.address === unit(desk.stage));
  const matches = (s: string) => s.toLowerCase().includes(rail.filter.toLowerCase().trim());
  function apply(event: Edit) {
    const draft = editDesk(desk, event);
    try {
      sessionStorage.setItem(key, JSON.stringify(draft));
      setSession({ draft, storage: "Saved in this tab" });
    } catch {
      setSession({ draft, storage: "Unsaved · storage unavailable" });
    }
  }
  function open(t: Tab) {
    setTab(t);
    setEditor(null);
  }
  function choose(address: string) {
    apply({ kind: "focus", stage: address });
    expand(true);
    open("Chat");
  }
  function chooseThread(id?: string) {
    apply(id ? { kind: "thread", id } : { kind: "new", id: crypto.randomUUID() });
    setRename(null);
    open("Chat");
    rail.onSearch("");
  }

  const progress = new Map<string,string>();
  const agents = new Set<string>();
  for (const row of state.rows) {
    const address = row.payload.address;
    if (row.kind.startsWith("stage.")) progress.set(address, row.kind.slice(6));
    if ("entry" in row.payload && address.includes("item:")) agents.add(address);
  }
  const steps = seal.stages.map(s => {
    const children = [...progress].filter(([addr]) => unit(addr) === s.address);
    const accepted = children.filter(([,status]) => status === "accepted").length;
    const declined = children.some(([,v]) => ["rejected", "failed", "cancelled"].includes(v));
    const complete = accepted === children.length && accepted > 0;
    const label = children.length > 1 ? accepted + "/" + children.length :
      children[0]?.[1] ?? "Unavailable";
    return {
      id: s.address, label: title(s.address), detail: s.kind + " · " + s.address,
      tone: declined ? "warn" : complete ? "ok" : "", count: label,
    };
  });
  const last = state.rows.findLast(row => row.kind === "entry.closed" && row.payload.address === desk.stage);
  const session = last && "entry" in last.payload ? last.payload : undefined;
  const target = title(desk.stage);
  const fields: [string,string][] = [
    ["Model", stage?.model ?? "Unavailable"],
    ["Provider", stage?.provider ?? "Unavailable"],
    ["MCP servers", "Unavailable"], ["Skills", "Unavailable"], ["Plugins", "Unavailable"],
    ["Access", "Read only"],
  ];
  if (session) fields.push(["Attempt", String(session.attempt)], ["Session", String(session.session)],
    ["Generation", String(session.generation)]);
  const reportReady = plan.accepted && plan.status === "ended";
  const result = plan.status === "ended" ? (plan.accepted ? "Accepted" : "Not accepted") : plan.status;
  const compose = editor && <Editor desk={desk} plan={plan} placement={editor}
    apply={apply} place={setEditor} close={() => setEditor(null)} />;
  return <>
    <ProjectRail {...rail}>
      <ThreadList current={thread.id} threads={desk.threads.filter(t => matches(t.title)).map(t => ({ id: t.id, label: t.title }))}
        onChoose={chooseThread} onCreate={() => chooseThread()} canCreate={desk.threads.length < 24} />
      <nav aria-label="Workflow search results">
        <div className="mw-caption">Workflow</div>
        {matches(plan.workflow + " " + plan.run) && <button className="mw-select" onClick={() => choose("chat")}>
          <Mark name="lanes" />{plan.workflow}</button>}
        {steps.filter(s => matches(s.label + " " + s.id)).map(s =>
          <button className="mw-select" key={s.id} onClick={() => choose(s.id)} aria-current={s.id === desk.stage}>
            <Mark name={s.tone === "ok" ? "done" : "pulse"} />{s.label}
          </button>)}
      </nav>
      <a className="mw-link" href="/stream">Run monitor <Mark name="arrow" /></a>
    </ProjectRail>
    <div className="mw-content">
      <div className="mw-toolbar">
        <div className="mw-group"><a href="/">Home</a><span>/</span><strong>{plan.title}</strong><span>/</span>
          <button onClick={() => choose("chat")}>{thread.title}</button></div>
        <div className="mw-group"><small data-tone="ok"><span className="mw-dot" />Polling · {time}</small>
          <button className="mw-secondary" onClick={disconnect}>Disconnect</button></div>
      </div>
      <main className="mw-body">
        <div className="mw-line mw-heading">
          <div>
            <div className="mw-kicker">Installed run · scripted map</div>
            <h1>{plan.workflow}</h1>
            <div className="mw-group">
              <span data-tone={reportReady ? "ok" : "warn"} className="mw-tag">{result}</span>
              <small>Run {plan.run.slice(0,8)} · {state.to} events</small>
            </div>
          </div>
          <button className="mw-primary" aria-pressed={!!editor} onClick={() => {
            setTab("Chat"); setEditor(editor ? null : "panel");
          }}><Mark name="lanes" />{editor ? "Back to chat" : "Compose"}</button>
        </div>
        {editor === "full" ? compose : <div className="mw-split">
          <div className="mw-stack">
            <div className="mw-card mw-plan">
              <div className="mw-line"><h2><Mark name="lanes" /> Workflow</h2>
                <span className="mw-group"><Mark name="lock" /><small>Sealed plan</small></span>
              </div>
              <WorkflowSteps steps={steps} current={desk.stage} select={choose} />
              <div className="mw-line">
                <small>Validation {seal.validation} · {seal.findings.refusals} refused · {seal.findings.open} open</small>
                <button className="mw-link" onClick={() => open("Evidence")}>View evidence <Mark name="arrow" /></button>
              </div>
              {seal.findings.warnings.map((code,i) => <div className="mw-warning" key={i}>
                {code === "FORECAST_UNAVAILABLE" ? "Cost forecast unavailable" : code}
              </div>)}
            </div>
            <nav className="mw-tabs" aria-label="Run detail">
              {(["Chat", "Timeline", "Report", "Evidence"] as const).map(t =>
                <button key={t} aria-pressed={tab === t} onClick={() => open(t)}>{t}</button>)}
            </nav>
            {tab === "Timeline" && <History state={state} focus={choose} />}
            {tab === "Evidence" && <Evidence state={state} plan={plan} />}
            {tab === "Report" && (reportReady ? <Output read={report} members={members} evidence={() => open("Evidence")} /> :
              <div className="mw-card">No accepted report is available for this run.</div>)}
            {tab === "Chat" && <>
              <div className="mw-line">
                {rename === null ? <>
                  <h2>{thread.title}</h2>
                  <button className="mw-link" onClick={() => setRename(thread.title)}>Rename</button>
                </> : <>
                  <input aria-label="Thread title" value={rename} maxLength={64} onChange={e => setRename(e.target.value)} />
                  <button disabled={!rename.trim()} onClick={() => {
                    apply({ kind: "rename", title: rename }); setRename(null);
                  }}>Save name</button>
                  <button onClick={() => setRename(null)}>Cancel</button>
                </>}
              </div>
              <div className="mw-entry">
                <span className="mw-avatar"><Mark name={chat ? "pulse" : "box"} /></span>
                <div>
                  <strong>{chat ? "Run update" : target}</strong>
                  <p>{chat ? "The test person " + seal.approval + " this plan. " +
                    (reportReady ? "The worker output is ready to inspect." : "Open the timeline for recorded activity.") :
                    desk.stage + (session ? " · Last closed entry at event " + last!.seq : " · Select a child to inspect its session.")}</p>
                  <div className="mw-group">
                    {reportReady && <button className="mw-link" onClick={() => open("Report")}>
                      <Mark name="file" />Open report</button>}
                    {!chat && <button className="mw-link" onClick={() => choose("chat")}>Return to project chat</button>}
                    {!editor && <button className="mw-link" onClick={() => setEditor("inline")}>Compose here</button>}
                  </div>
                </div>
              </div>
              {editor === "inline" && compose}
              <SessionComposer target={target} storage={storage} message={thread.messages[desk.stage] ?? ""}
                setMessage={text => apply({ kind: "type", text })} onCompose={() => setEditor("panel")} />
            </>}
          </div>
          <aside className="mw-stack" aria-label="Session and plan">
            {editor === "panel" ? compose : <>
              <AgentInspector label={target} expanded={expanded} toggle={() => expand(!expanded)}
                detail={chat ? "Local drafts only. No chat agent is attached." :
                  "Configuration from the sealed plan. Edits require a new session."} rows={fields}>
                {agents.size > 0 && <label>Inspect a child
                  <select value={agents.has(desk.stage) ? desk.stage : ""} onChange={e => choose(e.target.value || "chat")}>
                    <option value="">Project chat</option>
                    {[...agents].sort().map(agent => <option key={agent} value={agent}>{agent}</option>)}
                  </select>
                </label>}
              </AgentInspector>
              <div className="mw-card mw-authority">
                <h2><Mark name="lock" /> Approval</h2>
                <p>Test person · {seal.approval}</p>
                <code>{seal.plan.slice(0, 19)}…</code>
                {Object.keys(desk.notes).length > 0 && <div className="mw-warning">
                  Draft {desk.revision} needs validation and a new decision.</div>}
                <button className="mw-secondary" disabled>Approve and launch</button>
                <small>Only the protected person page can approve a plan. This host cannot launch.</small>
              </div>
            </>}
          </aside>
        </div>}
      </main>
    </div>
  </>;
}
