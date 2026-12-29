const assert = require("node:assert/strict");
const { test } = require("node:test");
const { changesRequiringReview } = require("./check-openapi-sync.cjs");

const operation = (availability) => ({ "x-fern-availability": availability });

test("allows ordinary updates, additive GA operations, and availability promotions", () => {
  const before = { paths: { "/existing": { get: operation("beta") } } };
  const after = {
    paths: {
      "/existing": { get: { ...operation("preview"), summary: "New summary" } },
      "/additive": { post: operation() },
    },
    components: { schemas: { Added: {} } },
  };
  assert.deepEqual(changesRequiringReview(before, after), []);
});

test("holds newly public early-availability operations and removals", () => {
  const before = {
    paths: {
      "/resource": { get: operation(), delete: operation(), parameters: [] },
      "/changed": { get: operation() },
      "/downgraded": { get: operation("beta") },
    },
    components: { schemas: { Credential: {}, Retained: {} } },
  };
  const after = {
    paths: {
      "/resource": { get: operation(), post: operation("alpha") },
      "/changed": { get: operation("preview") },
      "/downgraded": { get: operation("alpha") },
      "/beta": { patch: operation("beta") },
    },
    components: { schemas: { Retained: {} } },
  };
  assert.deepEqual(changesRequiringReview(before, after), [
    "Removed operation: DELETE /resource",
    "New alpha operation: POST /resource",
    "New preview operation: GET /changed",
    "Operation moved to alpha: GET /downgraded",
    "New beta operation: PATCH /beta",
    "Removed schema: Credential",
  ]);
});
