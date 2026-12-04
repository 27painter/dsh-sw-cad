// Resolve every path this package needs at runtime, from the package's own
// location plus a small JSON file under ~/.dsh. Nothing here is hardcoded to a
// particular machine: the defaults only pick a drive that exists.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const PKG_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const PKG = JSON.parse(fs.readFileSync(path.join(PKG_ROOT, "package.json"), "utf8"));

export const DSH_HOME = process.env.DSH_HOME || path.join(os.homedir(), ".dsh");
export const CONFIG_FILE = path.join(DSH_HOME, "sw-cad.json");

export function defaultBaseDir({
  existsSync = fs.existsSync,
  homedir = os.homedir,
  platform = process.platform,
} = {}) {
  // D: first because that is where the kit has always put its runtime, then any
  // non-system drive, then the home directory.
  if (process.env.SW_CAD_BASE) return process.env.SW_CAD_BASE;
  if (platform === "win32") {
    for (const drive of ["D:", "E:", "F:"]) {
      try {
        if (existsSync(drive + "\\")) return path.join(drive + "\\", "cad-agents");
      } catch {}
    }
  }
  return path.join(homedir(), "cad-agents");
}

export function defaultWorkDir({
  existsSync = fs.existsSync,
  homedir = os.homedir,
  platform = process.platform,
} = {}) {
  if (platform === "win32") {
    for (const drive of ["D:", "E:", "F:"]) {
      try {
        if (existsSync(drive + "\\")) return path.join(drive + "\\", "AutoCad");
      } catch {}
    }
  }
  return path.join(homedir(), "AutoCad");
}

export function readConfig() {
  try {
    return JSON.parse(fs.readFileSync(CONFIG_FILE, "utf8"));
  } catch {
    return null;
  }
}

export function writeConfig(cfg) {
  fs.mkdirSync(path.dirname(CONFIG_FILE), { recursive: true });
  fs.writeFileSync(CONFIG_FILE, JSON.stringify(cfg, null, 2) + "\n", "utf8");
}

export function resolveLayout(overrides = {}) {
  const cfg = readConfig() || {};
  const baseDir = path.resolve(
    overrides.baseDir || process.env.SW_CAD_BASE || cfg.baseDir || defaultBaseDir(),
  );
  const workDir = path.resolve(overrides.workDir || cfg.workDir || defaultWorkDir());
  const exe = process.platform === "win32" ? ".exe" : "";
  const layout = {
    baseDir,
    workDir,
    venvAcad: path.join(baseDir, "venv-autocad"),
    venvSw: path.join(baseDir, "venv-solidworks"),
    skillsDir: path.join(baseDir, "dsh-skills"),
    skillDir: path.join(baseDir, "dsh-skills", "solidworks-automation"),
    python: cfg.python || overrides.python || "python",
  };
  layout.pyAcad = path.join(layout.venvAcad, "Scripts", "python" + exe);
  layout.acadExe = path.join(layout.venvAcad, "Scripts", "autocad-mcp" + exe);
  layout.pySw = path.join(layout.venvSw, "Scripts", "python" + exe);
  layout.swServer = path.join(layout.skillDir, "mcp-server", "server.py");
  layout.skillPin = path.join(layout.skillDir, ".pin.json");
  layout.acadSkill = path.join(PKG_ROOT, "skills", "autocad-mcp-pro", "SKILL.md");
  return layout;
}

export function pythonForDeliver(layout) {
  for (const candidate of [layout.pySw, layout.pyAcad, layout.python]) {
    if (candidate && exists(candidate)) return candidate;
  }
  if (layout.python && !path.isAbsolute(layout.python)) return layout.python;
  return "python";
}

export function readSkillPin(layout) {
  if (!layout.skillPin || !exists(layout.skillPin)) return null;
  try {
    const raw = fs.readFileSync(layout.skillPin, "utf8").replace(/^\uFEFF/, "");
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
}

export function exists(p) {
  try {
    return fs.existsSync(p);
  } catch {
    return false;
  }
}

// What is missing before either server can start.
export function missingPieces(layout, target) {
  const missing = [];
  if (target === "autocad" || target === "all") {
    if (!exists(layout.acadExe)) missing.push(layout.acadExe);
  }
  if (target === "solidworks" || target === "all") {
    if (!exists(layout.pySw)) missing.push(layout.pySw);
    if (!exists(layout.swServer)) missing.push(layout.swServer);
  }
  return missing;
}
