const assert = require("node:assert/strict");
const { test } = require("node:test");
const { mkdtempSync, writeFileSync, rmSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { sdkRemovals, findings } = require("./check-openapi-sync.cjs");

const operation = (availability) => ({
  "x-fern-availability": availability,
  responses: { 200: { description: "OK" } },
});
const before = {
  openapi: "3.0.3",
  info: { title: "Fixture", version: "1" },
  paths: { "/existing": { get: operation("beta") } },
  components: { schemas: { Retained: { type: "object" } } },
};

test("allows new operations at all availability levels and promotions", () => {
  const after = structuredClone(before);
  after.paths["/existing"].get = operation();
  for (const level of ["alpha", "beta", "preview", undefined]) {
    after.paths["/" + level] = { post: operation(level) };
  }
  assert.deepEqual(sdkRemovals(before, after), []);
});

test("flags SDK removals even if the HTTP path remains", () => {
  const after = { paths: { "/existing": { get: operation("alpha") } } };
  assert.deepEqual(sdkRemovals(before, after), [
    "Operation moved to alpha: GET /existing",
    "Removed schema: Retained",
  ]);
  assert.deepEqual(sdkRemovals(before, { ...before, paths: {} }), ["Removed operation: GET /existing"]);
});

// The nightly sync installs the pinned binary. Other Fern jobs only run unit tests.
test("checks the actual candidate with oasdiff", { skip: !process.env.TEST_OASDIFF }, (t) => {
  const dir = mkdtempSync(join(tmpdir(), "sync-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const save = (name, spec) => {
    const file = join(dir, name + ".json");
    writeFileSync(file, JSON.stringify(spec));
    return file;
  };
  const base = save("base", before);
  const compare = (spec) => findings(base, save("candidate", spec)).join("\n");
  const after = structuredClone(before);
  after.paths["/new"] = { post: operation("alpha") };
  after.paths["/existing"].get.summary = "New docs";
  assert.equal(compare(after), "");
  after.paths["/existing"].get.parameters = [
    { name: "filter", in: "query", required: true, schema: { type: "string" } },
  ];
  assert.match(compare(after), /filter/);
  delete after.paths["/existing"].get.parameters;
  after.paths["/existing"].get.responses = { 404: { description: "Missing" } };
  assert.match(compare(after), /200/);
  delete after.info;
  assert.match(compare(after), /info/);
});
