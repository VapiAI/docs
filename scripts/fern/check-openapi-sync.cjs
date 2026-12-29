const { readFileSync } = require("node:fs");

const httpMethods = new Set(["get", "put", "post", "delete", "options", "head", "patch", "trace"]);
const earlyAvailability = new Set(["alpha", "beta", "preview"]);

function operations(spec) {
  return new Map(
    Object.entries(spec.paths).flatMap(([path, pathItem]) =>
      Object.entries(pathItem)
        .filter(([method]) => httpMethods.has(method))
        .map(([method, operation]) => [`${method.toUpperCase()} ${path}`, operation]),
    ),
  );
}

function changesRequiringReview(before, after) {
  const previousOperations = operations(before);
  const nextOperations = operations(after);
  const changes = [];

  for (const operation of previousOperations.keys()) {
    if (!nextOperations.has(operation)) changes.push(`Removed operation: ${operation}`);
  }

  for (const [operation, details] of nextOperations) {
    const availability = details["x-fern-availability"];
    const previous = previousOperations.get(operation)?.["x-fern-availability"];
    if (earlyAvailability.has(availability) && !earlyAvailability.has(previous)) {
      changes.push(`New ${availability} operation: ${operation}`);
    } else if (availability === "alpha" && previous !== "alpha") {
      changes.push(`Operation moved to alpha: ${operation}`);
    }
  }

  const previousSchemas = before.components?.schemas ?? {};
  const nextSchemas = after.components?.schemas ?? {};
  for (const name of Object.keys(previousSchemas)) {
    if (!Object.hasOwn(nextSchemas, name)) changes.push(`Removed schema: ${name}`);
  }
  return changes;
}

if (require.main === module) {
  const [, , beforePath, afterPath] = process.argv;
  const before = JSON.parse(readFileSync(beforePath, "utf8"));
  const after = JSON.parse(readFileSync(afterPath, "utf8"));
  const changes = changesRequiringReview(before, after);
  if (changes.length > 0) {
    console.error("OpenAPI change requires manual review before syncing to main.");
    for (const change of changes) console.error(change);
    process.exitCode = 1;
  }
}

module.exports = { changesRequiringReview };
