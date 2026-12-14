import "server-only";
import { readFile } from "node:fs/promises";
import { isAbsolute } from "node:path";
import { StreamError } from "@belllabs/mission-control-transport";
import { dispatch, service } from "../../../../lib/fixture-host";

function reply(data: unknown, status = 200) {
  return Response.json(data, {
    status, headers: { "Cache-Control": "private, no-store", Vary: "Origin", "X-Content-Type-Options": "nosniff" },
  });
}

export async function POST(request: Request) {
  const path = process.env.MC_LAB_WORKSPACE_PROFILE;
  const origin = process.env.MC_LAB_WORKSPACE_ORIGIN;
  if (!path || !isAbsolute(path) || !origin || !/^http:\/\/127\.0\.0\.1:\d{4,5}$/.test(origin))
    return reply({ problem: "unavailable" }, 404);
  if (request.headers.get("host") !== new URL(origin).host || request.headers.get("origin") !== origin ||
      request.headers.get("sec-fetch-site") !== "same-origin" ||
      request.headers.get("content-type") !== "application/json" || request.headers.has("authorization"))
    return reply({ problem: "scope" }, 403);
  const length = Number(request.headers.get("content-length"));
  if (!Number.isInteger(length) || length < 2 || length > 12_288) return reply({ problem: "schema" }, 400);

  let body: unknown;
  try { body = await request.json(); } catch { return reply({ problem: "schema" }, 400); }
  const signal = AbortSignal.any([request.signal, AbortSignal.timeout(8000)]);
  let profile: unknown;
  try {
    profile = JSON.parse(await readFile(path, { encoding: "utf-8", signal }));
  } catch (error) {
    // The disposable owner removes the profile at shutdown. There is no
    // attachment to retry. Other read failures can still be transient.
    if (error instanceof Error && "code" in error && error.code === "ENOENT")
      return reply({ problem: "unavailable" }, 404);
    return reply({ problem: "offline" }, 503);
  }
  try {
    const { items, read } = service(profile, signal);
    return reply(await dispatch(body, items, read));
  } catch (error) {
    if (!(error instanceof StreamError)) return reply({ problem: "offline" }, 503);
    return reply({ problem: error.code }, error.code === "scope" || error.code === "unavailable" ? 403 : 409);
  }
}
