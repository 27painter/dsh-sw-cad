// Static and isolated-layout checks for upstream pins, third-party notices,
// packaging completeness, CI test coverage, workDir fallback, and
// doctor/deliver interpreter parity.
import assert from "node:assert";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  defaultWorkDir,
  pythonForDeliver,
  readSkillPin,
  resolveLayout,
} from "../lib/paths.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, "..");
const cli = path.join(root, "bin", "dsh-sw-cad.mjs");

function readText(relativePath) {
  return fs.readFileSync(path.join(root, relativePath), "utf8");
}

function readJson(relativePath) {
  return JSON.parse(readText(relativePath));
}

function parsePsDefault(psText, paramName) {
  const paramMatch = psText.match(/param\s*\(([\s\S]*?)\r?\n\)/i);
  assert.ok(paramMatch, "PowerShell script must contain a param(...) block");
  const re = new RegExp(`\\$${paramName}\\s*=\\s*"([^"]*)"`, "i");
  const m = paramMatch[1].match(re);
  assert.ok(m, `param $${paramName} default not found`);
  return m[1];
}

export function assertPinsAligned(upstreamObj, installText, bootstrapText) {
  const expected = {
    AutocadVersion: upstreamObj.autocadMcp.version,
    SkillRef: upstreamObj.solidworksSkill.commit,
    SkillZipSha256: upstreamObj.solidworksSkill.zipSha256,
    DeliverVersion: upstreamObj.cadDeliver.version,
  };
  for (const [label, text] of [
    ["install.ps1", installText],
    ["bootstrap.ps1", bootstrapText],
  ]) {
    for (const [paramName, want] of Object.entries(expected)) {
      const got = parsePsDefault(text, paramName);
      assert.equal(
        got,
        want,
        `${label} default $${paramName}=${got} != lib/upstream.json (${want})`,
      );
    }
  }
}

function findPythonExe() {
  for (const cand of [process.env.DSH_SW_CAD_PYTHON, process.env.PYTHON, "python", "py"].filter(Boolean)) {
    const res = spawnSync(
      cand,
      ["-c", "import sys; print(sys.version_info[0]); print(sys.executable)"],
      { encoding: "utf8" },
    );
    if (res.status === 0) {
      const lines = res.stdout.trim().split(/\r?\n/);
      if (lines[0] === "3" && lines[1]) return lines[1].trim();
    }
  }
  return null;
}

// --- 1. P0-1 & P1-5: THIRD-PARTY-NOTICES.md and npm package files ----------
const pkg = readJson("package.json");
for (const docFile of ["SECURITY.md", "THIRD-PARTY-NOTICES.md"]) {
  assert.ok(pkg.files.includes(docFile), `package.json files must include ${docFile}`);
  assert.ok(fs.existsSync(path.join(root, docFile)), `missing ${docFile}`);
}

const notices = readText("THIRD-PARTY-NOTICES.md");
assert.doesNotMatch(
  notices,
  /nxsrc|dsh-nx|nxopen-journal|NX_MCP/,
  "THIRD-PARTY-NOTICES.md must not contain dsh-nx leftovers",
);
assert.match(notices, /cad-deliver-mcp/, "THIRD-PARTY-NOTICES.md must list cad-deliver-mcp");
// Derived from the pin: a bump cannot leave the notice stale, and cannot turn this red by design.
const noticesPin = readJson("lib/upstream.json").cadDeliver.version.replace(/\./g, "\\.");
assert.match(
  notices,
  new RegExp(noticesPin),
  "THIRD-PARTY-NOTICES.md must state pinned cad-deliver-mcp version",
);
assert.match(notices, /patches\//, "THIRD-PARTY-NOTICES.md must reference patches/");

// --- 2. P0-3 & P2-14: install.ps1 installs cad-deliver-mcp, .pin.json, SHA-256 ---
const installText = readText("install.ps1");
const bootstrapText = readText("bootstrap.ps1");
assert.match(installText, /cad-deliver-mcp/, "install.ps1 must handle cad-deliver-mcp");
assert.match(installText, /\$DeliverSpec/, "install.ps1 must install $DeliverSpec");
assert.match(installText, /\.pin\.json/, "install.ps1 must write .pin.json for sw-skill");
const hashCheckIdx = installText.indexOf("Get-FileHash");
const expandIdx = installText.indexOf("Expand-Archive");
assert.ok(hashCheckIdx > 0 && expandIdx > hashCheckIdx, "install.ps1 must verify SHA-256 before Expand-Archive");
assert.match(installText, /-Algorithm SHA256/, "install.ps1 must verify SHA256 hash");

// --- 2b. P2-9, P2-10, P2-11, P2-12 static checks ---------------------------
const indexJs = readText("lib/index.js");
const cliJs = readText("bin/dsh-sw-cad.mjs");
assert.match(indexJs, /"-SkipCodex"/, "dsh plugin auto-install must pass -SkipCodex");
assert.match(cliJs, /function cmdServe[\s\S]*?skipCodex:\s*true/, "serve auto-install must skip Codex mutations");

assert.ok(pkg.files.includes("CHANGELOG.md"), "package.json files must include CHANGELOG.md");
const changelog = readText("CHANGELOG.md");
assert.ok(
  changelog.includes(`## [${pkg.version}]`),
  `CHANGELOG.md must document current version ${pkg.version}`,
);
assert.equal(pkg.scripts.preversion, "npm test", "preversion must run npm test");
assert.equal(pkg.scripts.prepublishOnly, "npm test", "prepublishOnly must run npm test");

const readmeEn = readText("README.md");
const readmeZh = readText("README.zh.md");
for (const envVar of [
  "SW_CAD_BASE",
  "SW_CAD_NO_AUTO_INSTALL",
  "SW_CAD_ASSUME",
  "SW_CAD_DISABLE",
  "DSH_SW_CAD_PYTHON",
  "DSH_SW_CAD_DWG_CONVERTER",
  "DSH_HOME",
  "DSH_SW_CAD_HOST",
]) {
  assert.ok(readmeEn.includes(envVar), `README.md missing env var ${envVar}`);
  assert.ok(readmeZh.includes(envVar), `README.zh.md missing env var ${envVar}`);
}

assert.ok(
  readmeZh.includes("## 和标准件插件怎么配合"),
  "README.zh.md missing standard-part plugin coexistence section",
);
assert.ok(
  readmeEn.includes("## Working with third-party standard-part plugins"),
  "README.md missing standard-part plugin coexistence section",
);
const swSkill = readText("skills/solidworks-automation/SKILL.md");
assert.ok(swSkill.includes("外部来源"), "solidworks-automation SKILL.md must prefer external standard-part sources");
assert.ok(swSkill.includes("不要从头画"), "solidworks-automation SKILL.md must instruct not to model standard parts from scratch");
assert.ok(swSkill.includes("model.unchecked"), "solidworks-automation SKILL.md must document model.unchecked boundary");
const deliveryDoc = readText("docs/delivery.md");
assert.ok(deliveryDoc.includes("model.unchecked"), "docs/delivery.md must document model.unchecked for native/standard parts");

const acadSkill = readText("skills/autocad-mcp-pro/SKILL.md");

// --- 2c. Delivery mode boundary consistency (A-batch & B-batch) ------------
for (const token of [
  "必填",
  "可选声明",
  "没有 `full` 档",
  "除 `half` 模式已核",
  ".dsh-sw-cad-mode",
  "profile_source",
  "standards.heat_treatment",
  "standards.surface_treatment",
  "standards.general_tolerance",
]) {
  assert.ok(deliveryDoc.includes(token), `docs/delivery.md missing delivery-mode token: ${token}`);
}
for (const token of [".dsh-sw-cad-mode", "profile_source", "没有 `full` 档", "除 `half` 模式已核"]) {
  assert.ok(readmeZh.includes(token), `README.zh.md missing delivery-mode token: ${token}`);
}
for (const token of [
  ".dsh-sw-cad-mode",
  "profile_source",
  "no `full` profile",
  "except for the values verified against the standards table in `half` mode",
]) {
  assert.ok(readmeEn.includes(token), `README.md missing delivery-mode token: ${token}`);
}
for (const [label, text] of [
  ["skills/autocad-mcp-pro/SKILL.md", acadSkill],
  ["skills/solidworks-automation/SKILL.md", swSkill],
]) {
  for (const token of [".dsh-sw-cad-mode", "没有 `full` 档", "可选声明"]) {
    assert.ok(text.includes(token), `${label} missing delivery-mode token: ${token}`);
  }
  assert.ok(
    !text.includes("也没给材料或公差或表面要求"),
    `${label} must not retain the inverted trigger condition`,
  );
}

assert.match(acadSkill, /1,267 token/, "SKILL.md idle token count must match README (1,267)");
assert.doesNotMatch(acadSkill, /365 token|356 token/, "SKILL.md must not retain stale 365/356 token counts");
const cordisPatch = readText("cordis.patch.yml");
assert.match(cordisPatch, /SW_MCP_DISCOVERY=search/, "cordis.patch.yml must describe upstream discovery");
assert.doesNotMatch(cordisPatch, /discovery shim/i, "cordis.patch.yml must not mention removed shim");
assert.doesNotMatch(readText(".gitignore"), /mcp-shim/, ".gitignore must not retain removed mcp-shim entry");

// --- 3. P1-4: every *.test.mjs is wired into package.json and CI -----------
const testFiles = fs
  .readdirSync(here)
  .filter((name) => name.endsWith(".test.mjs"))
  .sort();
const checkYml = readText(".github/workflows/check.yml");
for (const file of testFiles) {
  assert.ok(pkg.scripts.test.includes(`test/${file}`), `package.json scripts.test missing test/${file}`);
  assert.ok(checkYml.includes(`test/${file}`), `.github/workflows/check.yml missing test/${file}`);
}

// --- 4. P1-6 & P2-14: single-source pin consistency + mutation test --------
const upstream = readJson("lib/upstream.json");
assert.match(upstream.solidworksSkill.zipSha256, /^[0-9a-f]{64}$/, "zipSha256 must be a 64-char lowercase hex digest");
assertPinsAligned(upstream, installText, bootstrapText);

const mutations = [
  () => {
    const u = structuredClone(upstream);
    u.autocadMcp.version = "9.9.9";
    assertPinsAligned(u, installText, bootstrapText);
  },
  () => {
    const u = structuredClone(upstream);
    u.solidworksSkill.commit = "9.9.9";
    assertPinsAligned(u, installText, bootstrapText);
  },
  () => {
    const u = structuredClone(upstream);
    u.solidworksSkill.zipSha256 = "9.9.9";
    assertPinsAligned(u, installText, bootstrapText);
  },
  () => {
    const u = structuredClone(upstream);
    u.cadDeliver.version = "9.9.9";
    assertPinsAligned(u, installText, bootstrapText);
  },
  () => assertPinsAligned(upstream, installText.replace(`$AutocadVersion = "${upstream.autocadMcp.version}"`, '$AutocadVersion = "9.9.9"'), bootstrapText),
  () => assertPinsAligned(upstream, installText.replace(upstream.solidworksSkill.commit, "9.9.9"), bootstrapText),
  () => assertPinsAligned(upstream, installText.replace(upstream.solidworksSkill.zipSha256, "9.9.9"), bootstrapText),
  () => assertPinsAligned(upstream, installText.replace(`$DeliverVersion = "${upstream.cadDeliver.version}"`, '$DeliverVersion = "9.9.9"'), bootstrapText),
  () => assertPinsAligned(upstream, installText, bootstrapText.replace(`$AutocadVersion = "${upstream.autocadMcp.version}"`, '$AutocadVersion = "9.9.9"')),
  () => assertPinsAligned(upstream, installText, bootstrapText.replace(upstream.solidworksSkill.commit, "9.9.9")),
  () => assertPinsAligned(upstream, installText, bootstrapText.replace(upstream.solidworksSkill.zipSha256, "9.9.9")),
  () => assertPinsAligned(upstream, installText, bootstrapText.replace(`$DeliverVersion = "${upstream.cadDeliver.version}"`, '$DeliverVersion = "9.9.9"')),
];
for (const fn of mutations) {
  assert.throws(fn, "mutating any single pin to 9.9.9 must fail alignment check");
}

// --- 5. P1-8: workDir drive fallback on C:-only machines -------------------
assert.equal(
  defaultWorkDir({ existsSync: (p) => p === "D:\\", homedir: () => "C:\\Users\\demo", platform: "win32" }),
  path.join("D:\\", "AutoCad"),
);
assert.equal(
  defaultWorkDir({ existsSync: (p) => p === "E:\\", homedir: () => "C:\\Users\\demo", platform: "win32" }),
  path.join("E:\\", "AutoCad"),
);
assert.equal(
  defaultWorkDir({ existsSync: () => false, homedir: () => "C:\\Users\\demo", platform: "win32" }),
  path.join("C:\\Users\\demo", "AutoCad"),
);

// --- 6. P0-2 & P1-7: pythonForDeliver + AutoCAD-only parity + pin checks ---
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "dsh-sw-cad-pins-"));
try {
  const tmpHome = path.join(tmp, "dsh-home");
  const fakeBase = path.join(tmp, "base");
  fs.mkdirSync(tmpHome, { recursive: true });
  fs.mkdirSync(fakeBase, { recursive: true });

  const layoutEnv = {
    ...process.env,
    SW_CAD_BASE: fakeBase,
    DSH_HOME: tmpHome,
  };

  // Pure layout unit checks for pythonForDeliver: none -> pyAcad -> pySw.
  const prevBase = process.env.SW_CAD_BASE;
  const prevHome = process.env.DSH_HOME;
  process.env.SW_CAD_BASE = fakeBase;
  process.env.DSH_HOME = tmpHome;
  try {
    const emptyLayout = resolveLayout({ baseDir: fakeBase });
    assert.equal(pythonForDeliver(emptyLayout), "python");

    fs.mkdirSync(path.dirname(emptyLayout.pyAcad), { recursive: true });
    fs.writeFileSync(emptyLayout.pyAcad, "");
    assert.equal(pythonForDeliver(emptyLayout), emptyLayout.pyAcad);

    fs.mkdirSync(path.dirname(emptyLayout.pySw), { recursive: true });
    fs.writeFileSync(emptyLayout.pySw, "");
    assert.equal(pythonForDeliver(emptyLayout), emptyLayout.pySw);

    fs.rmSync(emptyLayout.venvAcad, { recursive: true, force: true });
    fs.rmSync(emptyLayout.venvSw, { recursive: true, force: true });
  } finally {
    if (prevBase === undefined) delete process.env.SW_CAD_BASE;
    else process.env.SW_CAD_BASE = prevBase;
    if (prevHome === undefined) delete process.env.DSH_HOME;
    else process.env.DSH_HOME = prevHome;
  }

  // Subprocess parity & bootstrap -Check pin checks with a real venv-autocad.
  const hostPy = findPythonExe();
  if (!hostPy) {
    if (process.env.CI) {
      assert.fail("Python 3 interpreter is required in CI for AutoCAD-only layout tests");
    }
    console.log("pins-and-paths: subprocess venv checks skipped (no python3)");
  } else {
    const acadVenv = path.join(fakeBase, "venv-autocad");
    const venvRes = spawnSync(hostPy, ["-m", "venv", "--without-pip", acadVenv], { encoding: "utf8" });
    assert.equal(venvRes.status, 0, `venv creation failed: ${venvRes.stderr}`);

    const acadPy = path.join(acadVenv, "Scripts", "python.exe");
    const acadExe = path.join(acadVenv, "Scripts", "autocad-mcp.exe");
    const acadSite = path.join(acadVenv, "Lib", "site-packages");
    fs.writeFileSync(acadExe, "");

    const swSkillDir = path.join(fakeBase, "dsh-skills", "solidworks-automation");
    fs.mkdirSync(path.join(swSkillDir, "mcp-server"), { recursive: true });
    fs.writeFileSync(path.join(swSkillDir, "SKILL.md"), "---\nname: solidworks-automation\ndescription: test\n---\n");
    fs.writeFileSync(path.join(swSkillDir, "mcp-server", "server.py"), "# stub\n");

    const pipStub = path.join(acadSite, "pip.py");
    const writePipStub = (ver) => {
      fs.writeFileSync(
        pipStub,
        `import sys\nprint("Name: autocad-mcp-pro")\nprint("Version: ${ver}")\n`,
        "utf8",
      );
    };
    const pinFile = path.join(swSkillDir, ".pin.json");
    const writePinFile = (commit) => {
      fs.writeFileSync(
        pinFile,
        JSON.stringify({ repo: upstream.solidworksSkill.repo, commit, installedAt: "2026-12-04T00:00:00Z" }, null, 2) + "\n",
        "utf8",
      );
    };

    // (a) Before cad_deliver is installed in acadPy, doctor must probe acadPy (not bare python).
    writePipStub(upstream.autocadMcp.version);
    writePinFile(upstream.solidworksSkill.commit);
    const docMissing = spawnSync(process.execPath, [cli, "doctor", "--plugin", "--soft"], {
      cwd: root,
      env: layoutEnv,
      encoding: "utf8",
    });
    assert.equal(docMissing.status, 0, `doctor --soft must exit 0:\n${docMissing.stderr}`);
    assert.ok(
      docMissing.stderr.includes(`fix: ${acadPy} -m pip install`),
      `doctor must probe pyAcad (${acadPy}), got:\n${docMissing.stderr}`,
    );
    assert.ok(
      docMissing.stderr.includes(`sw-skill ${upstream.solidworksSkill.commit.slice(0, 12)} (pinned)`),
      `doctor must report pinned sw-skill, got:\n${docMissing.stderr}`,
    );

    // (b) Install a stub cad_deliver into acadPy only: doctor and deliver must both pick acadPy.
    const deliverStubDir = path.join(acadSite, "cad_deliver");
    fs.mkdirSync(deliverStubDir, { recursive: true });
    fs.writeFileSync(path.join(deliverStubDir, "__init__.py"), `__version__ = "${upstream.cadDeliver.version}"\n`);
    fs.writeFileSync(
      path.join(deliverStubDir, "cli.py"),
      "import sys\ndef main(argv):\n    print('DELIVER_PY=' + sys.executable)\n    return 0\n",
    );

    const docOk = spawnSync(process.execPath, [cli, "doctor", "--plugin", "--soft"], {
      cwd: root,
      env: layoutEnv,
      encoding: "utf8",
    });
    assert.equal(docOk.status, 0);
    assert.match(docOk.stderr, new RegExp(`cad-deliver v${upstream.cadDeliver.version.replace(/\./g, "\\.")} \\(pinned\\)`));

    const deliv = spawnSync(process.execPath, [cli, "deliver", tmp], {
      cwd: root,
      env: layoutEnv,
      encoding: "utf8",
    });
    assert.equal(deliv.status, 0, `deliver must succeed via pyAcad:\n${deliv.stderr}\n${deliv.stdout}`);
    assert.equal(
      deliv.stdout.trim().toLowerCase(),
      `deliver_py=${acadPy}`.toLowerCase(),
      `deliver must execute ${acadPy}, got: ${deliv.stdout}`,
    );

    // (c) P1-7 bootstrap.ps1 -Check pin assertions: matching, mismatched autocad, mismatched/missing sw-skill.
    const ps = path.join(
      process.env.SystemRoot || "C:\\Windows",
      "System32",
      "WindowsPowerShell",
      "v1.0",
      "powershell.exe",
    );
    const runBootCheck = () =>
      spawnSync(
        ps,
        ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", path.join(root, "bootstrap.ps1"), "-Check", "-BaseDir", fakeBase, "-SkipCodex", "-NoDshPatch"],
        { cwd: root, env: layoutEnv, encoding: "utf8" },
      );

    const acadPinRe = upstream.autocadMcp.version.replace(/\./g, "\\.");
    const swPinShort = upstream.solidworksSkill.commit.slice(0, 12);

    const bootOk = runBootCheck();
    assert.match(bootOk.stdout, new RegExp(`\\[OK\\s+\\] autocad-mcp-pro\\s+v${acadPinRe} \\(pinned\\)`));
    assert.match(bootOk.stdout, new RegExp(`\\[OK\\s+\\] sw-skill\\s+${swPinShort} \\(pinned\\)`));

    writePipStub("9.9.9");
    const bootAcadMismatch = runBootCheck();
    assert.equal(bootAcadMismatch.status, 1);
    assert.match(bootAcadMismatch.stdout, new RegExp(`\\[WARN\\s+\\] autocad-mcp-pro\\s+v9\\.9\\.9 != pinned v${acadPinRe}`));
    writePipStub(upstream.autocadMcp.version);

    writePinFile("9999999999999999999999999999999999999999");
    const bootSkillMismatch = runBootCheck();
    assert.equal(bootSkillMismatch.status, 1);
    assert.match(bootSkillMismatch.stdout, new RegExp(`\\[WARN\\s+\\] sw-skill\\s+commit 999999999999 != pinned ${swPinShort}`));

    const docSkillWarn = spawnSync(process.execPath, [cli, "doctor", "--plugin", "--soft"], {
      cwd: root,
      env: layoutEnv,
      encoding: "utf8",
    });
    assert.match(docSkillWarn.stderr, new RegExp(`WARN sw-skill 999999999999 != pinned ${swPinShort}`));

    // (d) P2-13 doctor host labels: Antigravity vs Codex vs manual/dsh.
    const hostEnv = { ...layoutEnv };
    delete hostEnv.DSH_SW_CAD_HOST;
    delete hostEnv.DSH_SW_CAD_CODEX_PLUGIN;
    const docAg = spawnSync(process.execPath, [cli, "doctor", "--plugin", "--host", "antigravity", "--soft"], {
      cwd: root,
      env: hostEnv,
      encoding: "utf8",
    });
    assert.match(docAg.stderr, /install\s+Antigravity plugin/);
    const docCodex = spawnSync(process.execPath, [cli, "doctor", "--plugin", "--soft"], {
      cwd: root,
      env: hostEnv,
      encoding: "utf8",
    });
    assert.match(docCodex.stderr, /install\s+Codex plugin/);
    const docDsh = spawnSync(process.execPath, [cli, "doctor", "--soft"], {
      cwd: root,
      env: hostEnv,
      encoding: "utf8",
    });
    assert.match(docDsh.stderr, /install\s+manual \/ dsh/);

    fs.unlinkSync(pinFile);
    const bootSkillMissingPin = runBootCheck();
    assert.equal(bootSkillMissingPin.status, 1);
    assert.match(bootSkillMissingPin.stdout, /\[WARN\s+\] sw-skill\s+unverified \(no \.pin\.json/);
  }
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}

console.log("pins, notices, packaging, workDir fallback, and AutoCAD-only deliver parity look consistent");
