# Changelog

All notable changes to `dsh-sw-cad` are documented in this file.

## [3.6.0] - 2026-12-26

### Changed
- **Upstream `cad-deliver-mcp` pin bump (`1.1.1` → `1.2.0`)**:
  - Updated `lib/upstream.json` (`validated: "2026-12-26"`), `bootstrap.ps1`, `install.ps1`, `THIRD-PARTY-NOTICES.md`, `.github/workflows/check.yml`, docs, and skills.
  - Inherits field-based material extraction (preventing incidental hits like `比例 1:45` and always flagging `材料：Q345` alongside `数量 20 件`), optional-declaration checks for `heat_treatment`, `surface_treatment`, `general_tolerance`, and diameter-prefixed single tolerances (`φ40H7`), and `not_checked` populated in both `normal` and `half` modes.
- **Delivery-mode scoping & provenance (`bin/dsh-sw-cad.mjs`)**:
  - Added per-directory `.dsh-sw-cad-mode` binding (single line `normal` or `half`; invalid values fail loudly without guessing) with precedence `--profile` > `.dsh-sw-cad-mode` > `~/.dsh/sw-cad.json` > `normal`.
  - Updated `dsh-sw-cad mode` to save `profileSetAt` (UTC ISO timestamp) and print the active value together with its source (`dir`, `config` with timestamp, or `default`).
  - Added `profile_source` (`flag` / `dir` / `config` / `default`) patching to `delivery.json` (and re-emitted JSON on `--json`) while preserving the existing `--profile normal|half` values and `0` / `1` / `2` exit codes.
- **Boundary docs & aligned skill triggers (`docs/delivery.md`, `README.zh.md`, `README.md`, `skills/autocad-mcp-pro/SKILL.md`, `skills/solidworks-automation/SKILL.md`)**:
  - Resolved the contradiction between "what is not checked" and `half` mode, explicitly noting that there is no `full` profile, and documenting mandatory (`material`, `Ra`) vs optional declarations (`fit`, `heat_treatment`, `surface_treatment`, `general_tolerance`).
  - Flipped the inverted trigger in `skills/autocad-mcp-pro/SKILL.md` (explicit material/tolerance/surface requirements now recommend `half` instead of skipping the prompt) and added the same section to `skills/solidworks-automation/SKILL.md`, preferring per-directory `.dsh-sw-cad-mode`.
- **Tests & manifests (`test/pins-and-paths.test.mjs`, `test/deliver.test.mjs`, `package.json`, `package-lock.json`, `.codex-plugin/plugin.json`, `.antigravity-plugin/plugin.json`)**:
  - Added static consistency assertions for the delivery-mode docs and skills (including optional check IDs), 4 isolated CLI scoping tests (13–16), and 5 `cad-deliver-mcp 1.2.0` standards/not_checked tests (`deliver: 21 cases`).
  - Bumped version to `3.6.0`.

## [3.5.0] - 2026-12-25

### Changed
- **Standard-part plugin coexistence docs (`README.zh.md`, `README.md`)**: Added `和标准件插件怎么配合` / `Working with third-party standard-part plugins` (addressing Issue #1 / Daguo Gongjiang), documenting the division of work (external sources for standard/common parts on disk, agent for custom parts, `solidworks_add_component` for assembly, `dsh-sw-cad deliver` for hand-off), why closed-source plugins are not driven, and the optional standalone `DggjMcp.exe --mcp` boundary (not registered, bundled, or depended on).
- **SolidWorks skill discipline (`skills/solidworks-automation/SKILL.md`)**: Added working-discipline rule #5 — prefer external sources for standard/common parts; ask the user first instead of modelling from scratch when only a specification is given; assemble external files via `solidworks_add_component`; never claim verified geometry or standard identity for `model.unchecked` parts.
- **Delivery boundary clarification (`docs/delivery.md`)**: Clarified under `## 它不查什么` that offline `deliver` only checks presence, size, and `model.header` signature on `.sldprt` / `.sldasm` files, and that `model.unchecked` (warning) applies equally to externally generated standard parts.
- **Consistency assertions & version bump (`test/pins-and-paths.test.mjs`, `package.json`, `package-lock.json`, `.codex-plugin/plugin.json`, `.antigravity-plugin/plugin.json`)**: Added static assertions for the new README sections, `SKILL.md` rule, and `docs/delivery.md` `model.unchecked` note; bumped manifests and lockfile to `3.5.0` with upstream pins unchanged (`cad-deliver-mcp` remains `1.1.1`).

## [3.4.0] - 2026-12-22

### Changed
- **Upstream pin bumps (`lib/upstream.json`, `install.ps1`, `bootstrap.ps1`)**:
  - `autocad-mcp-pro` `1.6.0` -> **`1.9.0`** (`validated: "2026-12-22"`, 260 catalog tools / 255 enabled in `full`).
  - `solidworks-automation-skill` `2750ac0892fa` (v2.0.0) -> **`07704974cbff9ce2714df031b9f19054a069ebea`** (v2.2.0, `validated: "2026-12-22"`, 72 MCP tools: 54 `solidworks_*` / 16 `cadstudio_*` / 2 `design_*`, 97 `scripts/*.py`).
  - `solidworksSkill.zipSha256` updated to **`46ab69cf62fd57ccd310c0757c646b0c41249702be5574528090d89488a3df91`** (measured against the full 40-char commit codeload URL that `install.ps1` downloads; identical file contents to the short-ref zip).
  - `cad-deliver-mcp` remains pinned at `1.1.1`.
- **AutoCAD discovery entry surface (`2 -> 6` tools)**: Upstream 1.8.0+ defaults `DISCOVERY_MODE=search` to 6 tools (`drawing_info`, `entity_list`, `cad_batch`, `search_tools`, `call_tool`, `describe_tool`). Updated `test/serve-handshake.mjs` (expects 6, or 3 when `DISCOVERY_PINNED=""`), `cordis.patch.yml`, `README.md` / `README.zh.md`, `skills/autocad-mcp-pro/SKILL.md`, and `docs/token-cost-*.svg`.
- **Retired `sw-edge-length-diameter` patch (`patches/apply_patches.py`, `patches/README.md`, `THIRD-PARTY-NOTICES.md`)**: Upstream landed PR #69 in v2.2.0 (`07704974cbff`) with its own `_edge_curve` helper; removed `SW_EDGE` from `PATCHES` so `--check` no longer reports a false `OK`.
- **Fixed `acad-dimension-rotation` anchor (`patches/apply_patches.py`)**: Updated `ACAD_COM.edits[0]` anchor from `class ComBackend(AutoCADBackend):` to `class ComBackend(ComCheckpoints, AutoCADBackend):` to match `autocad-mcp-pro 1.9.0`.
- **Disabled in-session SW dependency auto-install (`lib/index.js`, `bin/dsh-sw-cad.mjs`)**: Added `SW_AUTO_INSTALL_DEPENDENCIES: "off"` to the SolidWorks MCP env (covered by `test/plugin.test.mjs`).
- **Re-measured idle context cost (`cl100k_base`, raw `tools/list` line)**: AutoCAD 6 entry tools = **1,267 tokens** (full 256 listed / 260 total = **79,553**); SolidWorks 3 entry tools = **474 tokens** (full 72 tools = **26,062**); combined **1,741** vs **105,615** (**98.4%** cut).
- **Skill guidance**: Clarified in `skills/autocad-mcp-pro/SKILL.md` that upstream `drawing_deliver` is optional and distinct from `dsh-sw-cad deliver` (the final gate), and noted `LISP_POLICY=read` default on >= 1.8.0; clarified in `skills/solidworks-automation/SKILL.md` that upstream CAD Studio `reviewer_gate.py` is not called by this plugin.
- **Tests & manifests**: Derived AutoCAD/SolidWorks pin assertions in `test/pins-and-paths.test.mjs` from `lib/upstream.json`, updated the SKILL.md idle token assertion to `1,267 token`, updated `test/antigravity-plugin.test.mjs` mock output to `v1.9.0`, and bumped `package.json`, `package-lock.json`, `.codex-plugin/plugin.json`, and `.antigravity-plugin/plugin.json` to `3.4.0`.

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
