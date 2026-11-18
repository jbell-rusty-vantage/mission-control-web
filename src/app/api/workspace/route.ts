import { missionOrigin } from "../../../lib/mission-origin";
import type { CaptureSummary, CaptureFile, WorkspaceCapture } from "../../../lib/workspace-capture";

function reply(body: unknown, status = 200) {
  return Response.json(body, { status, headers: { "Cache-Control": "private, no-store", Vary: "Authorization" } });
}

function segment(value: string | null, max: number): value is string {
  return !!value && value.length <= max && value !== "." && value !== ".." && !/[\\/\x00-\x1f\x7f]/.test(value);
}

export async function GET(request: Request) {
  const authorization = request.headers.get("authorization");
  if (!authorization || !/^Bearer \S+$/i.test(authorization)) return reply({ error: "Operator bearer required." }, 401);
  const query = new URL(request.url).searchParams;
  const application = query.get("application");
  const run = query.get("run");
  const point = query.get("point");
  if (!segment(application, 63) || !segment(run, 512) || (point !== null && !/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(point))) {
    return reply({ error: "Invalid application, run or point." }, 400);
  }

  const suffix = point ? "/points/" + point + "/closure" : "/closures";
  const path = "/v1/applications/" + encodeURIComponent(application) + "/runs/" + encodeURIComponent(run) + suffix;
  try {
    const upstream = await fetch(missionOrigin() + path, {
      headers: { Authorization: authorization },
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.any([request.signal, AbortSignal.timeout(10000)]),
    });
    if (!upstream.ok) return reply({ error: "Workspace read was declined or unavailable." }, upstream.status);
    const body = await upstream.json();
    if (body.application_id !== application || body.run_id !== run || (point !== null && body.point_id !== point)) {
      return reply({ error: "Unexpected workspace identity." }, 502);
    }
    if (point === null) {
      const closures = body.closures.map((item: CaptureSummary) => ({
        point_id: item.point_id, unit_key: item.unit_key, execution_generation: item.execution_generation,
        backend: item.backend, boundary: item.boundary, recorded_at: item.recorded_at,
        file_count: item.file_count, complete: item.complete,
      }));
      return reply({ closures });
    }
    const capture: WorkspaceCapture = {
      roots: body.roots,
      limits: { applied: body.limits.applied, omitted_files: body.limits.omitted_files },
      files: body.files.map((file: CaptureFile) => ({
        path: file.path, size_bytes: file.size_bytes, digest: file.digest, body_state: file.body_state,
      })),
    };
    return reply(capture);
  } catch {
    return reply({ error: "The configured Mission Control API could not return a workspace capture." }, 502);
  }
}
