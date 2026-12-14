#!/usr/bin/env python3
"""Operational recipe dispatcher (ops-recipes-v1). Forced command of the council-ops account.

Reads one JSON request on stdin and writes one JSON answer on stdout. Runs only the primitives
below, with arguments checked against the allowlists in this file. SSH_ORIGINAL_COMMAND is ignored.
No shell, no caller argv, no caller paths, no raw journal text in any answer.
Spec: .specify/specs/box-execution-gateway/ops-recipes-v1.md
"""
import json
import os
import re
import shutil
import socket
import subprocess
import sys
import time

MAX_REQUEST = 65536
MAX_STEPS = 12
MAX_TIMEOUT = 20
OUTPUT_TIMEOUT = 130
ENV = {"PATH": "/usr/bin:/bin", "LANG": "C"}

READ_UNITS = ("bars-execution-broker.service", "box-agent-dispatch.service",
              "box-calrunian-worker.service", "foundry-worker.service")
CHANGE_UNITS = ("bars-execution-broker.service",)
SHOW = ("LoadState", "ActiveState", "SubState", "Result", "ExecMainStatus", "NRestarts")
# name -> (directory, account that may list it)
DIRS = {"broker-journal": ("/home/bars-exec/gateway/journal", "bars-exec")}
# First match wins. Only the class name leaves the Box.
FAILURE_CLASSES = (
    ("start-limit", re.compile(r"[Ss]tart request repeated too quickly|start-limit")),
    ("journal-unresolved", re.compile(r"unresolved execution|reconciliation required|recovery not acknowledged")),
    ("transport-timeout", re.compile(r"TimeoutError|timed out")),
    ("server-error", re.compile(r"HTTP Error 5\d\d")),
    ("unauthorized", re.compile(r"HTTP Error 40[13]")),
    ("network", re.compile(r"URLError|Name or service not known|Connection refused|Network is unreachable")),
    ("credential", re.compile(r"broker credential required|CREDENTIALS_DIRECTORY")),
)


class Refused(ValueError):
    pass


def run_fixed(argv, timeout):
    """Run one fixed argv. Returns (exit code or None, stdout text capped at 64 KiB)."""
    try:
        r = subprocess.run(argv, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE,
                           stderr=subprocess.DEVNULL, env=ENV, timeout=timeout, check=False)
    except (OSError, subprocess.TimeoutExpired):
        return None, ""
    return r.returncode, r.stdout[:65536].decode("utf-8", errors="replace")


def _only(args, *names):
    if not isinstance(args, dict) or set(args) != set(names):
        raise Refused("arguments must be exactly: " + ", ".join(names))
    return [args[n] for n in names]


def _unit(args, allowed):
    (unit,) = _only(args, "unit")
    if unit not in allowed:
        raise Refused("unit not allowed")
    return unit


def unit_show(args, run, timeout):
    unit = _unit(args, READ_UNITS)
    code, out = run(["/usr/bin/systemctl", "--no-pager", "show",
                     *["--property=" + p for p in SHOW], "--", unit], timeout)
    values = {}
    for line in out.splitlines():
        key, sep, value = line.partition("=")
        if sep and key in SHOW and re.fullmatch(r"[A-Za-z0-9-]{1,40}", value):
            values[key] = value
    return (0 if code == 0 and len(values) == len(SHOW) else 1), {"unit": unit, "properties": values}


def unit_failure_class(args, run, timeout):
    unit = _unit(args, READ_UNITS)
    code, out = run(["/usr/bin/journalctl", "--no-pager", "-o", "cat", "-n", "80", "-u", unit], timeout)
    if code != 0:
        return 1, {"unit": unit, "class": "unreadable"}
    lines = [l for l in out.splitlines() if l.strip()]
    found = next((name for name, pat in FAILURE_CLASSES if any(pat.search(l) for l in lines)), None)
    return 0, {"unit": unit, "class": found or ("no-entries" if not lines else "unclassified"), "linesRead": len(lines)}


def dir_count(args, run, timeout):
    (name,) = _only(args, "dir")
    if name not in DIRS:
        raise Refused("directory not allowed")
    path, account = DIRS[name]
    code, out = run(["/usr/bin/sudo", "-n", "-u", account, "/usr/bin/find", path,
                     "-maxdepth", "1", "-type", "f", "-name", "*.json"], timeout)
    if code != 0:
        return 1, {"dir": name, "count": None}
    return 0, {"dir": name, "count": len([l for l in out.splitlines() if l])}


def host_resources(args, run, timeout):
    _only(args)
    data = {"host": socket.gethostname(), "cpuCount": os.cpu_count(), "disk": {}, "memoryKiB": {}}
    try:
        d = shutil.disk_usage("/")
        data["disk"] = {"total": d.total, "used": d.used, "free": d.free}
        with open("/proc/meminfo", "r", encoding="ascii") as src:
            for line in src.read(16384).splitlines():
                m = re.fullmatch(r"(MemTotal|MemAvailable):\s+(\d+) kB", line)
                if m:
                    data["memoryKiB"][m[1]] = int(m[2])
    except (OSError, ValueError):
        return 1, data
    return 0, data


def _systemctl_change(verb):
    def change(args, run, timeout):
        unit = _unit(args, CHANGE_UNITS)
        code, _ = run(["/usr/bin/sudo", "-n", "/usr/bin/systemctl", verb, "--", unit], timeout)
        return (0 if code == 0 else 1), {"unit": unit, "verb": verb}
    return change



# Fixed host helper, installed separately under the existing operator authority.
KAGGLE_HELPER = "/usr/local/libexec/bars-kaggle"
KAGGLE_RECIPE = "hoe-motion-extraction-001"
KAGGLE_FILES = ("hoe.json", "hoe.fused.json", "hoe-overlay.mp4", "hoe-original.mp4", "extraction-receipt.json")


def kaggle_op(verb):
    def invoke(args, run, timeout):
        if verb == "quota":
            _only(args)
            argv = [verb]
        elif verb == "chunk":
            recipe, name, offset = _only(args, "recipe", "file", "offset")
            if recipe != KAGGLE_RECIPE or name not in KAGGLE_FILES or type(offset) is not int or not 0 <= offset <= 64 * 1024 * 1024:
                raise Refused("invalid Kaggle output request")
            argv = [verb, recipe, name, str(offset)]
        else:
            (recipe,) = _only(args, "recipe")
            if recipe != KAGGLE_RECIPE:
                raise Refused("Kaggle recipe not registered")
            argv = [verb, recipe]
        code, out = run(["/usr/bin/sudo", "-n", "-u", "bars-kaggle", KAGGLE_HELPER, *argv], timeout)
        try:
            data = json.loads(out)
            if not isinstance(data, dict):
                raise ValueError()
        except (ValueError, TypeError):
            return 1, {"error": "Kaggle helper unavailable or malformed response"}
        return (0 if code == 0 and data.get("ok") is True else 1), data
    return invoke


PRIMITIVES = {
    "kaggle.quota": ("read", kaggle_op("quota")),
    "kaggle.submit": ("change", kaggle_op("submit")),
    "kaggle.status": ("read", kaggle_op("status")),
    "kaggle.output": ("change", kaggle_op("output")),
    "kaggle.chunk": ("read", kaggle_op("chunk")),
    "unit.show": ("read", unit_show),
    "unit.failure_class": ("read", unit_failure_class),
    "dir.count": ("read", dir_count),
    "host.resources": ("read", host_resources),
    "unit.reset_failed": ("change", _systemctl_change("reset-failed")),
    "unit.start": ("change", _systemctl_change("start")),
    "unit.restart": ("change", _systemctl_change("restart")),
}


def catalog():
    return {"version": 1,
            "primitives": {n: k for n, (k, _) in sorted(PRIMITIVES.items())},
            "readUnits": list(READ_UNITS), "changeUnits": list(CHANGE_UNITS),
            "dirs": sorted(DIRS), "maxSteps": MAX_STEPS, "maxTimeout": MAX_TIMEOUT, "kaggleOutputTimeout": OUTPUT_TIMEOUT}


def handle(raw, run=run_fixed, euid=None, now=time.time, clock=time.monotonic):
    """One request in, one answer out. Never raises for a bad request."""
    base = {"dispatcher": "ops-dispatch-v1", "host": socket.gethostname(), "at": int(now())}
    try:
        if (os.geteuid() if euid is None else euid) == 0:
            raise Refused("dispatcher must be unprivileged")
        if len(raw) > MAX_REQUEST:
            raise Refused("request too large")
        try:
            req = json.loads(raw)
        except (ValueError, UnicodeDecodeError):
            raise Refused("request is not JSON")
        if not isinstance(req, dict):
            raise Refused("request must be an object")
        if req == {"op": "catalog"}:
            return dict(base, ok=True, catalog=catalog())
        if set(req) - {"op", "steps", "timeout"} or req.get("op") != "run":
            raise Refused("op must be catalog or run")
        steps, timeout = req.get("steps"), req.get("timeout", MAX_TIMEOUT)
        if type(timeout) is not int or not 1 <= timeout <= (OUTPUT_TIMEOUT if isinstance(steps, list) and len(steps) == 1 and isinstance(steps[0], dict) and steps[0].get("primitive") == "kaggle.output" else MAX_TIMEOUT):
            raise Refused("timeout out of range")
        if not isinstance(steps, list) or not 1 <= len(steps) <= MAX_STEPS:
            raise Refused("steps out of range")
        plan = []
        for s in steps:  # every step is checked before any step runs
            if not isinstance(s, dict) or set(s) - {"primitive", "args"} or s.get("primitive") not in PRIMITIVES:
                raise Refused("unknown primitive")
            plan.append((s["primitive"], s.get("args", {})))
    except Refused as e:
        return dict(base, ok=False, refused=str(e))
    deadline, results, ok = clock() + timeout, [], True
    for name, args in plan:
        kind, fn = PRIMITIVES[name]
        left = deadline - clock()
        if left <= 0:
            results.append({"primitive": name, "kind": kind, "exit": None, "result": {"error": "deadline"}})
            ok = False
            break
        try:
            code, result = fn(args, run, min(left, OUTPUT_TIMEOUT if name == "kaggle.output" else 10))
        except Refused as e:
            code, result = 2, {"refused": str(e)}
        results.append({"primitive": name, "kind": kind, "exit": code, "result": result})
        if code != 0:
            ok = False
            break
    return dict(base, ok=ok, steps=results, ran=len(results), planned=len(plan))


def main():
    raw = sys.stdin.buffer.read(MAX_REQUEST + 1)
    sys.stdout.write(json.dumps(handle(raw), sort_keys=True) + "\n")
    return 0


if __name__ == "__main__":
    sys.exit(main())
