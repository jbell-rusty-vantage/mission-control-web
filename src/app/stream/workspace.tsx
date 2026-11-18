"use client";

import { useEffect, useRef, useState } from "react";
import type { CaptureSummary, WorkspaceCapture } from "../../lib/workspace-capture";

export type OperatorRun = { application: string; run: string; token: string };

function readError(status: number): string {
  if (status === 401) return "Your operator session has expired or was declined.";
  if (status === 403) return "This operator session lacks permission for this workspace read.";
  if (status === 404) return "The selected run or capture is unavailable to this session.";
  if (status === 501) return "This deployment has no workspace capture reader.";
  return "Mission Control could not return the workspace capture.";
}

export function Workspace({ session }: { session: OperatorRun }) {
  const [summaries, setSummaries] = useState<CaptureSummary[]>([]);
  const [selected, setSelected] = useState("");
  const [capture, setCapture] = useState<WorkspaceCapture | null>(null);
  const [status, setStatus] = useState("");
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), []);

  async function load(point?: string) {
    pending.current?.abort();
    const controller = new AbortController();
    pending.current = controller;
    setCapture(null);
    setSelected(point ?? "");
    setStatus("Reading workspace…");
    if (!point) setSummaries([]);

    const read = async (pointId?: string) => {
      const query = new URLSearchParams({ application: session.application, run: session.run });
      if (pointId) query.set("point", pointId);
      const response = await fetch("/api/workspace?" + query.toString(), {
        headers: { Authorization: "Bearer " + session.token }, cache: "no-store", signal: controller.signal,
      });
      if (!response.ok) throw new Error(readError(response.status));
      return response.json();
    };
    try {
      let pointId = point;
      if (!pointId) {
        const { closures }: { closures: CaptureSummary[] } = await read();
        if (controller.signal.aborted) return;
        setSummaries(closures);
        pointId = closures.at(-1)?.point_id;
        if (!pointId) {
          setStatus("This run has no recorded workspace captures.");
          return;
        }
        setSelected(pointId);
      }
      const result: WorkspaceCapture = await read(pointId);
      if (controller.signal.aborted) return;
      setCapture(result);
      setStatus("");
    } catch (error) {
      if (!controller.signal.aborted) setStatus(error instanceof Error ? error.message : "Workspace unavailable.");
    }
  }

  const summary = summaries.find(item => item.point_id === selected);
  return <section className="mc-workspace"><h2>Workspace captures</h2>
    <p>Inspect the files recorded when an attempt settled, failed or was cancelled. Each capture identifies the backend and point in time.</p>
    <button type="button" onClick={() => void load()}>Read workspace captures</button>
    {status && <p role="status">{status}</p>}
    {summaries.length > 0 && <label>Attempt capture
      <select value={selected} onChange={e => void load(e.target.value)}>
        {[...summaries].reverse().map(item => <option key={item.point_id} value={item.point_id}>
          {item.unit_key} · generation {item.execution_generation} · {item.recorded_at}
        </option>)}
      </select></label>}
    {summary && <p>{summary.backend} · {summary.boundary} · {summary.file_count} captured files · {summary.complete ? "Complete under capture policy" : "Capture limits applied"}</p>}
    {capture && <>
      {capture.roots.length > 0 && <p>Recorded roots · {capture.roots.join(", ")}</p>}
      {capture.limits.applied.length > 0 && <p>{capture.limits.applied.join(", ")} · {capture.limits.omitted_files} files omitted</p>}
      {capture.files.length ? <ul>{capture.files.map(file => <li key={file.path}>
        <strong>{file.path}</strong><br/>{file.size_bytes.toLocaleString("en-US")} bytes · {file.body_state}<br/>
        <code>{file.digest}</code>
      </li>)}</ul> : <p>This capture has no listed files.</p>}
    </>}
  </section>;
}
