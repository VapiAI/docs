# Server SDK and CLI release announcements

Successful releases post to [#bot-production-release-observability](https://vapi-ai.slack.com/archives/C0BD1UUKXSN). Existing review alerts and the Web SDK's publish alerts retain their current delivery.

| Product | Signal |
| --- | --- |
| TypeScript | The server SDK npm publish job succeeded |
| Python | PyPI accepted the tested distributions |
| Ruby | RubyGems accepted the built gem |
| C# | NuGet accepted the built package |
| Go | The public Go module proxy serves the exact tagged version |
| PHP | Packagist lists the version with the tagged source commit |
| Swift | GitHub published the version's Release and the tag contains a Swift package manifest |
| CLI | The primary npm launcher publish job succeeded after all five platform npm jobs |

The Go and PHP jobs wait up to 14 minutes for registry indexing. If indexing
finishes later, rerun the failed notification job after checking the registry.
Swift Package Manager installs this package from Git, so the published GitHub
Release supplies the explicit publication event. A standalone Swift tag does
not send an announcement. The CLI announcement reports npm availability.
GitHub Release notes and Homebrew distribution may finish independently.

## Rollout

1. Merge the shared workflow in `VapiAI/docs` before merging its callers.
2. Confirm the existing `PRODUCTION_RELEASE_OBSERVABILITY_SLACK_WEBHOOK` secret
   points to channel `C0BD1UUKXSN`. The secret name is present in all seven SDK
   repositories. Make the same webhook available to the CLI under this name.
   The CLI already has a secret named `SLACK_WEBHOOK` whose destination wasn't
   verified. The webhook's configured channel controls delivery.
3. Enable GitHub Actions for Go, Ruby, C#, PHP, and Swift and allow the reusable
   workflow from `VapiAI/docs` with commit status write permission. Keep the
   existing registry credentials and trusted publishing settings. If adopting
   the separate automatic tagging workflows, follow their setup for release
   app credentials and the Swift CI gate.
4. Merge the callers and keep their workflow paths in `.fernignore`. For each
   product's first normal release, confirm exactly one post with the version,
   package, notes, and Actions run. Compare it to the actual registry or
   release page. Verify a notification-only rerun exits as already announced.

## Retry a notification

The workflow serializes delivery attempts on the tagged commit and checks
its version-specific status. Keep published version tags immutable. A successful
status suppresses workflow and job reruns. If Slack explicitly rejected the
message, resolve the reported error and rerun the failed notification job.

A pending status means Slack might already have accepted the message.
Check the channel for the product and exact version and confirm the original
job has stopped. Set `release-observability/<version>` on the tagged commit
to `success` if the message exists. If the message is confirmed absent, set
that context to `failure` with a token authorized to write commit statuses,
then rerun the notification job. This avoids a second message after a timeout
or after Slack succeeded while GitHub status recording failed.

Run `python3 .github/scripts/test_release_announcement.py` in the docs checkout
to exercise the workflow with mocked GitHub, registry, and Slack calls.
