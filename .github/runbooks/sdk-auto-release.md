# Release a reviewed Fern SDK

Keep the Fern destinations in `pull-request` mode. On a push to `main`,
the SDK's release workflow compares the Fern-generated `sdkVersion` in
`.fern/metadata.json` before and after the push. A new version releases only
after `ci.yml` passes for that commit and GitHub identifies the commit as a
merged PR to `main`.

The workflow pushes a `v`-prefixed tag and creates a GitHub Release. Registry
delivery continues to use each SDK's existing mechanism. The TypeScript,
Python, Ruby, and C# workflows publish on tag pushes. Go and Swift consume
version tags, and Packagist reads version tags from the PHP repository.

## Rollout

1. Merge the shared `publish-reviewed-sdk.yml` workflow into this repository.
2. Use a private VapiAI GitHub App with **Contents: Read and write**. Install
   it only on the active public SDK repositories and `VapiAI/cli`. Set
   `SDK_RELEASE_APP_ID` and `SDK_RELEASE_APP_PRIVATE_KEY` as Actions secrets
   available to those repositories. Each tagger requests a token limited
   to its own repository. The token can trigger tag-push workflows, which
   the default `GITHUB_TOKEN` suppresses.
3. Enable GitHub Actions where needed. It was disabled on the Go, Ruby, C#,
   PHP, and Swift repositories when this rollout was prepared. Check each
   registry integration before the first release, including RubyGems trusted
   publishing and the C# workflow's `NUGET_API_KEY`.
4. Merge each SDK's caller workflow once the secrets are available. Pin the
   caller to the reviewed commit of the shared workflow. Keep
   `.github/workflows/publish-reviewed-sdk.yml` in the SDK's `.fernignore`
   so future regeneration preserves the caller. Swift also keeps its
   `ci.yml` in that list.
5. Review and merge the next version bump as usual. Verify the GitHub Release
   and the published version in the SDK's registry. For a registry workflow
   failure, retry the failed jobs in the SDK's tag-triggered CI.

The rollout covers TypeScript, Python, Go, Ruby, C#, PHP, and Swift. Java is
archived. The CLI uses the same release app with its Cargo version check and
its own release workflows.
