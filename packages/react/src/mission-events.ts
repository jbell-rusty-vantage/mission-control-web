export type TimelineEntry = { id: string; at: string; kind: string; role?: string | null };

const eventLabels: Record<string, string> = {
  "workflow_run.admitted": "Mission admitted",
  "workflow_run.start": "Workflow started",
  model_request: "Model requested",
  tool_call_started: "Tool started",
  tool_call_completed: "Tool finished",
  tool_call_failed: "Tool failed",
  run_result: "Agent returned a result",
  "output.fulfilled": "Output promise fulfilled",
  "human_task.created": "Review requested",
  "human_task.opened": "Review opened",
  "human_task.resolved": "Review recorded",
  "workflow_run.terminalize": "Workflow ended",
};

export function eventLabel(kind: string): string {
  return Object.hasOwn(eventLabels, kind) ? eventLabels[kind] : kind;
}

export function eventTime(value: string, withDate = false): string {
  const time = new Date(value);
  if (Number.isNaN(time.valueOf())) return value;
  const iso = time.toISOString();
  return (withDate ? iso.slice(0, 10) + " " : "") + iso.slice(11, 19) + " UTC";
}
