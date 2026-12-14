"use client";

import { useId, type ReactNode } from "react";

const paths = {
  grid: "M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z",
  pulse: "M2 12h5l3-8 4 16 3-8h5",
  chat: "M4 4h16v13H9l-5 4z M8 9h8M8 12h5",
  box: "M3 7l9-5 9 5v10l-9 5-9-5z M3 7l9 5 9-5 M12 12v10",
  lanes: "M4 5h5v5H4z M15 14h5v5h-5z M6 10v4a3 3 0 0 0 3 3h6 M9 7h8",
  sliders: "M4 6h5m4 0h7M4 12h11m4 0h1M4 18h2m4 0h10 M9 4h4v4H9z M15 10h4v4h-4z M6 16h4v4H6z",
  search: "M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0 M15 15l6 6",
  arrow: "M5 12h14m-6-6 6 6-6 6",
  add: "M12 5v14M5 12h14",
  expand: "M4 10V4h6m4 0h6v6m0 4v6h-6M4 14v6h6",
  done: "M4 12l5 5L20 6",
  file: "M5 3h10l4 4v14H5z M14 3v6h5 M9 13h6M9 17h4",
  close: "M6 6l12 12 M18 6 6 18",
  lock: "M5 10h14v11H5z M8 10V7a4 4 0 1 1 8 0v3 M12 14v3",
};

export function Mark({ name }: { name: keyof typeof paths }) {
  return <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={paths[name]} />
  </svg>;
}

export type Choice = { id: string; label: string; detail?: string };
export function ProjectRail({ projects, current, onChoose, children, filter, onSearch }: {
  projects: Choice[]; current?: string; onChoose(id: string): void; children?: ReactNode;
  filter: string; onSearch(s: string): void;
}) {
  return <aside className="mw-rail">
    <div className="mw-brand"><span><Mark name="lanes" /></span> Mission Control</div>
    <label className="mw-search"><Mark name="search" />
      <input type="search" placeholder="Search workspace" aria-label="Search workspace" value={filter}
        onChange={e => onSearch(e.target.value)} />
    </label>
    <nav aria-label="Projects">
      <div className="mw-caption">Projects <span>{projects.length}</span></div>
      {projects.map(p => <button className="mw-select" key={p.id} aria-current={p.id === current}
        onClick={() => onChoose(p.id)}>
        <Mark name="box" /><span>{p.label}{p.detail && <small>{p.detail}</small>}</span>
      </button>)}
      {projects.length === 0 && <small>No matching projects</small>}
    </nav>
    {children}
    <div className="mw-foot"><Mark name="lock" /> Local fixture · Read only</div>
  </aside>;
}

export function ThreadList({ threads, current, onChoose, onCreate, canCreate }: {
  threads: Choice[]; current: string; onChoose(id: string): void; onCreate(): void; canCreate: boolean;
}) {
  return <nav aria-label="Local threads">
    <div className="mw-caption">Threads
      <button aria-label="New thread" title="New thread" disabled={!canCreate} onClick={onCreate}>
        <Mark name="add" /></button>
    </div>
    {threads.map(t => <button className="mw-select" key={t.id} aria-current={t.id === current}
      onClick={() => onChoose(t.id)}><Mark name="chat" /><span>{t.label}</span></button>)}
    {threads.length === 0 && <small>No matching threads</small>}
  </nav>;
}

export function AgentInspector({ label, detail, rows, children, expanded, toggle }: {
  label: string; detail: string; rows: [string, string][]; children?: ReactNode;
  expanded: boolean; toggle(): void;
}) {
  const id = useId();
  return <div className="mw-agent">
    <button className="mw-agent-toggle" aria-expanded={expanded} aria-controls={id} onClick={toggle}>
      <span className="mw-avatar"><Mark name="sliders" /></span>
      <span><small>Agent inspector</small><strong>{label}</strong></span>
      <span aria-hidden="true">{expanded ? "−" : "+"}</span>
    </button>
    <div id={id} hidden={!expanded}>
      <p>{detail}</p>
      <dl className="mw-facts">
        {rows.map(([k,v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}
      </dl>
      {children}
    </div>
  </div>;
}

export function SessionComposer({ target, message, setMessage, storage, onCompose }: {
  target: string; message: string; setMessage(value: string): void; storage: string; onCompose(): void;
}) {
  return <div className="mw-compose">
    <div className="mw-line"><label htmlFor="mw-message">Draft for {target}</label><small>{storage}</small></div>
    <textarea id="mw-message" aria-label="Unsent message" value={message} maxLength={2000}
      onChange={e => setMessage(e.target.value)} placeholder="Write a note for the next session…" />
    <div className="mw-line">
      <button className="mw-secondary" onClick={onCompose}><Mark name="lanes" /> Compose</button>
      <span className="mw-group"><small>Sending unavailable</small><button disabled>Send <Mark name="arrow" /></button></span>
    </div>
  </div>;
}

export function WorkflowSteps({ steps, current, select }: {
  steps: (Choice & { tone: string; count: string })[]; current: string; select(id: string): void;
}) {
  return <div className="mw-steps" aria-label="Sealed workflow stages">
    {steps.map((step,i) => <div key={step.id} className="mw-step">
      <button onClick={() => select(step.id)} aria-pressed={step.id === current}>
        <span className="mw-line"><span className="mw-number">{String(i + 1).padStart(2, "0")}</span>
          <small data-tone={step.tone}>{step.count}</small></span>
        <strong>{step.label}</strong>
        <small>{step.detail}</small>
      </button>
      {i < steps.length - 1 && <Mark name="arrow" />}
    </div>)}
  </div>;
}
