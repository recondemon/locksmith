"""Request one approved check through the local Locksmith CLI."""

import json
import os
from pathlib import Path
import re
import shutil
import subprocess


class StatusUnavailable(Exception):
    """The check did not return a confirmed result."""


_CLIENT = Path(__file__).resolve().parents[1] / "agent" / "client.mjs"
_SOCKET = re.compile(r"/tmp/locksmith-[A-Za-z0-9]{6}/status\.sock")
_STATES = {
    "github-ci": (
        "queued", "in_progress", "requested", "waiting", "pending", "success", "failure",
        "cancelled", "skipped", "timed_out", "action_required", "stale", "neutral",
        "startup_failure", "empty",
    ),
    "vercel-deployment": (
        "QUEUED", "INITIALIZING", "BUILDING", "READY", "ERROR", "CANCELED", "BLOCKED", "empty",
    ),
}


def _valid(result):
    if not isinstance(result, dict):
        return False
    operation = result.get("operation")
    if operation == "sentry-issues":
        return (
            set(result) == {"operation", "count", "more"}
            and type(result["count"]) is int and 0 <= result["count"] <= 100
            and type(result["more"]) is bool
        )
    return (
        set(result) == {"operation", "state"}
        and isinstance(operation, str)
        and result["state"] in _STATES.get(operation, ())
    )


def check(path: str) -> dict:
    """Return a status dictionary or raise StatusUnavailable. Never retry."""
    node = shutil.which("node")
    if (os.name == "posix" and isinstance(path, str) and _SOCKET.fullmatch(path)
            and node and os.path.isabs(node)):
        try:
            reply = subprocess.run(
                [node, str(_CLIENT), "check", path],
                stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
                env={}, timeout=15, check=True, shell=False,
            )
            if len(reply.stdout) <= 256:
                result = json.loads(reply.stdout)
                if _valid(result):
                    return result
        except (OSError, ValueError, subprocess.SubprocessError):
            pass
    raise StatusUnavailable("Status unavailable")
