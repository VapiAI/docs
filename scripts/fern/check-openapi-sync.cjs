const { spawnSync } = require("node:child_process");
const { readFileSync } = require("node:fs");

const httpMethods = new Set(["get", "put", "post", "delete", "options", "head", "patch", "trace"]);

function operations(spec) {
  return new Map(
    Object.entries(spec.paths).flatMap(([path, pathItem]) =>
      Object.entries(pathItem)
        .filter(([method]) => httpMethods.has(method))
        .map(([method, operation]) => [`${method.toUpperCase()} ${path}`, operation]),
    ),
  );
}

// SDKs omit alpha operations and can export even unreferenced schemas.
function sdkRemovals(before, after) {
  const next = operations(after);
  const changes = [];
  for (const [name, operation] of operations(before)) {
    if (!next.has(name)) changes.push(`Removed operation: ${name}`);
    else if (operation["x-fern-availability"] !== "alpha" && next.get(name)["x-fern-availability"] === "alpha") {
      changes.push(`Operation moved to alpha: ${name}`);
    }
  }
  for (const name of Object.keys(before.components?.schemas ?? {})) {
    if (!Object.hasOwn(after.components?.schemas ?? {}, name)) changes.push(`Removed schema: ${name}`);
  }
  return changes;
}

function findings(beforePath, afterPath) {
  const read = (path) => JSON.parse(readFileSync(path, "utf8"));
  const changes = sdkRemovals(read(beforePath), read(afterPath));
  for (const args of [
    ["validate", "--format", "json", afterPath],
    ["breaking", "--format", "singleline", "--fail-on", "WARN", beforePath, afterPath],
  ]) {
    const result = spawnSync("oasdiff", [...args, "--allow-external-refs=false"], { encoding: "utf8" });
    if (result.status === 0) continue;
    if (result.status !== 1 || !result.stdout.trim()) {
      changes.push(`oasdiff ${args[0]} could not complete. Check the sync run logs.`);
      console.error(result.error || result.stderr);
    } else if (args[0] === "validate") {
      const errors = JSON.parse(result.stdout).filter((item) => item.level === 3);
      if (!errors.length) throw new Error("Unexpected validation report");
      for (const error of errors) {
        const location = [error.operation, error.path, error.section].filter(Boolean).join(" ");
        changes.push(`Line ${error.source?.line ?? "?"} ${location} [${error.id}] ${error.text}`);
      }
    } else {
      changes.push(result.stdout.trim());
    }
  }
  return changes;
}

if (require.main === module) {
  const changes = findings(...process.argv.slice(2));
  if (changes.length) {
    console.log("> [!WARNING]\n> Manual review required. Auto-merge is off.\n");
    const report = changes.join("\n").replaceAll("```", "'''");
    console.log("```text\n" + report.slice(0, 12000) + "\n```");
    if (report.length > 12000) console.log("Report truncated. Re-run the comparison locally for all findings.");
    process.exitCode = 1;
  } else {
    console.log("OpenAPI validation and compatibility checks passed. Eligible for auto-merge.");
  }
}

module.exports = { sdkRemovals, findings };
