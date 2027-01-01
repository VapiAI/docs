"""Exercise the reusable workflow without calling GitHub, a registry, or Slack."""

import json
import os
from pathlib import Path
import subprocess
import tempfile
import textwrap
import unittest


WORKFLOW = Path(__file__).resolve().parents[1] / "workflows/announce-published-release.yml"
STEP = textwrap.dedent(WORKFLOW.read_text().split("        run: |\n", 1)[1])
SHA = "1" * 40

MOCK_COMMAND = """#!/usr/bin/env python3
import json
import os
from pathlib import Path
import sys

command = Path(sys.argv[0]).name
args = sys.argv[1:]
if command == "gh":
    path = next(arg for arg in args if arg.startswith("repos/"))
    if "/statuses/" in path:
        state = next(arg for arg in args if arg.startswith("state=")).split("=")[1]
        with open("statuses", "a") as statuses:
            statuses.write(state + "\\n")
    elif path.endswith("/statuses"):
        statuses = Path("statuses").read_text().splitlines() if Path("statuses").exists() else []
        print(json.dumps([[{"context": "release-observability/2.0.0", "state": state}
                           for state in reversed(statuses)]]))
    elif "/commits/" in path:
        print("1" * 40)
    elif "/contents/Package.swift" not in path:
        sys.exit("Unexpected GitHub request")
elif command == "curl":
    if args[-1].startswith("https://proxy.golang.org/"):
        assert args[-1].endswith("/v2/@v/v2.0.0.info")
        print('{"Version":"v2.0.0"}')
    elif args[-1] == "https://repo.packagist.org/p2/vapi/vapi.json":
        print(json.dumps({"packages": {"vapi/vapi": [
            {"version": "v2.0.0", "source": {"reference": "1" * 40}}
        ]}}))
    else:
        assert args[-1] == "https://slack.invalid/mock"
        Path("payload").write_text(args[args.index("--data") + 1])
        outcome = os.environ.get("MOCK_SLACK_OUTCOME", "200")
        if outcome == "timeout":
            sys.exit(28)
        Path(args[args.index("--output") + 1]).write_text("ok" if outcome == "200" else "error")
        print(outcome, end="")
"""


class ReleaseAnnouncementTests(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.root = Path(directory.name)
        for name in ("gh", "curl"):
            script = self.root / name
            script.write_text(MOCK_COMMAND)
            script.chmod(0o755)

    def run_step(self, repo="cli", tag="v2.0.0", **overrides):
        env = os.environ | {
            "PATH": f"{self.root}:{os.environ['PATH']}",
            "GITHUB_REPOSITORY": f"VapiAI/{repo}",
            "GITHUB_SERVER_URL": "https://github.com",
            "GITHUB_REF_NAME": tag,
            "GITHUB_RUN_ID": "123",
            "GITHUB_SHA": SHA,
            "GITHUB_ACTOR": "release-bot",
            "PACKAGE_VERSION": "",
            "SLACK_WEBHOOK_URL": "https://slack.invalid/mock",
        } | overrides
        return subprocess.run(["bash", "-e", "-c", STEP], cwd=self.root, env=env,
                              text=True, capture_output=True, timeout=5)

    def test_success_and_rerun(self):
        first = self.run_step()
        self.assertEqual(first.returncode, 0, first.stderr)
        payload = self.root / "payload"
        text = json.loads(payload.read_text())["text"]
        self.assertIn("Vapi CLI 2.0.0 published", text)
        self.assertIn("npmjs.com/package/@vapi-ai/cli/v/2.0.0", text)
        self.assertIn("/releases/tag/v2.0.0", text)
        self.assertIn("/actions/runs/123", text)
        payload.unlink()
        self.assertEqual(self.run_step().returncode, 0)
        self.assertFalse(payload.exists())

    def test_explicit_rejection_can_retry(self):
        self.assertNotEqual(self.run_step(MOCK_SLACK_OUTCOME="429").returncode, 0)
        self.assertIn("failure", (self.root / "statuses").read_text())
        self.assertEqual(self.run_step().returncode, 0)

    def test_timeout_does_not_retry_delivery(self):
        self.assertNotEqual(self.run_step(MOCK_SLACK_OUTCOME="timeout").returncode, 0)
        (self.root / "payload").unlink()
        self.assertNotEqual(self.run_step().returncode, 0)
        self.assertFalse((self.root / "payload").exists())

    def test_missing_credential_and_non_version_tag(self):
        self.assertNotEqual(self.run_step(SLACK_WEBHOOK_URL="").returncode, 0)
        self.assertNotEqual(self.run_step(tag="unrelated-tag").returncode, 0)
        self.assertFalse((self.root / "payload").exists())
        self.assertFalse((self.root / "statuses").exists())

    def test_uses_the_published_gem_version(self):
        result = self.run_step("server-sdk-ruby", tag="v2.0.0-beta.1",
                               PACKAGE_VERSION="2.0.0.pre.beta.1")
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn("rubygems.org/gems/vapi_server_sdk/versions/2.0.0.pre.beta.1",
                      json.loads((self.root / "payload").read_text())["text"])
        self.assertIn("success", (self.root / "statuses").read_text())

    def test_registry_and_release_signals(self):
        for repo, link in (
            ("server-sdk-go", "pkg.go.dev/github.com/VapiAI/server-sdk-go/v2@v2.0.0"),
            ("server-sdk-php", "packagist.org/packages/vapi/vapi#2.0.0"),
            ("server-sdk-swift", "server-sdk-swift/releases/tag/v2.0.0"),
        ):
            with self.subTest(repo=repo):
                result = self.run_step(repo)
                self.assertEqual(result.returncode, 0, result.stderr)
                self.assertIn(link, json.loads((self.root / "payload").read_text())["text"])
                (self.root / "statuses").unlink()


if __name__ == "__main__":
    unittest.main()
