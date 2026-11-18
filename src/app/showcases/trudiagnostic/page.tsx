import { readFile } from "node:fs/promises";
import path from "node:path";
import config from "../../../../public/research/trudiagnostic/run-configuration.json";
import { MissionMap, MissionTimeline, type TimelineEntry } from "@belllabs/mission-control-react";

type Source = { id: string; url: string; sha256: string };
type Capture = {
  runId: string; outcome: string; reviewStatus: string; report: string; assertions: { claim: string; source_ids: string[] }[];
  sources: Source[]; events: TimelineEntry[]; receiptCount: number; models: Record<string, number>;
};
const assetRoot = "/research/trudiagnostic";
export const dynamic = "force-dynamic";

export default async function Showcase() {
  const file = path.join(process.cwd(), "public", assetRoot.slice(1), "capture.json");
  const capture: Capture = JSON.parse(await readFile(file, "utf8"));
  const sources = new Map(capture.sources.map(s => [s.id,s]));
  return <><header><a href="/">Mission Control</a><a href="/stream">Live observation ↗</a></header>
    <main className="research"><div className="eyebrow">Research mission</div><h1>What does TruDiagnostic measure?</h1>
    <p className="lede">From a finger-stick blood sample to a biological age estimate. Trace a Deep Agents research mission through the evidence behind TruDiagnostic’s tests.</p>
    <div className="actions"><a href={assetRoot+"/report.md"}>Read the report ↗</a><a href="#mission-map">Replay the mission ↓</a></div>
    <section><h2>Mission brief</h2><p>Distinguish measured DNA methylation from inferred biomarkers. Explain the clocks, identify the company leadership, and check its account of the twin study against the published abstract. Cite each finding.</p>
    <dl className="facts"><div><dt>Workflow</dt><dd>Goal Loop · Deep Agents</dd></div><div><dt>Evidence capture</dt><dd>Firecrawl · five source snapshots</dd></div>
    <div><dt>Researcher</dt><dd>GPT-6.1 Terra</dd></div><div><dt>Verifier</dt><dd>GPT-6 Luna</dd></div>
    <div><dt>Agent capability</dt><dd>Submit text outputs</dd></div><div><dt>Run outcome</dt><dd>{capture.reviewStatus === "open" ? "Awaiting owner review" : capture.outcome}</dd></div></dl></section>
    <section id="harness"><div className="eyebrow">Inside the harness · revision {config.revision_no}</div><h2>One goal, two agents, one owner decision</h2>
    <p>Mission Control admitted a <strong>{config.family}</strong> workflow. Deep Agents ran its <code>{config.program.behavior}</code> with one root action. The researcher could correct returned work; an independent verifier checked the result before the owner decided whether to accept it.</p>
    <ol className="claims">
      <li><strong>Prepare the evidence.</strong> Firecrawl captured five sources before launch. Both roles worked from the same frozen packet.</li>
      <li><strong>Produce two deliverables.</strong> Terra ({config.environment.model.profile}) had one explicitly pinned mission tool: <code>submit_output</code>. The contract required a report and a JSON array linking each claim to its sources.</li>
      <li><strong>Check, then accept.</strong> Luna ({config.program.verifier.environment.model.profile}) ran independently. Both output promises were fulfilled, the owner approved the work, and inspection recorded <code>{config.observed.execution_outcome}</code>.</li>
    </ol>
    <details><summary>Instructions given to the researcher</summary><blockquote>{config.guidance}</blockquote><p>The manifest pins the output tool. It names no agent skill package.</p></details>
    <details><summary>Configuration and observed use</summary>
    <dl className="facts"><div><dt>Sandbox / effects</dt><dd>{config.environment.sandbox.profile} · {config.environment.side_effects.join(", ")}</dd></div>
    <div><dt>Loop limits</dt><dd>Depth {config.environment.governors.depth}, fan-out {config.environment.governors.fan_out}, {config.environment.governors.iterations} iterations, patience {config.environment.governors.patience}</dd></div>
    <div><dt>Configured budget</dt><dd>${config.environment.budget.usd} · {config.environment.budget.wall_clock} · {config.environment.budget.tokens.toLocaleString("en-US")} tokens · {config.environment.budget.tool_calls} tool calls</dd></div>
    <div><dt>Recorded use</dt><dd>{config.observed.consumption["tokens.total"].toLocaleString("en-US")} tokens · {config.observed.consumption["tool.calls.total"]} tool calls · {config.observed.consumption["subagent.spawns"]} subagent spawns</dd></div>
    <div><dt>Model requests</dt><dd>{Object.entries(config.observed.model_requests).map(([m,n]) => <div key={m}>{m}: {n}</div>)}</dd></div></dl>
    <p>Admitted configuration digest: <code>{config.effective_configuration_digest}</code></p></details>
    <details><summary>Inspect this workflow with Mission Control</summary><p>Operator skill: <code>mission-control-observe</code>. {config.operator_guidance.text}</p>
    <p>Use an authenticated Mission Control CLI for the original <code>ai-engineer</code> application. These commands read the recorded run; they do not start another one.</p>
    {config.inspection_commands.map(x => <p key={x.command}><strong>{x.question}</strong><br/><code>{x.command}</code></p>)}</details>
    <a href={assetRoot+"/run-configuration.json"} download>Download the recorded configuration summary ↓</a></section>
    <section><h2>Examples from the source panels</h2>
    <p>TruDiagnostic lists albumin, HbA1c and ribitol among the clinical, protein and metabolic markers associated with OMICmAge. Its TruHealth immune panel lists CRP and white blood cell count. These are examples of markers represented in the reports. The underlying blood assay measures DNA methylation.</p>
    <a href={sources.get("S1")?.url}>TruAge panel ↗</a> · <a href={sources.get("S2")?.url}>TruHealth panel ↗</a></section>
    <section><h2>Findings and sources</h2>
    <ol className="claims">{capture.assertions.map((item,index) => <li key={index}>{item.claim}
      <div>{item.source_ids.map(id => <a key={id} href={sources.get(id)?.url}>{id} ↗ </a>)}</div></li>)}</ol>
    <a href={assetRoot+"/assertions.json"} download>Download assertions</a></section>
    <section id="mission-map"><h2>Replay the mission</h2>
    <p>Step through {capture.events.length} selected events from the research run. Each room highlights the activity its event records. The replay advances one event every 1.5 seconds.</p>
    <MissionMap mode="recorded" events={capture.events} /></section>
    <section id="timeline"><h2>Recorded timeline</h2><p>Selected events from {capture.receiptCount} recorded mission and provider events.</p>
    <MissionTimeline events={capture.events}/></section>
    <section><h2>Capture provenance</h2><code>{capture.runId}</code><p>The researcher worked from frozen source excerpts. The capture includes the source URLs and SHA-256 hashes.</p>
    <a href={assetRoot+"/capture.json"} download>Download capture</a></section></main></>;
}
