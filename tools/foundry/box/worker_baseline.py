"""Fixed-operation worker reconstructed from user-supplied baseline; not byte identical."""
import os, json, hashlib, subprocess, urllib.request
BASE = "https://bars-engine.vercel.app"
OPERATIONS = {"routing-001": {"cwd": "/opt/foundry/routing-001", "commit": "5b4e79861dc31e6483ea5b5abab519ae023cf61b", "command": ["/usr/bin/node", "scripts/box/capability-routing.test.mjs"], "expected": 21, "timeout": 60}}
class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None
opener = urllib.request.build_opener(NoRedirect())
def api(method, path, body=None):
    req = urllib.request.Request(BASE + path, method=method, data=None if body is None else json.dumps(body).encode(), headers={"Authorization": "Bearer " + os.environ["COUNCIL_MENU_TOKEN"], "Content-Type": "application/json"})
    with opener.open(req, timeout=20) as r:
        raw = r.read()
        return json.loads(raw) if raw else {}
def run():
    queue = api("GET", "/api/work/tickets?lane=calrunian&state=ready")
    for candidate in queue.get("tickets", []):
        if candidate.get("title") != "Foundry operation: routing-001":
            continue
        tid = candidate["id"]
        ticket = api("POST", f"/api/work/claim?lane=calrunian&id={tid}", {"by": "box: foundry worker"}).get("ticket")
        if not ticket:
            continue
        if ticket.get("brief") != "foundry-op:routing-001":
            api("POST", f"/api/work/{tid}/release", {"hold": True, "result": "Unsupported Foundry operation"})
            continue
        op = OPERATIONS["routing-001"]
        env = {"PATH": "/usr/bin:/bin", "HOME": "/home/wb"}
        try:
            head = subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=op["cwd"], env=env, text=True).strip()
            if head != op["commit"]:
                raise RuntimeError("Commit mismatch")
            subprocess.run(["git", "diff", "--quiet", "HEAD"], cwd=op["cwd"], env=env, check=True)
            result = subprocess.run(op["command"], cwd=op["cwd"], env=env, capture_output=True, text=True, timeout=op["timeout"])
            count = sum(line.startswith("PASS ") for line in result.stdout.splitlines())
            passed = result.returncode == 0 and count == op["expected"] and "21 assertions groups passed" in result.stdout
            receipt = {"operation": "routing-001", "ticketId": tid, "commit": head, "exitCode": result.returncode, "passed": count, "expected": op["expected"], "outputSha256": hashlib.sha256(result.stdout.encode()).hexdigest(), "verdict": "pass" if passed else "fail", "modelTokens": 0}
        except Exception as exc:
            api("POST", f"/api/work/{tid}/release", {"hold": True, "result": "Execution error: " + type(exc).__name__})
            return
        print(json.dumps(receipt), flush=True)
        api("POST", f"/api/work/{tid}/" + ("done" if passed else "failed"), {"result": json.dumps(receipt)})
        return
    print("No eligible Foundry undertaking")
if __name__ == "__main__":
    run()
