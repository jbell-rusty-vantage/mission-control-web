"use client";

import { useState } from "react";

export type TimelineEntry = { id: string; at: string; kind: string; role?: string | null };

const labels: Record<string, string> = {
  "workflow_run.admitted": "Mission admitted", "workflow_run.start": "Workflow started",
  model_request: "Model requested", tool_call_completed: "Tool finished", run_result: "Agent returned a result",
  "output.fulfilled": "Output verified", "human_task.created": "Review requested",
  "human_task.resolved": "Review recorded", "workflow_run.terminalize": "Workflow ended",
};

export function MissionTimeline({ events }: { events: TimelineEntry[] }) {
  const [filter, setFilter] = useState("all");
  const items = events.filter(e => filter === "all" || e.role === filter);
  return <div className="mission-timeline"><label>Show events <select value={filter} onChange={e => setFilter(e.target.value)}>
    <option value="all">All stages</option><option value="executor">Researcher</option>
    <option value="verifier">Verifier</option></select></label>
    <ol>{items.map(e => <li key={e.id}><time dateTime={e.at}>{e.at.substring(11,19)} UTC</time>
      <span>{labels[e.kind] ?? e.kind}</span><small>{e.role ?? "Mission Control"}</small></li>)}</ol></div>;
}
