// The dsh plugin entry point.
//
// This is a real plugin, not a patch that spawns a binary: dsh imports this
// module by package name, so nothing has to be on PATH. Every path is resolved
// here, at load time, from this file's own location plus ~/.dsh/sw-cad.json.
//
// Two things happen in apply():
//   1. make sure the pinned upstream servers are installed (installing them
//      here, once, if they are not), and throw with an actionable message when
//      that is impossible;
//   2. register the two MCP clients with absolute paths.
//
// Registering only after the check is what keeps a missing upstream from
// turning into a silent no-tool session.
import { spawnSync } from "node:child_process";
import path from "node:path";

import { loadMcpClient } from "./mcp-client.mjs";
import { PKG, PKG_ROOT, exists, missingPieces, pythonForDeliver, resolveLayout } from "./paths.mjs";

// The running host's client, not whatever copy sits in this checkout's
// node_modules: see lib/mcp-client.mjs.
const McpClient = await loadMcpClient();

export const name = "dsh-sw-cad";
// Wait for the same services the MCP client needs.
export const inject = McpClient.inject;

const LOG_PREFIX = "[dsh-sw-cad]";

function say(msg) {
  process.stderr.write(`${LOG_PREFIX} ${msg}\n`);
}

function powershell() {
  const ps = path.join(
    process.env.SystemRoot || "C:\\Windows",
    "System32",
    "WindowsPowerShell",
    "v1.0",
    "powershell.exe",
  );
  return exists(ps) ? ps : "powershell";
}

function installerArgs(layout) {
  return [
    "-NoProfile",
    "-ExecutionPolicy", "Bypass",
    "-File", path.join(PKG_ROOT, "bootstrap.ps1"),
    "-BaseDir", layout.baseDir,
    "-WorkDir", layout.workDir,
    "-Python", layout.python,
    "-NoDshPatch",
    "-SkipCodex",
  ];
}

function installPinned(layout) {
  if (process.platform !== "win32") {
    throw new Error(
      `${LOG_PREFIX} this bundle only runs on Windows (AutoCAD and SolidWorks are COM servers).`,
    );
  }
  const script = path.join(PKG_ROOT, "bootstrap.ps1");
  if (!exists(script)) {
    throw new Error(`${LOG_PREFIX} bootstrap.ps1 is missing from the package at ${script}`);
  }
  say("upstream servers are not installed yet; installing the pinned versions now.");
  say("this runs once and takes a few minutes.");
  const res = spawnSync(powershell(), installerArgs(layout), { stdio: "inherit" });
  if (res.error) {
    throw new Error(`${LOG_PREFIX} could not run the installer: ${res.error.message}`);
  }
  if (res.status !== 0) {
    throw new Error(
      `${LOG_PREFIX} installing the upstream servers failed (exit ${res.status}).\n` +
        `Re-run it by hand to see the full output:\n  node "${path.join(PKG_ROOT, "bin", "dsh-sw-cad.mjs")}" install`,
    );
  }
}

// Ask the registry whether the two COM servers are registered. This is the
// authoritative check: without a ProgID, COM automation cannot start the
// application wherever its files live. It does not launch either application.
function detectCad(python) {
  const script = path.join(PKG_ROOT, "lib", "probe.py");
  if (!exists(script)) return null;
  let res;
  try {
    // This runs inside apply(), so it sits on dsh's startup path. Reading the
    // registry takes milliseconds; the budget is only for a cold interpreter.
    // A probe that hangs must not hold the session for 20s.
    res = spawnSync(python, [script], { encoding: "utf8", timeout: 6000 });
  } catch {
    return null;
  }
  if (res.status !== 0 || !res.stdout) return null;
  try {
    return JSON.parse(res.stdout.trim().split("\n").pop());
  } catch {
    return null;
  }
}

function listEnv(name) {
  return (process.env[name] || "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
}

function chooseTargets(layout) {
  const disabled = listEnv("SW_CAD_DISABLE");
  // SW_CAD_ASSUME forces a side on when the registry probe cannot see it — for
  // a machine where the ProgID lookup is blocked, and for tests that must not
  // depend on what is installed on the host.
  const assumed = listEnv("SW_CAD_ASSUME");
  const present = detectCad(pythonForDeliver(layout));
  const out = [];
  for (const name of ["autocad", "solidworks"]) {
    if (disabled.includes(name)) {
      say(`${name}: skipped, listed in SW_CAD_DISABLE`);
      continue;
    }
    const detected = present && present[name];
    if (!detected && !assumed.includes(name)) {
      say(`${name}: no COM server registered on this machine, not registering it`);
      continue;
    }
    if (!detected) say(`${name}: forced on by SW_CAD_ASSUME`);
    out.push(name);
  }
  if (out.length === 0) {
    // Not an error: `deliver` reads files and never starts a CAD application, so
    // a machine with neither application still has a working half of this
    // bundle. Throwing here used to fail the whole plugin load and take that
    // away — say so and register nothing instead.
    say(
      "neither AutoCAD nor SolidWorks is registered on this machine: no MCP row will be registered. " +
        `"dsh-sw-cad deliver" still works. Set SW_CAD_ASSUME=autocad,solidworks if the registry probe is wrong.`,
    );
  }
  return out;
}

function ensureUpstream(layout) {
  let missing = missingPieces(layout, "all");
  if (missing.length === 0) return;

  if (process.env.SW_CAD_NO_AUTO_INSTALL === "1") {
    throw new Error(
      `${LOG_PREFIX} upstream missing (${missing.join(", ")}) and SW_CAD_NO_AUTO_INSTALL=1 is set, ` +
        `so nothing was installed. Unset it, or run:\n` +
        `  node "${path.join(PKG_ROOT, "bin", "dsh-sw-cad.mjs")}" install`,
    );
  }

  installPinned(layout);

  missing = missingPieces(layout, "all");
  if (missing.length > 0) {
    throw new Error(
      `${LOG_PREFIX} still missing after install: ${missing.join(", ")}\n` +
        `Run "node "${path.join(PKG_ROOT, "bin", "dsh-sw-cad.mjs")}" doctor" for a per-item report.`,
    );
  }
}

function autocadConfig(layout) {
  return {
    serverName: "autocad",
    transport: "stdio",
    command: layout.acadExe,
    args: [],
    env: {
      AUTOCAD_MCP_BACKEND: "auto",
      TOOL_PROFILE: "full",
      TOOL_PACKS: "all",
      DISCOVERY_MODE: "search",
      ALLOWED_PATHS: layout.workDir,
    },
    toolCallTimeoutMs: 180000,
    // A server that cannot start should say so, not retry in silence.
    failOnStartupError: true,
    reconnect: { enabled: true, initialDelayMs: 500, maxDelayMs: 30000, maxAttempts: 10 },
  };
}

function solidworksConfig(layout) {
  // Upstream has had its own on-demand discovery since 2026-10-29: with
  // SW_MCP_DISCOVERY=search, tools/list exposes sw_search_tools,
  // sw_describe_tool and sw_call_tool instead of the 72 named tools. That is
  // what this bundle used to do with a shim of its own; the shim is gone.
  return {
    serverName: "solidworks",
    transport: "stdio",
    command: layout.pySw,
    args: [layout.swServer],
    env: {
      SW_MCP_DISCOVERY: "search",
      SW_AUTO_INSTALL_DEPENDENCIES: "off",
    },
    toolCallTimeoutMs: 300000,
    failOnStartupError: true,
    reconnect: { enabled: true, initialDelayMs: 500, maxDelayMs: 30000, maxAttempts: 10 },
  };
}

export function apply(ctx) {
  const layout = resolveLayout();

  if (PKG.os && !PKG.os.includes(process.platform)) {
    throw new Error(`${LOG_PREFIX} this bundle only runs on ${PKG.os.join(", ")}.`);
  }

  // Probe first, install second. On a machine with neither application there is
  // nothing to drive, so installing the upstream servers would be wasted work —
  // and on a first load that work is a multi-minute bootstrap on dsh's startup
  // path. The order also keeps the throw in ensureUpstream meaningful: once a
  // side is known to exist, a missing upstream really is an error.
  const targets = chooseTargets(layout);
  if (targets.length === 0) {
    say("nothing to register; this session runs without CAD tools");
    return;
  }

  ensureUpstream(layout);

  const configs = {
    autocad: autocadConfig(layout),
    solidworks: solidworksConfig(layout),
  };
  for (const name of targets) {
    ctx.plugin(McpClient, configs[name]);
  }

  say(
    `registered ${targets.join(" + ")} (base ${layout.baseDir}, upstream pinned in lib/upstream.json)`,
  );
}
