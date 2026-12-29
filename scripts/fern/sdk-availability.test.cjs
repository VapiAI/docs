const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join, resolve } = require("node:path");
const { test } = require("node:test");

const repo = resolve(__dirname, "../..");
const fernCli = process.env.FERN_CLI_PATH && resolve(process.env.FERN_CLI_PATH);
const sdkGenerators = {
  "fern-typescript-sdk": "3.63.0",
  "fern-python-sdk": "5.3.3",
  "fern-go-sdk": "1.33.5",
  "fern-ruby-sdk": "1.1.13",
  "fern-csharp-sdk": "2.58.0",
  "fern-php-sdk": "2.4.0",
  "fern-swift-sdk": "0.31.0",
};
const ref = (name) => ({ $ref: `#/components/schemas/${name}` });

function endpoint(operationId, availability, response) {
  return {
    operationId,
    "x-fern-availability": availability,
    responses: response
      ? { 200: { description: "OK", content: { "application/json": { schema: ref(response) } } } }
      : { 204: { description: "OK" } },
  };
}

function makeFixture(directory) {
  const fixtureApi = join(directory, "fern/apis/api");
  const source = join(repo, "fern/apis/api");
  mkdirSync(fixtureApi, { recursive: true });
  const overlay = "openapi-parameter-descriptions-overlay.yml";
  copyFileSync(join(source, overlay), join(fixtureApi, overlay));
  writeFileSync(join(directory, "fern/fern.config.json"), JSON.stringify({
    organization: "fixture",
    version: require(join(repo, "fern/fern.config.json")).version,
  }));
  const localGenerator = (name, version) => ({
    name,
    version,
    "disable-examples": true,
    output: { location: "local-file-system", path: `./output/${name.split("/").at(-1)}` },
  });
  const specs = [{ openapi: "./openapi.json", overlays: `./${overlay}` }];
  writeFileSync(join(fixtureApi, "generators.yml"), JSON.stringify({
    api: { specs },
    groups: {
      servers: {
        generators: Object.entries(sdkGenerators).map(([name, version]) => localGenerator(`fernapi/${name}`, version)),
      },
      cli: { generators: [localGenerator("fern-cli-generator", "0.71.3")] },
    },
  }));
  writeFileSync(join(fixtureApi, "openapi.json"), JSON.stringify({
    openapi: "3.0.3",
    info: { title: "Availability fixture", version: "1.0.0" },
    paths: {
      "/mixed": {
        get: endpoint("getStable", undefined, "RetainedResponse"),
        post: endpoint("createAlpha", "alpha", "Shared"),
      },
      "/alpha": { get: endpoint("getAlpha", "alpha") },
      "/beta": { get: endpoint("getBeta", "beta") },
      "/preview": { get: endpoint("getPreview", "preview") },
      "/ga": { get: endpoint("getGa", "generally-available") },
    },
    components: {
      schemas: {
        RetainedResponse: { type: "object", properties: { shared: ref("Shared") } },
        Shared: { type: "object", properties: { value: { type: "string" } } },
        Exported: { type: "object", properties: { id: { type: "string" } } },
      },
    },
  }));
}

function captureGeneratorInputs(directory, group, options = []) {
  const bin = join(directory, "bin");
  mkdirSync(bin, { recursive: true });
  // Capture the IR handed to each generator. No container is started.
  writeFileSync(join(bin, "docker"), `#!/usr/bin/env node
const { copyFileSync } = require("node:fs");
const { join } = require("node:path");
const args = process.argv.slice(2);
if (args[0] !== "run") process.exit(1);
const mount = args.find((arg) => arg.endsWith(":/fern/ir.json:ro"));
const image = args.at(-2).split(":")[0].split("/").at(-1);
copyFileSync(mount.split(":")[0], join(process.env.FERN_FIXTURE_DIR, image + ".json"));
`, { mode: 0o755 });
  execFileSync(process.execPath, [
    fernCli, "generate", "--api", "api", "--group", group, "--local", "--no-prompt", ...options,
  ], {
    cwd: directory,
    env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, FERN_FIXTURE_DIR: directory },
    timeout: 30_000,
  });
}

function readIr(output) {
  const ir = JSON.parse(readFileSync(output, "utf8"));
  const endpoints = Object.values(ir.services).flatMap((service) => service.endpoints);
  return {
    routes: endpoints.map(({ method, path }) => `${method} ${path.head}`).sort(),
    endpoints,
    types: ir.types,
  };
}

test("server SDK generation excludes alpha operations and retains types", { skip: !fernCli }, (t) => {
  const directory = mkdtempSync(join(tmpdir(), "vapi-fern-availability-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  makeFixture(directory);
  const publicRoutes = ["GET /beta", "GET /ga", "GET /mixed", "GET /preview"];

  captureGeneratorInputs(directory, "servers");
  for (const generator of Object.keys(sdkGenerators)) {
    const sdk = readIr(join(directory, `${generator}.json`));
    assert.deepEqual(sdk.routes, publicRoutes, generator);
    assert.deepEqual(Object.keys(sdk.types).sort(), ["type_:Exported", "type_:RetainedResponse", "type_:Shared"], generator);
    assert.match(JSON.stringify(sdk.types["type_:RetainedResponse"]), /type_:Shared/, generator);
  }

  captureGeneratorInputs(directory, "cli", ["--private"]);
  const cli = readIr(join(directory, "fern-cli-generator.json"));
  assert.deepEqual(cli.routes, [...publicRoutes, "GET /alpha", "POST /mixed"].sort());
  const alpha = cli.endpoints.find(({ method }) => method === "POST");
  assert.equal(alpha.availability.status, "ALPHA");

  const reference = join(directory, "reference.json");
  execFileSync(process.execPath, [fernCli, "ir", reference, "--api", "api", "--disable-examples"], {
    cwd: directory,
    timeout: 30_000,
  });
  assert.deepEqual(readIr(reference).routes, cli.routes);
});
