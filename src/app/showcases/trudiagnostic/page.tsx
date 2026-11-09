import { readFile } from "node:fs/promises";
import path from "node:path";
import { MissionTimeline, type TimelineEntry } from "@belllabs/mission-control-react";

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
    <div className="actions"><a href={assetRoot+"/report.md"}>Read the report ↗</a><a href="#timeline">Explore the run ↓</a></div>
    <section><h2>Mission brief</h2><p>Distinguish measured DNA methylation from inferred biomarkers. Explain the clocks, identify the company leadership, and check its account of the twin study against the published abstract. Cite each finding.</p>
    <dl className="facts"><div><dt>Workflow</dt><dd>Goal Loop · Deep Agents</dd></div><div><dt>Evidence capture</dt><dd>Firecrawl · five source snapshots</dd></div>
    <div><dt>Researcher</dt><dd>GPT-6.1 Terra</dd></div><div><dt>Verifier</dt><dd>GPT-6 Luna</dd></div>
    <div><dt>Agent capability</dt><dd>Submit text outputs</dd></div><div><dt>Run outcome</dt><dd>{capture.reviewStatus === "open" ? "Awaiting owner review" : capture.outcome}</dd></div></dl></section>
    <section><h2>Examples from the source panels</h2>
    <p>TruDiagnostic lists albumin, HbA1c and ribitol among the clinical, protein and metabolic markers associated with OMICmAge. Its TruHealth immune panel lists CRP and white blood cell count. These are examples of markers represented in the reports. The underlying blood assay measures DNA methylation.</p>
    <a href={sources.get("S1")?.url}>TruAge panel ↗</a> · <a href={sources.get("S2")?.url}>TruHealth panel ↗</a></section>
    <section><h2>Findings and sources</h2>
    <ol className="claims">{capture.assertions.map((item,index) => <li key={index}>{item.claim}
      <div>{item.source_ids.map(id => <a key={id} href={sources.get(id)?.url}>{id} ↗ </a>)}</div></li>)}</ol>
    <a href={assetRoot+"/assertions.json"} download>Download assertions</a></section>
    <section id="timeline"><h2>Recorded timeline</h2><p>Selected events from {capture.receiptCount} recorded mission and provider events.</p>
    <MissionTimeline events={capture.events}/></section>
    <section><h2>Capture provenance</h2><code>{capture.runId}</code><p>The researcher worked from frozen source excerpts. The capture includes the source URLs and SHA-256 hashes.</p>
    <a href={assetRoot+"/capture.json"} download>Download capture</a></section></main></>;
}
