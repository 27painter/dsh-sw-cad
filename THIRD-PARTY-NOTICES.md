# Third-party notices

`dsh-sw-cad` is an integration wrapper. It does not contain the AutoCAD MCP server,
the SolidWorks skill, or the `cad-deliver-mcp` delivery checker — those are
installed from their own sources and remain the property of their authors. This file
records what is used, under what terms, and what this package actually adds.

## Components

### autocad-mcp-pro

- Source: <https://github.com/U-C4N/Autocad-MCP>
- Version pinned: 1.6.0
- Licence: MIT
- Copyright (c) 2026 Umutcan Edizsalan

Installed as a Python package (`pip install autocad-mcp-pro==1.6.0`). Provides the
AutoCAD MCP server: 242 tools over the COM API, plus an ezdxf backend.

### solidworks-automation skill

- Source: <https://github.com/wzyn20051216/solidworks-automation-skill>
- Commit pinned: `2750ac0892fa`
- Licence: MIT
- Copyright (c) 2026 SolidWorks Automation Skill Contributors

Installed into the agent's skill directory. Provides the SolidWorks scripting
layer (`sw_session`, `sw_part`, `sw_assembly`, `sw_drawing`, …).

### cad-deliver-mcp

- Source: <https://github.com/27painter/cad-deliver-mcp>
- Version pinned: 1.0.1
- Licence: MIT
- Copyright (c) 2026 27painter

Installed as a Python package from PyPI (`pip install cad-deliver-mcp==1.0.1`).
Provides the offline `deliver` checker (DXF, DWG, PDF, STEP, and review reports)
and the `half` profile standards value table; no copy is kept in this repository.

## What this package adds

`dsh-sw-cad` itself is the wrapper: `install.ps1`, `bootstrap.ps1`, `lib/probe.py`,
`lib/deliver.py`, `patches/`, the `dsh-sw-cad` CLI, the Codex and Antigravity
plugin shells, the discovery-mode configuration, and the documentation. That work is
what this repository owns.

No upstream code is vendored in this repository, and installed copies are not
modified except for the two upstream defect fixes (three targeted patches)
applied at install time by [`patches/apply_patches.py`](patches/apply_patches.py)
and documented in [`patches/README.md`](patches/README.md). No upstream author
endorses or supports this package.

## MIT obligations

MIT requires that the copyright notice and permission notice above accompany any
copy or substantial portion of the software. Keeping this file in the package
satisfies that for the components listed here. It does not grant any right to
the names or trademarks of the upstream projects, and it does not transfer their
copyright.

## If you redistribute this commercially

You may. MIT permits commercial use and resale. Two things are required:

1. Keep this file, and keep the upstream `LICENSE` files that the installers place
   in their own directories.
2. Do not describe the upstream components as your own work, and do not imply the
   upstream authors endorse your product.

What you can add on top — support, deployment, a validated configuration for a
specific CAD version — is yours to license however you like. What you cannot do is
grant a sublicence on the upstream code, because you do not hold its copyright.
