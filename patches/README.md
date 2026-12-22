# Patches

One upstream AutoCAD defect is fixed across two targeted patches until the pull
request lands. It is **silent**: nothing raises, nothing appears in the return
value, and the damage only shows in the drawing or in a file read back later.

The earlier SolidWorks `sw-edge-length-diameter` patch was fixed upstream in PR
#69 (`07704974cbff`, v2.2.0) and retired here.

`apply_patches.py` runs after the upstream pieces are installed. It is safe to
run repeatedly: each patch carries a marker, and a patch whose anchor text has
moved is reported as **drift** rather than applied to the wrong code.

```powershell
# what is applied right now
python patches\apply_patches.py --check

# apply
python patches\apply_patches.py
```

`install.ps1` runs it as step 6b, and `bootstrap.ps1` reports it as
`upstream-patches`, repairing it like any other missing item.

## Retired: `sw-edge-length-diameter`

Fixed upstream in
[wzyn20051216/solidworks-automation-skill#69](https://github.com/wzyn20051216/solidworks-automation-skill/pull/69)
(included in the pinned v2.2.0 commit `07704974cbff`). Removed from `PATCHES`
in `apply_patches.py` so the script no longer matches upstream's own
`_edge_curve` helper and reports a misleading `OK`.

## acad-dimension-rotation

- **Target:** `venv-autocad/Lib/site-packages/backends/com_backend.py`
- **Upstream:** <https://github.com/U-C4N/Autocad-MCP/pull/16>
- **Symptom:** every vertical linear dimension measured **0.0**, with the entity
  created and no error reported.

`AddDimRotated` measures the projection of the two points onto the dimension
line. `rotation` defaulted to `0.0`, so a vertical pair (same X) projected to
nothing. Now `None` means "follow the points" — a mostly vertical pair gets 90°.
An explicit rotation is still honoured.

The patch also adds `minor_angle` to `dimension_angular`. `AddDimAngular` sweeps
counter-clockwise from ray 1 to ray 2 and that sweep is what lands in the DXF,
while the entity's COM `Measurement` always reports the minor angle — the same
geometry reads 30° on screen and 330° in the file. The rays are ordered before
the entity is created, so both views agree.

Verified on AutoCAD 2026: vertical 70 → 70.0000, horizontal 100 → 100.0000,
explicit `rotation=90` on horizontal points → 0.0000; a 200° sweep exports as
160° with `minor_angle=True` and 200° with `False`.

## acad-dimension-tool-defaults

- **Target:** `venv-autocad/Lib/site-packages/server.py`
- **Upstream:** same PR as above
- **Why separate:** the tool layer computes the nominal value used for fit
  tolerances from `rotation`. If only the backend learns about `None`, the
  tolerance text is computed at 0° while the dimension is drawn at 90°.

Changes the tool signature to `rotation: float | None = None`, resolves it the
same way the backend does before computing the nominal, and exposes
`minor_angle`.

## When upstream ships these

Delete the corresponding entry from `PATCHES` in `apply_patches.py` and drop the
section here. `--check` reports `drift` once the anchor text changes, which is the
signal to look — it does not silently stop applying.
