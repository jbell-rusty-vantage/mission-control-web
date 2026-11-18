"""Operator preview of the same local browser used by one real Mission Control tool call."""

import argparse
import asyncio
import json
import os
import shutil
from pathlib import Path
from tempfile import mkdtemp

from pydantic import ValidationError
from mission_control.adapters.capabilities.browser_subprocess import (
    AsyncioBrowserSubprocessRunner,
    BrowserSubprocessError,
    BrowserSubprocessRequest,
    BrowserSubprocessResult,
)

PAGE_HOST = "developer.mozilla.org"
PAGE_URL = "https://developer.mozilla.org/en-US/docs/Web/API/WebXR_Device_API"


class LocalPageView(AsyncioBrowserSubprocessRunner):
    """Opt this operator invocation into the pinned CLI's local window."""

    def __init__(self, seconds: int, capture: bool) -> None:
        self.seconds = seconds
        self.capture = capture
        self.closed = False

    async def run(self, request: BrowserSubprocessRequest) -> BrowserSubprocessResult:
        request.environment["AGENT_BROWSER_HEADED"] = "1"
        result = await super().run(request)
        if request.arguments[-1] == "close":
            self.closed = result.exit_code == 0
        if result.exit_code or request.arguments[-2:] != ("get", "title"):
            return result
        print(
            f"Watching the tool's browser on this computer for {self.seconds} seconds.",
            flush=True,
        )
        if self.capture:
            inside = request.working_directory / "observed-page.png"
            screenshot = BrowserSubprocessRequest(
                executable=request.executable,
                arguments=(*request.arguments[:-2], "screenshot", str(inside)),
                working_directory=request.working_directory,
                environment=request.environment,
                timeout_seconds=request.timeout_seconds,
                max_output_bytes=request.max_output_bytes,
            )
            taken = await super().run(screenshot)
            if taken.exit_code or not inside.is_file():
                raise BrowserSubprocessError("The local page could not be captured.")
            directory = Path(__file__).resolve().parents[1] / ".scratch"
            directory.mkdir(exist_ok=True)
            target = Path(mkdtemp(prefix="observed-page-", dir=directory)) / inside.name
            shutil.copyfile(inside, target)
            print(f"Saved the browser tab to {target}", flush=True)
        await asyncio.sleep(self.seconds)
        return result


async def watch(seconds: int, capture: bool) -> None:
    # The runtime resolves its deployment root at import time.
    os.environ.setdefault(
        "MISSION_CONTROL_HOME",
        str(Path(__file__).resolve().parents[2] / "mission-control"),
    )
    os.environ.setdefault("MISSION_CONTROL_APPLICATION", "ai-engineer")
    from mission_control.adapters.capabilities.capability_pins import CapabilityPins
    from mission_control.adapters.deep_agents.browser_tool import (
        AgentBrowserPageTool,
        granted_network_hosts,
    )
    from mission_control.adapters.deep_agents.materializer import tool_schema_digest
    from mission_control.bootstrap.settings import get_settings

    try:
        settings = get_settings()
    except ValidationError:
        raise SystemExit(
            "Could not load the local Mission Control deployment configuration."
        ) from None
    pin = next(
        (
            item
            for item in CapabilityPins.load(settings.capability_pins_path).tools
            if item.tool_name == "agent_browser_page"
        ),
        None,
    )
    if pin is None:
        raise SystemExit("The local deployment has no pin for agent_browser_page.")
    node = settings.web_research_agent_browser_node or shutil.which("node")
    if not node:
        raise SystemExit("Install Node or configure WEB_RESEARCH_AGENT_BROWSER_NODE.")
    view = LocalPageView(seconds, capture)
    tool = AgentBrowserPageTool(
        node_executable=Path(node), entrypoint=pin.verify_entrypoint(), runner=view
    )
    if tool_schema_digest(tool) != pin.schema_digest:
        raise SystemExit("The installed page tool differs from the reviewed schema.")
    with granted_network_hosts(frozenset({PAGE_HOST})):
        page = json.loads(await tool.ainvoke({"url": PAGE_URL}))
    if not view.closed:
        raise SystemExit("The page tool did not confirm browser cleanup.")
    print(
        f"Tool returned {page['title']} at {page['final_url']}. Browser session closed."
    )


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--seconds",
        type=int,
        default=20,
        help="seconds to keep the page visible (1-60)",
    )
    parser.add_argument(
        "--capture",
        action="store_true",
        help="save an image of the public research page",
    )
    args = parser.parse_args()
    if not 1 <= args.seconds <= 60:
        parser.error("--seconds must be between 1 and 60")
    asyncio.run(watch(args.seconds, args.capture))
