import StreamMonitor from "./monitor";
import LegacyMonitor from "./legacy-monitor";
import { missionOrigin } from "../../lib/mission-origin";

export const dynamic = "force-dynamic";
export default function Stream() {
  return <><header><a href="/">Mission Control</a><a href="/showcases/trudiagnostic#mission-map">Recorded mission ↗</a></header>
    <main><h1>Mission observation</h1>
      <a href="/workspace">Open the workflow workspace</a>
      <StreamMonitor endpoint={missionOrigin()} />
      <details id="legacy"><summary>Legacy monitor · /missions</summary>
        <p>Requires the earlier missions backend. Its cursors and operator sessions are separate.</p>
        <LegacyMonitor endpoint={missionOrigin()} />
      </details>
      <section id="local-browser"><h2>Watch a local research browser</h2>
        <p>From a PowerShell in the BellLabs workspace, run this command to see the browser that reads MDN’s WebXR documentation. The tool opens a window on this computer for 20 seconds and closes it after the read.</p>
        <code className="operator-command">{String.raw`.\platform\agentic-mission-control\.venv\Scripts\python.exe .\platform\mission-control-web\scripts\watch-research-page.py`}</code>
        <p>This demonstration runs one tool call. Add <code>--capture</code> to keep an image of the tab.</p>
      </section></main></>;
}
