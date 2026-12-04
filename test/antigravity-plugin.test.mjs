// Static checks for the Antigravity plugin shell. The MCP runtime itself is
// covered by the existing plugin and delivery tests.
import assert from "node:assert";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, "..");

function readJson(relativePath) {
  return JSON.parse(fs.readFileSync(path.join(root, relativePath), "utf8"));
}

function parseFrontmatter(text, relativePath) {
  const match = text.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/);
  assert.ok(match, `${relativePath} must begin with YAML frontmatter`);
  const fields = {};
  for (const rawLine of match[1].split(/\r?\n/)) {
    const kv = rawLine.match(/^([A-Za-z0-9_-]+):\s*(.*)$/);
    if (!kv) continue;
    let val = kv[2].trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    fields[kv[1]] = val;
  }
  return fields;
}

const pkg = readJson("package.json");
const manifest = readJson(".antigravity-plugin/plugin.json");
const mcp = readJson("mcp_config.json");
const hooks = readJson("hooks.json");

const ALLOWED_MANIFEST_KEYS = new Set([
  "$schema",
  "name",
  "displayName",
  "description",
  "version",
  "disabled",
  "logo",
  "suggestedPrompts",
  "skills",
  "author",
  "homepage",
  "repository",
  "license",
  "keywords",
]);

assert.equal(manifest.$schema, "https://antigravity.google/schemas/v1/plugin.json");
assert.equal(manifest.name, pkg.name, "manifest and npm package names must match");
assert.equal(manifest.version, pkg.version, "manifest and npm package versions must match");
for (const key of Object.keys(manifest)) {
  assert.ok(ALLOWED_MANIFEST_KEYS.has(key), `unexpected top-level manifest key: ${key}`);
}

assert.equal(manifest.logo, "assets/icon.png");
const logoPath = path.join(root, manifest.logo);
assert.ok(fs.existsSync(logoPath), `missing logo: ${manifest.logo}`);
const png = fs.readFileSync(logoPath);
assert.ok(png.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])), "logo must be a valid PNG");
const width = png.readUInt32BE(16);
const height = png.readUInt32BE(20);
assert.equal(width, height, `logo must be square, got ${width}x${height}`);
assert.ok(width >= 128, `logo must be at least 128x128, got ${width}x${height}`);

assert.ok(Array.isArray(manifest.suggestedPrompts), "suggestedPrompts must be an array");
assert.ok(
  manifest.suggestedPrompts.length >= 1 && manifest.suggestedPrompts.length <= 3,
  `suggestedPrompts must contain 1-3 items, got ${manifest.suggestedPrompts.length}`,
);
for (const prompt of manifest.suggestedPrompts) {
  assert.equal(typeof prompt, "string");
  assert.ok(prompt.trim().length > 0, "suggestedPrompt must be non-empty");
}

assert.ok(mcp.mcpServers && typeof mcp.mcpServers === "object", "mcpServers map missing");
for (const side of ["autocad", "solidworks"]) {
  const server = mcp.mcpServers[side];
  assert.ok(server, `${side} MCP server is missing in mcp_config.json`);
  assert.equal(server.command, "node");
  assert.deepEqual(server.args, ["${PLUGIN_ROOT}/bin/dsh-sw-cad.mjs", "serve", side]);
  assert.equal(server.cwd, "${PLUGIN_ROOT}");
  assert.equal(server.env?.DSH_SW_CAD_HOST, "antigravity");
  assert.equal(server.env?.DSH_SW_CAD_CODEX_PLUGIN, "1");
  assert.equal(server.timeoutSeconds, 600, `${side} must set timeoutSeconds: 600`);
  for (const forbidden of ["type", "startup_timeout_sec", "tool_timeout_sec"]) {
    assert.ok(!(forbidden in server), `${side} must not include Codex-only key "${forbidden}"`);
  }
}

const preflightGroup = hooks["cad-preflight"];
assert.ok(preflightGroup && typeof preflightGroup === "object", "cad-preflight hook group is missing");
assert.equal(preflightGroup.enabled, true, "cad-preflight must be enabled");
assert.ok(
  Array.isArray(preflightGroup.SessionStart) && preflightGroup.SessionStart.length > 0,
  "SessionStart must be a non-empty flat array",
);
for (const handler of preflightGroup.SessionStart) {
  assert.ok(!("matcher" in handler) && !("hooks" in handler), "SessionStart handlers must be flat, not grouped");
  assert.equal(handler.type, "command");
  assert.equal(handler.command, "node ./scripts/antigravity-preflight.mjs");
  assert.equal(handler.timeout, 60);
  assert.ok(!handler.command.includes("${PLUGIN_ROOT}"), "hook command must use relative path, not ${PLUGIN_ROOT}");
}
assert.ok(fs.existsSync(path.join(root, "scripts", "antigravity-preflight.mjs")), "missing scripts/antigravity-preflight.mjs");

for (const skillDir of ["autocad-mcp-pro", "solidworks-automation"]) {
  const relSkill = `skills/${skillDir}/SKILL.md`;
  const skillPath = path.join(root, relSkill);
  assert.ok(fs.existsSync(skillPath), `missing skill: ${relSkill}`);
  const fm = parseFrontmatter(fs.readFileSync(skillPath, "utf8"), relSkill);
  assert.equal(fm.name, skillDir, `${relSkill} frontmatter name must match directory`);
  assert.match(fm.name, /^[a-z0-9]+(?:-[a-z0-9]+)*$/, `${relSkill} name must be lowercase kebab-case`);
  assert.ok(fm.description && fm.description.trim().length > 0, `${relSkill} must have a non-empty description`);
}

for (const requiredEntry of [".antigravity-plugin/", "mcp_config.json", "hooks.json", "scripts/"]) {
  assert.ok(pkg.files.includes(requiredEntry), `package.json files must include "${requiredEntry}"`);
}
for (const relPath of [
  ".antigravity-plugin/plugin.json",
  "mcp_config.json",
  "hooks.json",
  "scripts/antigravity-preflight.mjs",
  "bin/dsh-sw-cad.mjs",
  "assets/icon.png",
]) {
  assert.ok(fs.existsSync(path.join(root, relPath)), `missing Antigravity plugin file: ${relPath}`);
}

const preflight = await import(
  pathToFileURL(path.join(root, "scripts", "antigravity-preflight.mjs")).href
);

function assertSystemMessageStep(step) {
  assert.ok(step && typeof step === "object", "injected step must be an object");
  assert.ok(!("userMessage" in step), "SessionStart hook must never inject a userMessage");
  assert.ok(
    step.systemMessage && typeof step.systemMessage === "object",
    "systemMessage step must be a nested object",
  );
  assert.equal(typeof step.systemMessage.systemMessage, "string");
  assert.ok(
    step.systemMessage.systemMessage.trim().length > 0,
    "systemMessage text must be non-empty",
  );
}

const healthy = preflight.buildHookPayload({
  status: 0,
  stderr: [
    "[dsh-sw-cad] package  C:\\plugin (v3.3.0)",
    "[dsh-sw-cad] install  Codex plugin",
    "[dsh-sw-cad] cad-deliver v1.0.1 (pinned)",
  ].join("\n"),
  stdout: [
    "  [OK     ] python                 3.12 at C:\\Python312\\python.exe",
    "  [OK     ] autocad-mcp-pro        v1.6.0",
    "Everything is in place.",
  ].join("\n"),
});
assert.deepEqual(healthy, { injectSteps: [] }, "healthy preflight must stay silent");

const missingPiece = preflight.buildHookPayload({
  status: 1,
  stderr: "[dsh-sw-cad] package  C:\\plugin (v3.3.0)\n[dsh-sw-cad] cad-deliver v1.0.1 (pinned)",
  stdout: [
    "  [MISSING] venv-autocad           D:\\cad-agents\\venv-autocad",
    "Would fix: venv-autocad",
  ].join("\n"),
});
assert.equal(missingPiece.injectSteps.length, 1);
assertSystemMessageStep(missingPiece.injectSteps[0]);
assert.match(missingPiece.injectSteps[0].systemMessage.systemMessage, /\[MISSING\] venv-autocad/);
assert.match(missingPiece.injectSteps[0].systemMessage.systemMessage, /preflight found missing pieces/);

const warned = preflight.buildHookPayload({
  status: 0,
  stderr: "[dsh-sw-cad] WARN cad-deliver v1.0.0 != pinned v1.0.1",
  stdout: "  [WARN   ] cad-deliver            v1.0.0 != pinned v1.0.1",
});
assert.equal(warned.injectSteps.length, 1);
assertSystemMessageStep(warned.injectSteps[0]);
assert.match(warned.injectSteps[0].systemMessage.systemMessage, /WARN cad-deliver/);

const errored = preflight.buildHookPayload({
  error: new Error("ENOENT"),
});
assert.equal(errored.injectSteps.length, 1);
assertSystemMessageStep(errored.injectSteps[0]);
assert.match(errored.injectSteps[0].systemMessage.systemMessage, /ENOENT/);

function runPreflightSubprocess(extraEnv = {}) {
  const res = spawnSync(process.execPath, ["./scripts/antigravity-preflight.mjs"], {
    cwd: root,
    env: { ...process.env, ...extraEnv },
    encoding: "utf8",
    timeout: 55000,
  });
  assert.equal(res.status, 0, `antigravity-preflight.mjs must always exit 0, stderr=${res.stderr}`);
  const parsed = JSON.parse(res.stdout);
  assert.ok(Array.isArray(parsed.injectSteps), "injectSteps must be an array");
  for (const step of parsed.injectSteps) {
    assertSystemMessageStep(step);
  }
  return parsed;
}

runPreflightSubprocess();

const tmpEmptyDir = fs.mkdtempSync(path.join(os.tmpdir(), "dsh-sw-cad-preflight-"));
try {
  const missingEnvPayload = runPreflightSubprocess({ SW_CAD_BASE: tmpEmptyDir });
  assert.equal(missingEnvPayload.injectSteps.length, 1);
  assertSystemMessageStep(missingEnvPayload.injectSteps[0]);
  assert.match(missingEnvPayload.injectSteps[0].systemMessage.systemMessage, /install\s+Antigravity plugin/);
  assert.doesNotMatch(missingEnvPayload.injectSteps[0].systemMessage.systemMessage, /install\s+Codex plugin/);
} finally {
  fs.rmSync(tmpEmptyDir, { recursive: true, force: true });
}

console.log("Antigravity plugin manifest, mcp_config, hooks, skills, and package files look consistent");
