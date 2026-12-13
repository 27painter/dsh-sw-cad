# Changelog

All notable changes to `dsh-sw-cad` are documented in this file.

## [3.3.4] - 2026-12-13

### Changed
- **dsh 0.3 compatibility, declaration only**: `peerDependencies["@deepseek-ai/dsh-mcp-client"]` widened from
  `>=0.2.0-rc.1 <0.3.0-0` to `>=0.2.0-rc.1 <0.4.0-0`, with a matching `engines.dsh` range. dsh reads
  `engines.dsh` first and only then the dsh peers, and its check includes prereleases — the old upper bound
  excluded `0.3.0-rc.1` outright, which is why the bundle was skipped on a 0.3 host even though nothing this
  plugin calls had changed.
- **MCP client resolution (`lib/mcp-client.mjs`)**: `lib/index.js` no longer imports
  `@deepseek-ai/dsh-mcp-client` bare. It resolves the *running* host's copy (`DSH_INSTALL_DIR`, including the
  one inside `app.asar` in a packaged desktop build), then the profile and global installs, and accepts a
  locally installed copy only at `>= 0.3.0-rc.1`. A `link:` install can no longer be silently wired to an
  older client that happens to sit in this checkout's `node_modules`.
- **devDependencies**: `@deepseek-ai/dsh-mcp-client` `0.2.0-rc.2` -> `^0.3.0-rc.1`; `package-lock.json`
  regenerated, so no 0.2 tree is left for a bare import to hit.

## [3.3.3] - 2026-12-13

### Changed
- **Delivery pin bump (`cad-deliver-mcp` `1.0.1` -> `1.1.1`)** across `lib/upstream.json`, `bootstrap.ps1`,
  `install.ps1`, `THIRD-PARTY-NOTICES.md`, `README.md`, `README.zh.md`, `docs/delivery.md`,
  `skills/autocad-mcp-pro/SKILL.md`, and the CI pin install; `validated` is now `2026-12-13`.
- **Judgement deltas inherited from the upstream bump** (they are upstream behaviour, not changes made here):
  unsupported file kinds now emit a blocked `file.kind` (verdict `unknown`, exit 2) instead of passing with zero
  checks; an unreadable PDF emits a blocked `pdf.parsed`; `drawing.layers` now requires at least one layer to be
  occupied by model-space entities; a new `dxf.encoding` warning flags UTF-8 layer names mis-decoded under GBK;
  PDF sheet inspection covers every layout, not page 1. `fail` still outranks `unknown`, so a file that both fails
  a size floor and cannot be parsed exits `1`.
- **Regression coverage**: `test/pins-and-paths.test.mjs` now derives the expected `doctor` pin line and the pin
  mutation cases from `lib/upstream.json` instead of a hard-coded `1.0.1`, so the next bump only touches the pin.

## [3.3.2] - 2026-12-05

### Fixed
- **`THIRD-PARTY-NOTICES.md`**: Removed leftover `dsh-nx` / `nxsrc/` entries, documented `patches/apply_patches.py` and `patches/README.md`, and added `cad-deliver-mcp` (`1.0.1`, MIT, PyPI).
- **Interpreter parity (`lib/paths.mjs`, `bin/dsh-sw-cad.mjs`, `lib/index.js`, `bootstrap.ps1`)**: Centralized `pythonForDeliver(layout)` (`pySw -> pyAcad -> python`) so `deliver`, `doctor`, and COM probing select the same Python interpreter on AutoCAD-only machines.
- **`install.ps1` completeness**: Added step `[6c]` to install pinned `cad-deliver-mcp` (`1.0.1`) and verify `import cad_deliver`, recorded `.pin.json` for `solidworks-automation`, and honoured `DSH_HOME` consistently across PowerShell and Node scripts.
- **Pin verification & drift gates (`bootstrap.ps1`, `bin/dsh-sw-cad.mjs`, `test/pins-and-paths.test.mjs`)**: Verified `autocad-mcp-pro` version (`1.6.0`), `solidworks-automation` `.pin.json` commit (`2750ac0892fa`), and `solidworksSkill.zipSha256` during archive extraction and static tests; added `preversion` / `prepublishOnly` hooks and missing CI test steps (`codex-plugin.test.mjs`, `pins-and-paths.test.mjs`).
- **`workDir` drive fallback (`lib/paths.mjs`, `install.ps1`, `bootstrap.ps1`)**: Replaced hardcoded `D:\AutoCad` with `defaultWorkDir()` (`D:\AutoCad` -> `E:\AutoCad` -> `F:\AutoCad` -> `~\AutoCad`) for `C:`-only machines.
- **Non-Codex `~/.codex` isolation & host labels**: Stopped `dsh` plugin auto-install (`lib/index.js`) and `dsh-sw-cad serve` from touching `~/.codex`, and added `--host <codex|antigravity|dsh>` / `DSH_SW_CAD_HOST` so Antigravity preflight reports `Antigravity plugin` rather than `Codex plugin`.
- **Documentation & comment drift**: Updated `cordis.patch.yml`, `.gitignore`, `skills/autocad-mcp-pro/SKILL.md` (`365 token`), `README.md` / `README.zh.md` environment-variable tables and `3.3.1` verification notes, and included `SECURITY.md`, `THIRD-PARTY-NOTICES.md`, and `CHANGELOG.md` in `package.json` `files`.

## [3.3.1] - 2026-12-01

### Fixed
- **Antigravity `SessionStart` preflight (`scripts/antigravity-preflight.mjs`)**: Kept healthy preflight runs silent (`{ injectSteps: [] }`) and injected a `systemMessage` only when `doctor` reports `WARN` / `MISSING` or fails.

## [3.3.0] - 2026-11-30

### Added
- **Pinned `cad-deliver-mcp==1.0.1` (`lib/upstream.json`, `bootstrap.ps1`, `bin/dsh-sw-cad.mjs`)**: Pinned `cad-deliver-mcp` to `1.0.1` from PyPI, removed the frozen repository standards copy, added CI coverage in `check.yml`, and updated delivery docs.
- **Antigravity plugin shell (`.antigravity-plugin/plugin.json`, `mcp_config.json`, `hooks.json`, `scripts/antigravity-preflight.mjs`, `test/antigravity-plugin.test.mjs`)**: Added Antigravity manifest, MCP configuration (`${PLUGIN_ROOT}`, `timeoutSeconds: 600`), `SessionStart` preflight hook, and static tests.

## [2.3.0] - 2026-11-26

### Changed
- **PyPI delivery dependency (`lib/deliver.py`)**: Delegated `deliver` checks to the upstream `cad-deliver-mcp` PyPI package while preserving the `delivery.json` unknown-verdict contract (`exit 2`) when missing.

## [2.2.0] - 2026-11-25

### Changed
- **Hardened delivery checks & removed SolidWorks shim**: Added dimension-text vs geometry checks, DWG conversion support (`DSH_SW_CAD_DWG_CONVERTER`), review-report evidence checks, `exit 2` for `unknown`, and switched SolidWorks directly to upstream `SW_MCP_DISCOVERY=search`.

## [2.1.1] - 2026-11-24

### Fixed
- **Plugin & doctor polish**: Kept a single AutoCAD skill source, made `doctor` Codex-plugin-aware, allowed no-CAD hosts to keep `deliver` without throwing, and added `SECURITY.md`, 512px icon, and SHA-pinned GitHub Actions.

## [2.1.0] - 2026-11-23

### Added
- **Codex plugin shell (`.codex-plugin/plugin.json`, `.mcp.json`, `hooks/hooks.json`, `.agents/plugins/marketplace.json`)**: Packaged `dsh-sw-cad` as a Codex plugin with lazy skills and `SessionStart` preflight.
