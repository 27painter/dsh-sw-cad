// Resolve the *host's* MCP client for a plugin installed with `link:`.
//
// Two facts make the bare `import "@deepseek-ai/dsh-mcp-client"` the wrong tool
// here:
//
//   1. a linked plugin is imported through its real path, so Node resolves bare
//      specifiers from that directory — the plugin's own node_modules comes
//      first, and an older checkout there silently beats the host's copy;
//   2. from dsh 0.3 on, the host's copy lives inside app.asar
//      (`<DSH_INSTALL_DIR>/../dsh-mcp-client`), which plain module resolution
//      cannot see at all.
//
// So resolve deliberately: ask the running host first, then the known install
// locations, and accept a locally installed copy only when it is new enough for
// this runtime. Loading a 0.2 client next to a 0.3 host registers a second
// `tools` consumer and breaks the `serverName` namespace in ways that are hard
// to diagnose from the outside.
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const SPEC = "@deepseek-ai/dsh-mcp-client";

// The oldest MCP client this plugin is written against. A candidate below this
// is skipped rather than loaded, whatever directory it came from.
const MIN_HOST = "0.3.0-rc.1";

// Override for tests and CI: point this at a dsh-mcp-client package directory or
// at its lib/index.js.
const OVERRIDE = process.env.DSH_MCP_CLIENT_PATH;

function parseVersion(text) {
  const match = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/.exec(String(text ?? "").trim());
  if (!match) return null;
  return { main: [Number(match[1]), Number(match[2]), Number(match[3])], pre: match[4] ? match[4].split(".") : [] };
}

function compareVersions(left, right) {
  for (let index = 0; index < 3; index += 1) {
    if (left.main[index] !== right.main[index]) return left.main[index] < right.main[index] ? -1 : 1;
  }
  // A release outranks any prerelease of the same version; otherwise compare
  // the dot-separated identifiers, numeric ones before alphanumeric ones.
  if (left.pre.length === 0 || right.pre.length === 0) {
    if (left.pre.length === right.pre.length) return 0;
    return left.pre.length === 0 ? 1 : -1;
  }
  for (let index = 0; index < Math.max(left.pre.length, right.pre.length); index += 1) {
    const a = left.pre[index];
    const b = right.pre[index];
    if (a === undefined) return -1;
    if (b === undefined) return 1;
    const aNumeric = /^\d+$/.test(a);
    const bNumeric = /^\d+$/.test(b);
    if (aNumeric && bNumeric) {
      if (Number(a) !== Number(b)) return Number(a) < Number(b) ? -1 : 1;
      continue;
    }
    if (aNumeric !== bNumeric) return aNumeric ? -1 : 1;
    if (a !== b) return a < b ? -1 : 1;
  }
  return 0;
}

function isNewEnough(version) {
  const parsed = parseVersion(version);
  const floor = parseVersion(MIN_HOST);
  return parsed !== null && compareVersions(parsed, floor) >= 0;
}

/** Read the version of the package a `lib/index.js` belongs to. */
function versionOf(file) {
  try {
    const manifest = JSON.parse(fs.readFileSync(path.resolve(file, "..", "..", "package.json"), "utf8"));
    return typeof manifest.version === "string" ? manifest.version : undefined;
  } catch {
    return undefined;
  }
}

function globalRoots() {
  const home = os.homedir();
  const roots = [
    // npm -g install of dsh
    path.join(home, "AppData", "Roaming", "npm", "node_modules"),
    // pnpm global
    path.join(home, "AppData", "Local", "pnpm", "global", "5", "node_modules"),
    path.join(home, "AppData", "Local", "pnpm", "global", "4", "node_modules"),
    // dsh's own runtime dirs, if the app pins its dependencies there
    path.join(home, ".dsh", "dsh-runtimes", "node_modules"),
  ];
  for (const name of ["DSH_HOME", "DSH_INSTALL_DIR", "APPDATA"]) {
    const value = process.env[name];
    if (value) roots.push(path.join(value, "node_modules"));
  }
  return roots;
}

/** Every place worth looking, most authoritative first. */
function candidates() {
  const out = [];
  const add = (label, file) => {
    if (typeof file === "string" && file.length > 0) out.push({ label, file });
  };

  if (OVERRIDE) {
    add("DSH_MCP_CLIENT_PATH", OVERRIDE.endsWith(".js") ? OVERRIDE : path.join(OVERRIDE, "lib", "index.js"));
  }

  const installDir = process.env.DSH_INSTALL_DIR;
  if (installDir) {
    // The host package itself; resolving from its manifest walks up to the
    // sibling copy the host was built with — inside app.asar in a packaged app.
    try {
      add("host install dir", createRequire(path.join(installDir, "package.json")).resolve(SPEC));
    } catch {
      // fall through to the layout guesses below
    }
    // The documented layout of a packaged install: @deepseek-ai/dsh and
    // @deepseek-ai/dsh-mcp-client are siblings.
    add("host install dir (sibling)", path.join(path.dirname(installDir), "dsh-mcp-client", "lib", "index.js"));
  }

  const profileDir = process.env.DSH_PROFILE_DIR;
  if (profileDir) add("profile node_modules", path.join(profileDir, "node_modules", "@deepseek-ai", "dsh-mcp-client", "lib", "index.js"));

  for (const anchor of [process.argv[1], process.execPath]) {
    if (!anchor) continue;
    try {
      add(`require.resolve from ${anchor}`, createRequire(path.resolve(anchor)).resolve(SPEC));
    } catch {
      // the anchor is an executable, not a package: expected
    }
  }

  for (const root of globalRoots()) {
    add(`global root ${root}`, path.join(root, "@deepseek-ai", "dsh", "node_modules", "@deepseek-ai", "dsh-mcp-client", "lib", "index.js"));
    add(`global root ${root}`, path.join(root, "@deepseek-ai", "dsh-mcp-client", "lib", "index.js"));
  }

  return out;
}

/** Import a file or a bare specifier, tolerating either module system. */
async function importModule(target) {
  const specifier = target.startsWith("@") || !path.isAbsolute(target) ? target : pathToFileURL(target).href;
  try {
    return await import(specifier);
  } catch (error) {
    if (error?.code !== "ERR_REQUIRE_ESM" && error?.code !== "ERR_UNKNOWN_FILE_EXTENSION") throw error;
    return createRequire(import.meta.url)(target);
  }
}

/** The plugin surface (`inject`, `name`, `apply`, `Config`) on either module shape. */
function namespaceOf(module) {
  if (module && typeof module.apply === "function") return module;
  if (module?.default && typeof module.default.apply === "function") return module.default;
  throw new TypeError("the loaded module does not look like @deepseek-ai/dsh-mcp-client (no apply export)");
}

let cached;
let loaded = { file: undefined, version: undefined };

/**
 * Load the running host's MCP client.
 * @returns The client namespace, with `inject` describing the services it needs.
 * @throws When no copy new enough for this runtime can be found.
 */
export async function loadMcpClient() {
  if (cached) return cached;

  const attempts = [];
  for (const { label, file } of candidates()) {
    try {
      if (!fs.existsSync(file)) {
        attempts.push(`${label}: not found (${file})`);
        continue;
      }
      const version = versionOf(file);
      if (!isNewEnough(version)) {
        attempts.push(`${label}: ${version ?? "unknown version"} is older than ${MIN_HOST} (${file})`);
        continue;
      }
      const namespace = namespaceOf(await importModule(file));
      cached = namespace;
      loaded = { file, version };
      return namespace;
    } catch (error) {
      attempts.push(`${label}: ${error?.code ?? error?.message} (${file})`);
    }
  }

  // Last resort: whatever the bare specifier resolves to — a copy installed next
  // to this plugin, or a flattened install. Accepted only when it is current,
  // so the 0.2 tree some checkouts still carry can never be wired to a 0.3 host.
  try {
    const resolved = import.meta.resolve(SPEC);
    const resolvedFile = resolved.startsWith("file:") ? fileURLToPath(resolved) : resolved;
    const version = versionOf(resolvedFile);
    if (isNewEnough(version)) {
      const namespace = namespaceOf(await importModule(SPEC));
      cached = namespace;
      loaded = { file: resolvedFile, version };
      return namespace;
    }
    attempts.push(`bare import: ${version ?? "unknown version"} is older than ${MIN_HOST}`);
  } catch (error) {
    attempts.push(`bare import: ${error?.code ?? error?.message}`);
  }

  throw new Error(
    `cannot load ${SPEC} (need >= ${MIN_HOST}); the host package was not found.\n` +
      `Tried:\n  ${attempts.join("\n  ")}\n` +
      `Fix: run this plugin inside dsh (it resolves the host's own copy from DSH_INSTALL_DIR), ` +
      `install @deepseek-ai/dsh-mcp-client >= ${MIN_HOST} in this package, ` +
      `or set DSH_MCP_CLIENT_PATH to its directory.`,
  );
}

/** Which copy was loaded, for diagnostics. */
export function loadedMcpClient() {
  return { ...loaded };
}
