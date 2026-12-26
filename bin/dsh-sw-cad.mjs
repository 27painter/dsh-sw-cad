#!/usr/bin/env node
// dsh-sw-cad -- one entry point for the two MCP servers this bundle installs.
//
//   dsh-sw-cad serve autocad       stdio MCP server for AutoCAD (used by dsh)
//   dsh-sw-cad serve solidworks    stdio MCP server for SolidWorks, behind the
//                                  upstream discovery
//   dsh-sw-cad install             install the two upstream servers (idempotent)
//   dsh-sw-cad doctor              report what is present or missing, change nothing
//   dsh-sw-cad where               print the resolved paths
//
// `serve` is what the cordis patch calls. It resolves paths from this package's
// own location plus ~/.dsh/sw-cad.json, so the patch itself carries no absolute
// path and the same bundle works on any machine.
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

import {
  CONFIG_FILE,
  PKG,
  PKG_ROOT,
  exists,
  missingPieces,
  pythonForDeliver,
  readConfig,
  readSkillPin,
  resolveLayout,
  writeConfig,
} from "../lib/paths.mjs";

const PINS = JSON.parse(fs.readFileSync(path.join(PKG_ROOT, "lib", "upstream.json"), "utf8"));

function deliverPinSpec() {
  const pin = PINS.cadDeliver;
  return pin.extras
    ? `${pin.package}[${pin.extras}]==${pin.version}`
    : `${pin.package}==${pin.version}`;
}

const HELP = `dsh-sw-cad ${PKG.version}

  serve <autocad|solidworks>   run one MCP server over stdio (called by dsh)
  install [--base <dir>] [--work <dir>] [--python <exe>] [--force] [--with-dsh-patch] [--skip-codex]
                               install the upstream AutoCAD MCP and SolidWorks
                               skill; only the missing parts are touched
  doctor [--plugin] [--host <codex|antigravity|dsh>] [--soft]
                               report present/missing pieces, change nothing
  deliver <dir|file>... [--require drawing,pdf] [--profile normal|half] [--out delivery.json] [--json] [--quiet]
                               check what a job produced and write delivery.json;
                               profile precedence: --profile > .dsh-sw-cad-mode > ~/.dsh/sw-cad.json > normal;
                               exit 0 it holds up, 1 it does not, 2 could not judge
                               (2 means a reader was missing - never a pass)
  mode [normal|half]           show (with source & timestamp) or set the global
                               default delivery profile saved in ~/.dsh/sw-cad.json
  where                        print the resolved paths
  version                      print the version

Environment:
  SW_CAD_BASE               base directory (default: first of D:/E:/F: then ~)
  SW_CAD_NO_AUTO_INSTALL    set to 1 to stop "serve" from installing on demand
  SW_CAD_ASSUME             comma-separated CAD sides (autocad,solidworks) to force on
  SW_CAD_DISABLE            comma-separated CAD sides to skip in dsh plugin
  DSH_SW_CAD_PYTHON         override Python interpreter used by tests/scripts
  DSH_SW_CAD_DWG_CONVERTER  command template ({in}/{out}) for DWG -> DXF conversion
  DSH_SW_CAD_HOST           doctor host label override (codex|antigravity|dsh)
  DSH_HOME                  override ~/.dsh directory (stores sw-cad.json)
`;

function log(msg) {
  process.stderr.write(`[dsh-sw-cad] ${msg}\n`);
}

function die(msg, code = 1) {
  log(msg);
  process.exit(code);
}

function powershell() {
  // Prefer the built-in Windows PowerShell; fall back to pwsh on PATH.
  const ps = path.join(process.env.SystemRoot || "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
  return exists(ps) ? ps : "powershell";
}

function runInstaller(layout, { check, force, dshPatch = false, skipCodex = false }) {
  const script = path.join(PKG_ROOT, "bootstrap.ps1");
  if (!exists(script)) die(`bootstrap.ps1 is missing from the package at ${script}`);
  const args = [
    "-NoProfile",
    "-ExecutionPolicy", "Bypass",
    "-File", script,
    "-BaseDir", layout.baseDir,
    "-WorkDir", layout.workDir,
    "-Python", layout.python,
    "-AutocadVersion", PINS.autocadMcp.version,
    "-SkillRef", PINS.solidworksSkill.commit,
    "-DeliverVersion", PINS.cadDeliver.version,
  ];
  if (PINS.solidworksSkill.zipSha256) {
    args.push("-SkillZipSha256", PINS.solidworksSkill.zipSha256);
  }
  if (check) args.push("-Check");
  if (force) args.push("-Force");
  if (skipCodex) args.push("-SkipCodex");
  // The bundle patch registers the two servers for dsh, so the installer only
  // writes ~/.dsh/cordis.patch.yml when the user explicitly asks for it.
  if (!dshPatch) args.push("-NoDshPatch");
  return spawnSync(powershell(), args, { stdio: "inherit" });
}

// ---------------------------------------------------------------- commands

function cmdServe(target) {
  if (target !== "autocad" && target !== "solidworks") {
    die(`serve needs a target: autocad or solidworks (got ${target || "nothing"})`);
  }
  const layout = resolveLayout();
  const missing = missingPieces(layout, target);

  if (missing.length && process.env.SW_CAD_NO_AUTO_INSTALL !== "1") {
    log(`${target} needs ${missing.length} missing piece(s); installing them once.`);
    log("set SW_CAD_NO_AUTO_INSTALL=1 to disable this.");
    const res = runInstaller(layout, {
      check: false,
      force: false,
      dshPatch: false,
      skipCodex: true,
    });
    if (res.status !== 0) {
      log("install failed; the server will not start.");
      log(`run "dsh-sw-cad install" by hand to see the full output.`);
      process.exit(1);
    }
    const still = missingPieces(layout, target);
    if (still.length) {
      log(`still missing after install: ${still.join(", ")}`);
      process.exit(1);
    }
  } else if (missing.length) {
    log(`cannot start ${target}, missing: ${missing.join(", ")}`);
    log(`run "dsh-sw-cad install" first.`);
    process.exit(1);
  }

  if (target === "autocad") {
    serveAutocad(layout);
  } else {
    serveSolidworks(layout);
  }
}

function serveAutocad(layout) {
  const env = {
    ...process.env,
    AUTOCAD_MCP_BACKEND: "auto",
    TOOL_PROFILE: "full",
    TOOL_PACKS: "all",
    DISCOVERY_MODE: "search",
    ALLOWED_PATHS: layout.workDir,
    PYTHONUTF8: "1",
    PYTHONIOENCODING: "utf-8",
    NO_COLOR: "1",
  };
  relay(spawn(layout.acadExe, [], { env, stdio: "inherit" }), "autocad");
}

function serveSolidworks(layout) {
  if (!exists(layout.swServer)) die(`SolidWorks server missing: ${layout.swServer}`);
  // Upstream does its own discovery now; no shim in between.
  const env = {
    ...process.env,
    SW_MCP_DISCOVERY: "search",
    SW_AUTO_INSTALL_DEPENDENCIES: "off",
    PYTHONUTF8: "1",
    PYTHONIOENCODING: "utf-8",
    NO_COLOR: "1",
  };
  relay(spawn(layout.pySw, [layout.swServer], { env, stdio: "inherit" }), "solidworks");
}

function relay(child, name) {
  child.on("error", (err) => die(`${name} failed to start: ${err.message}`));
  child.on("exit", (code, signal) => {
    if (signal) log(`${name} exited on ${signal}`);
    process.exit(code ?? 1);
  });
  for (const sig of ["SIGINT", "SIGTERM"]) {
    process.on(sig, () => {
      try {
        child.kill(sig);
      } catch {}
    });
  }
}

function cmdInstall(argv) {
  const layout = resolveLayout(parseFlags(argv));
  log(`base ${layout.baseDir}`);
  log(`work ${layout.workDir}`);
  const res = runInstaller(layout, {
    check: false,
    force: argv.includes("--force"),
    dshPatch: argv.includes("--with-dsh-patch"),
    skipCodex: argv.includes("--skip-codex"),
  });
  if (res.status !== 0) {
    die(`installer exited with ${res.status}; see the output above.`);
  }
  // Merge, do not replace: `mode half` lives in the same file, and a plain
  // overwrite here silently reset the delivery profile back to the default the
  // next time anyone ran `install`.
  writeConfig({
    ...(readConfig() || {}),
    baseDir: layout.baseDir,
    workDir: layout.workDir,
    python: layout.python,
    installedAt: new Date().toISOString(),
    version: PKG.version,
  });
  log(`wrote ${CONFIG_FILE}`);
  log("done. dsh picks the servers up from the bundle patch (dsh plugin add).");
  log("installed without `dsh plugin add`? rerun with --with-dsh-patch.");
}

function resolveHost(argv, env = process.env) {
  let rawHost = "";
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--host" && i + 1 < argv.length) {
      rawHost = argv[++i];
    } else if (a.startsWith("--host=")) {
      rawHost = a.slice("--host=".length);
    }
  }
  const host = (rawHost || env.DSH_SW_CAD_HOST || "").trim().toLowerCase();
  if (host === "antigravity") {
    return { host: "antigravity", label: "Antigravity plugin", pluginMode: true };
  }
  if (host === "codex") {
    return { host: "codex", label: "Codex plugin", pluginMode: true };
  }
  if (host === "dsh") {
    return { host: "dsh", label: "manual / dsh", pluginMode: false };
  }
  if (argv.includes("--plugin") || env.DSH_SW_CAD_CODEX_PLUGIN === "1") {
    return { host: "codex", label: "Codex plugin", pluginMode: true };
  }
  return { host: "dsh", label: "manual / dsh", pluginMode: false };
}

function cmdDoctor(argv) {
  const layout = resolveLayout();
  const { label: hostLabel, pluginMode } = resolveHost(argv);
  const soft = argv.includes("--soft");
  log(`package  ${PKG_ROOT} (v${PKG.version})`);
  log(`install  ${hostLabel}`);
  log(
    `pinned   autocad-mcp-pro ${PINS.autocadMcp.version}, solidworks skill ${PINS.solidworksSkill.commit.slice(0, 12)}, cad-deliver-mcp ${PINS.cadDeliver.version}`,
  );

  // Which sides actually have a CAD application to drive. Only these get
  // registered; a side with no COM server registered is skipped on purpose.
  const probe = path.join(PKG_ROOT, "lib", "probe.py");
  if (exists(probe)) {
    const py = pythonForDeliver(layout);
    const r = spawnSync(py, [probe], { encoding: "utf8", timeout: 20000 });
    let cad = null;
    try {
      cad = JSON.parse(r.stdout.trim().split("\n").pop());
    } catch {}
    if (cad) {
      log(`cad apps  autocad: ${cad.autocad ? "registered" : "not found"}, solidworks: ${cad.solidworks ? "registered" : "not found"}`);
      if (!cad.autocad && !cad.solidworks) {
        log(`          neither is installed; the plugin will not register any MCP row`);
      }
    } else {
      log(`cad apps  probe failed`);
    }
  }
  const deliverPy = pythonForDeliver(layout);
  const deliverPin = PINS.cadDeliver.version;
  const deliverSpec = deliverPinSpec();
  const dr = spawnSync(
    deliverPy,
    ["-c", "import cad_deliver; print(cad_deliver.__version__)"],
    { encoding: "utf8", timeout: 10000 },
  );
  let deliverMismatch = false;
  if (dr.status === 0) {
    const installed = (dr.stdout || "").trim();
    if (installed === deliverPin) {
      log(`cad-deliver v${installed} (pinned)`);
    } else {
      deliverMismatch = true;
      log(
        `WARN cad-deliver v${installed || "(unknown)"} != pinned v${deliverPin}; fix: ${deliverPy} -m pip install "${deliverSpec}"`,
      );
    }
  } else {
    deliverMismatch = true;
    log(
      `MISSING cad-deliver (pinned v${deliverPin}); fix: ${deliverPy} -m pip install "${deliverSpec}"`,
    );
  }
  const expectedCommit = PINS.solidworksSkill.commit;
  const shortExpected = expectedCommit.slice(0, 12);
  let skillMismatch = false;
  if (!exists(layout.swServer) || !exists(path.join(layout.skillDir, "SKILL.md"))) {
    skillMismatch = true;
    log(`MISSING sw-skill (pinned ${shortExpected}); fix: dsh-sw-cad install`);
  } else {
    const skillPin = readSkillPin(layout);
    if (skillPin && skillPin.commit === expectedCommit) {
      log(`sw-skill ${shortExpected} (pinned)`);
    } else if (skillPin && skillPin.commit) {
      skillMismatch = true;
      log(
        `WARN sw-skill ${String(skillPin.commit).slice(0, 12)} != pinned ${shortExpected}; fix: dsh-sw-cad install --force`,
      );
    } else if (exists(path.join(layout.skillDir, ".git"))) {
      const gr = spawnSync("git", ["-C", layout.skillDir, "rev-parse", "HEAD"], {
        encoding: "utf8",
        timeout: 5000,
      });
      const head = (gr.stdout || "").trim();
      if (gr.status === 0 && head === expectedCommit) {
        log(`sw-skill ${shortExpected} (pinned, git)`);
      } else {
        skillMismatch = true;
        log(
          `WARN sw-skill ${head.slice(0, 12) || "unknown"} != pinned ${shortExpected}; fix: dsh-sw-cad install --force`,
        );
      }
    } else {
      skillMismatch = true;
      log(
        `WARN sw-skill unverified (no .pin.json, pinned ${shortExpected}); fix: dsh-sw-cad install`,
      );
    }
  }
  log(`config   ${exists(CONFIG_FILE) ? CONFIG_FILE : "(none yet)"}`);
  const res = runInstaller(layout, { check: true, force: false, skipCodex: pluginMode });
  const ok = res.status === 0 && !deliverMismatch && !skillMismatch;
  if (!ok && soft) {
    log("preflight found missing pieces; the first CAD request will install them.");
  }
  process.exit(ok || soft ? 0 : 1);
}

// The delivery check. Both CAD routes end here: whatever the skills produced,
// this reads it back and decides whether it holds up. It uses
// pythonForDeliver(layout) (venv-solidworks -> venv-autocad -> python) so
// doctor and deliver always pick the same interpreter.
const DIR_MODE_FILE = ".dsh-sw-cad-mode";

function readDirModeFile(filePath) {
  let raw = "";
  try {
    raw = fs.readFileSync(filePath, "utf8").replace(/^\uFEFF/, "");
  } catch (err) {
    die(`could not read ${filePath}: ${err.message}`);
  }
  const trimmed = raw.trim();
  if (trimmed !== "normal" && trimmed !== "half") {
    die(`invalid delivery mode in ${filePath}: expected "normal" or "half" (got ${JSON.stringify(trimmed)})`);
  }
  return trimmed;
}

function resolveDeliverProfile(argv) {
  const targets = [];
  let hasProfileFlag = false;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--profile") {
      hasProfileFlag = true;
      i++;
    } else if (a.startsWith("--profile=")) {
      hasProfileFlag = true;
    } else if (a === "--out" || a === "--require") {
      i++;
    } else if (a.startsWith("--out=") || a.startsWith("--require=")) {
      continue;
    } else if (a === "--json" || a === "--quiet" || a === "-h" || a === "--help") {
      continue;
    } else if (a.startsWith("-")) {
      continue;
    } else {
      targets.push(a);
    }
  }
  if (hasProfileFlag) {
    return { profile: null, source: "flag", inject: false };
  }
  const seenModeFiles = new Set();
  const foundModes = [];
  for (const target of targets) {
    if (!exists(target)) continue;
    let dir;
    try {
      const abs = path.resolve(target);
      dir = fs.statSync(abs).isDirectory() ? abs : path.dirname(abs);
    } catch {
      continue;
    }
    const modePath = path.join(dir, DIR_MODE_FILE);
    if (!exists(modePath) || seenModeFiles.has(modePath)) continue;
    seenModeFiles.add(modePath);
    foundModes.push({ modePath, value: readDirModeFile(modePath) });
  }
  if (foundModes.length > 0) {
    const first = foundModes[0].value;
    const conflict = foundModes.find((m) => m.value !== first);
    if (conflict) {
      die(
        `conflicting ${DIR_MODE_FILE} values across targets: ${foundModes[0].modePath}=${first}, ${conflict.modePath}=${conflict.value}`,
      );
    }
    return { profile: first, source: "dir", inject: true };
  }
  const saved = (readConfig() || {}).profile;
  if (saved === "half" || saved === "normal") {
    return { profile: saved, source: "config", inject: true };
  }
  return { profile: "normal", source: "default", inject: false };
}

function resolveOutPath(argv) {
  let raw = "delivery.json";
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--out" && i + 1 < argv.length) {
      raw = argv[++i];
    } else if (a.startsWith("--out=")) {
      raw = a.slice("--out=".length);
    }
  }
  return path.isAbsolute(raw) ? raw : path.resolve(process.cwd(), raw);
}

function patchReportProfileSource(absOut, profileSource) {
  if (!exists(absOut)) return null;
  let report;
  try {
    report = JSON.parse(fs.readFileSync(absOut, "utf8"));
  } catch {
    return null;
  }
  if (!report || typeof report !== "object" || Array.isArray(report) || typeof report.verdict !== "string") {
    return null;
  }
  report.profile_source = profileSource;
  fs.writeFileSync(absOut, JSON.stringify(report, null, 2) + "\n", "utf8");
  return report;
}

function cmdDeliver(argv) {
  const script = path.join(PKG_ROOT, "lib", "deliver.py");
  if (!exists(script)) die(`deliver.py is missing from the package at ${script}`);
  const layout = resolveLayout();
  const python = pythonForDeliver(layout);
  if (argv.includes("-h") || argv.includes("--help")) {
    const helpRes = spawnSync(python, [script, ...argv], { stdio: "inherit" });
    if (helpRes.error) die(`could not run ${python}: ${helpRes.error.message}`);
    process.exit(helpRes.status === null ? 1 : helpRes.status);
  }
  // Precedence: --profile > <target-dir>/.dsh-sw-cad-mode > ~/.dsh/sw-cad.json > normal.
  const { profile, source, inject } = resolveDeliverProfile(argv);
  const wantJson = argv.includes("--json");
  const args = wantJson ? argv.filter((a) => a !== "--json") : [...argv];
  if (inject) args.push("--profile", profile);
  const absOut = resolveOutPath(argv);
  const res = spawnSync(python, [script, ...args], { stdio: "inherit" });
  if (res.error) die(`could not run ${python}: ${res.error.message}`);
  if (res.status === 0 || res.status === 1 || res.status === 2) {
    const patched = patchReportProfileSource(absOut, source);
    if (wantJson && patched) {
      process.stdout.write(JSON.stringify(patched, null, 2) + "\n");
    }
  }
  process.exit(res.status === null ? 1 : res.status);
}

function cmdMode(argv) {
  const wanted = argv[0];
  const cfg = readConfig() || {};
  if (!wanted) {
    const cwdModeFile = path.join(process.cwd(), DIR_MODE_FILE);
    if (exists(cwdModeFile)) {
      const dirMode = readDirModeFile(cwdModeFile);
      console.log(`${dirMode} (source: dir, ${cwdModeFile})`);
      return;
    }
    if (cfg.profile === "half" || cfg.profile === "normal") {
      const suffix = cfg.profileSetAt ? `, set ${cfg.profileSetAt}` : "";
      console.log(`${cfg.profile} (source: config${suffix})`);
      return;
    }
    console.log("normal (source: default)");
    return;
  }
  if (wanted !== "normal" && wanted !== "half") {
    die(`mode takes "normal" or "half" (got ${wanted})`);
  }
  const profileSetAt = new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
  writeConfig({ ...cfg, profile: wanted, profileSetAt });
  log(`delivery profile: ${wanted} (source: config, set ${profileSetAt})`);
  if (wanted === "half") {
    log(
      `values on the drawing must come from the standards table shipped with cad-deliver-mcp (${PINS.cadDeliver.version}); 审签 and 尺寸链闭合 are still not checked`,
    );
  }
}

function cmdWhere() {
  const layout = resolveLayout();
  const rows = {
    baseDir: layout.baseDir,
    workDir: layout.workDir,
    "autocad exe": layout.acadExe,
    "solidworks python": layout.pySw,
    "solidworks server": layout.swServer,
  };
  for (const [k, v] of Object.entries(rows)) {
    console.log(`${exists(v) ? "ok  " : "--  "} ${k.padEnd(18)} ${v}`);
  }
}

function parseFlags(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--base") out.baseDir = argv[++i];
    else if (a === "--work") out.workDir = argv[++i];
    else if (a === "--python") out.python = argv[++i];
  }
  return out;
}

// ---------------------------------------------------------------- dispatch

const [cmd, ...rest] = process.argv.slice(2);
switch (cmd) {
  case "serve":
    cmdServe(rest[0]);
    break;
  case "install":
    cmdInstall(rest);
    break;
  case "doctor":
    cmdDoctor(rest);
    break;
  case "deliver":
    cmdDeliver(rest);
    break;
  case "mode":
    cmdMode(rest);
    break;
  case "where":
    cmdWhere();
    break;
  case "version":
  case "--version":
  case "-v":
    console.log(PKG.version);
    break;
  case undefined:
  case "help":
  case "--help":
  case "-h":
    process.stdout.write(HELP);
    break;
  default:
    die(`unknown command: ${cmd}\n\n${HELP}`);
}
