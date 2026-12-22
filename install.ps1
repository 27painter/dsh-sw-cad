#requires -Version 5.1
<#
.SYNOPSIS
  Install CAD agent MCP servers (AutoCAD + SolidWorks) for dsh / Codex.
  ALL runtime artifacts go to -BaseDir (default D:\cad-agents, keeps C: free).
.DESCRIPTION
  - Creates two venvs under -BaseDir (base interpreter may stay on C:)
  - Installs autocad-mcp-pro[full] and the SolidWorks MCP dependencies
  - Clones the SolidWorks skill into <BaseDir>\dsh-skills
  - Creates a directory junction  ~/.dsh/skills -> <BaseDir>\dsh-skills
    so dsh auto-discovers the skill from its default scan path while the
    files physically live on the data drive
    (6 + 3 entry tools instead of 260 + 72: ~1,741 tokens idle instead of ~105.6k)
  - Copies this package to <BaseDir>\dsh-sw-cad and registers it as a bundle in
    a dsh profile (<profile>/package.json: dependencies + dsh.profile.bundles),
    then runs pnpm install there. The plugin registers the two MCP servers
    itself when dsh loads it, so no cordis.patch.yml edit is needed.
    Earlier versions wrote those rows into ~/.dsh/cordis.patch.yml, which the
    desktop profile never reads - that is why the plugin stayed invisible.
  Does NOT touch CAD software, the registry, or ~/.codex/config.toml.
  NOTE: Kept ASCII-only so it runs unchanged on Windows PowerShell 5.1 and on
  PowerShell 7. Written against 7, but nothing here requires it.
.PARAMETER Python
  Python interpreter used as the venv base. Must be >= 3.11.
  Default: "python" resolved from PATH.
.PARAMETER BaseDir
  Root directory for all runtime artifacts. Default: D:\cad-agents.
.PARAMETER WorkDir
  AutoCAD working directory, also used as the MCP ALLOWED_PATHS whitelist.
  Default: D:\AutoCad.
.PARAMETER Force
  Recreate venvs / re-clone the skill if they already exist.
.EXAMPLE
  powershell -ExecutionPolicy Bypass -File .\install.ps1
.EXAMPLE
  .\install.ps1 -Python "D:\somewhere\python.exe" -BaseDir "E:\cad" -Force
#>
param(
    [string]$Python = "python",
    [string]$BaseDir = "D:\cad-agents",
    [string]$WorkDir = "D:\AutoCad",
    [switch]$Force,
    # Skip registering the bundle in the dsh profile, for people who manage
    # their profile themselves (e.g. dsh plugin add by hand).
    [switch]$SkipDshPatch,
    # dsh profile to register into. Profiles live in ~/.dsh/profiles/<name>.
    [string]$DshProfile = "desktop",
    # Pinned upstream versions. Defaults match lib/upstream.json, which is the
    # pair this bundle was validated against; changing them is deliberate.
    [string]$AutocadVersion = "1.9.0",
    [string]$SkillRef = "07704974cbff9ce2714df031b9f19054a069ebea",
    [string]$SkillZipSha256 = "46ab69cf62fd57ccd310c0757c646b0c41249702be5574528090d89488a3df91",
    [string]$DeliverVersion = "1.1.1"
)

$ErrorActionPreference = "Stop"

if (-not $PSBoundParameters.ContainsKey("BaseDir") -and -not (Test-Path -LiteralPath "D:\")) {
    $BaseDir = Join-Path $env:USERPROFILE "cad-agents"
    foreach ($drv in @("D:\", "E:\", "F:\")) {
        if (Test-Path -LiteralPath $drv) { $BaseDir = Join-Path $drv "cad-agents"; break }
    }
}
if (-not $PSBoundParameters.ContainsKey("WorkDir") -and -not (Test-Path -LiteralPath "D:\")) {
    $WorkDir = Join-Path $env:USERPROFILE "AutoCad"
    foreach ($drv in @("D:\", "E:\", "F:\")) {
        if (Test-Path -LiteralPath $drv) { $WorkDir = Join-Path $drv "AutoCad"; break }
    }
}

$PinsFile = Join-Path $PSScriptRoot "lib\upstream.json"
$PINS = $null
if (Test-Path -LiteralPath $PinsFile) {
    $PINS = Get-Content -LiteralPath $PinsFile -Raw | ConvertFrom-Json
}
if (-not $PSBoundParameters.ContainsKey("AutocadVersion") -and $PINS -and $PINS.autocadMcp -and $PINS.autocadMcp.version) {
    $AutocadVersion = [string]$PINS.autocadMcp.version
}
if (-not $PSBoundParameters.ContainsKey("SkillRef") -and $PINS -and $PINS.solidworksSkill -and $PINS.solidworksSkill.commit) {
    $SkillRef = [string]$PINS.solidworksSkill.commit
}
if (-not $PSBoundParameters.ContainsKey("SkillZipSha256")) {
    if ($PINS -and $PINS.solidworksSkill -and ([string]$PINS.solidworksSkill.commit -eq $SkillRef) -and $PINS.solidworksSkill.zipSha256) {
        $SkillZipSha256 = [string]$PINS.solidworksSkill.zipSha256
    }
    elseif ($PSBoundParameters.ContainsKey("SkillRef") -and $PINS -and $PINS.solidworksSkill -and ([string]$PINS.solidworksSkill.commit -ne $SkillRef)) {
        $SkillZipSha256 = ""
    }
}
if (-not $PSBoundParameters.ContainsKey("DeliverVersion") -and $PINS -and $PINS.cadDeliver -and $PINS.cadDeliver.version) {
    $DeliverVersion = [string]$PINS.cadDeliver.version
}
$SkillRepoUrl = "https://github.com/wzyn20051216/solidworks-automation-skill"
if ($PINS -and $PINS.solidworksSkill -and $PINS.solidworksSkill.repo) {
    $SkillRepoUrl = [string]$PINS.solidworksSkill.repo
}
$DeliverPackage = "cad-deliver-mcp"
if ($PINS -and $PINS.cadDeliver -and $PINS.cadDeliver.package) {
    $DeliverPackage = [string]$PINS.cadDeliver.package
}
$DeliverExtras = ""
if ($PINS -and $PINS.cadDeliver -and $PINS.cadDeliver.extras) {
    $DeliverExtras = [string]$PINS.cadDeliver.extras
}
$DeliverSpec = if ($DeliverExtras) {
    "${DeliverPackage}[${DeliverExtras}]==${DeliverVersion}"
}
else {
    "${DeliverPackage}==${DeliverVersion}"
}

# ---- everything heavy lives on the data drive ----
$VenvAcad  = Join-Path $BaseDir "venv-autocad"
$VenvSw    = Join-Path $BaseDir "venv-solidworks"
$SkillsDir = Join-Path $BaseDir "dsh-skills"                    # physical location
$SkillDest = Join-Path $SkillsDir "solidworks-automation"       # dir name == frontmatter name
$SkillRepo = "https://github.com/wzyn20051216/solidworks-automation-skill.git"
$SkillZip  = "https://codeload.github.com/wzyn20051216/solidworks-automation-skill/zip/$SkillRef"
$DshHome   = if ($env:DSH_HOME) { $env:DSH_HOME } else { Join-Path $env:USERPROFILE ".dsh" }
$Junction  = Join-Path $DshHome "skills"          # logical path dsh scans
$SwServer  = Join-Path $SkillDest "mcp-server\server.py"
$SkillPinFile = Join-Path $SkillDest ".pin.json"

function Say($msg) { Write-Host "==> $msg" }

# ---------- 1. Python check ----------
Say "[1/7] Checking Python (need >= 3.11 for autocad-mcp-pro)..."
if (-not (Test-Path -LiteralPath $Python)) {
    $cmd = Get-Command $Python -ErrorAction SilentlyContinue
    if ($cmd) { $Python = $cmd.Source } else { throw "Python not found: $Python" }
}
$ver = & $Python -c "import sys; print('%d.%d' % sys.version_info[:2])" 2>$null
if ($LASTEXITCODE -ne 0) { throw "Cannot run Python via '$Python'." }
$p = $ver.Split(".")
if ([int]$p[0] -lt 3 -or ([int]$p[0] -eq 3 -and [int]$p[1] -lt 11)) {
    throw "Python $ver too old; autocad-mcp-pro requires >= 3.11."
}
Write-Host "    Python $ver OK  (base: $Python)"

# ---------- 2. data dirs ----------
Say "[2/7] Creating $BaseDir and $WorkDir ..."
New-Item -ItemType Directory -Force -Path $BaseDir | Out-Null
New-Item -ItemType Directory -Force -Path $WorkDir | Out-Null   # MCP ALLOWED_PATHS target
$env:PIP_CACHE_DIR = Join-Path $BaseDir "pip_cache"   # keep pip cache off C: too

# ---------- 3. venvs on D: ----------
Say "[3/7] Creating venvs on D: ..."
foreach ($vp in @($VenvAcad, $VenvSw)) {
    if ((Test-Path -LiteralPath $vp) -and $Force) { Remove-Item -Recurse -Force -LiteralPath $vp }
    if (-not (Test-Path -LiteralPath $vp)) {
        & $Python -m venv $vp
        if ($LASTEXITCODE -ne 0) { throw "venv creation failed: $vp" }
    }
    & (Join-Path $vp "Scripts\python.exe") -m pip install --upgrade pip --quiet
    if ($LASTEXITCODE -ne 0) { throw "pip self-upgrade failed in $vp" }
}

# ---------- 4. junction ~/.dsh/skills -> <BaseDir>\dsh-skills ----------
Say "[4/7] Linking ~/.dsh/skills -> $SkillsDir (junction)..."
New-Item -ItemType Directory -Force -Path $SkillsDir | Out-Null
if (Test-Path -LiteralPath $Junction) {
    Write-Host "    ~/.dsh/skills already exists, skipping (fine if it is already a junction)"
}
else {
    New-Item -ItemType Junction -Path $Junction -Target $SkillsDir | Out-Null
    if (-not (Test-Path -LiteralPath $Junction)) { throw "junction creation failed (run as your normal user; no admin needed)" }
    Write-Host "    junction created"
}

# ---------- 5. SolidWorks skill (pinned) ----------
Say "[5/7] Fetching SolidWorks skill at $SkillRef ..."
$skillMatchesPin = $false
if ((Test-Path -LiteralPath $SwServer) -and (Test-Path -LiteralPath (Join-Path $SkillDest "SKILL.md")) -and (Test-Path -LiteralPath $SkillPinFile)) {
    try {
        $existingPin = Get-Content -LiteralPath $SkillPinFile -Raw | ConvertFrom-Json
        if ($existingPin -and ([string]$existingPin.commit -eq $SkillRef)) {
            $skillMatchesPin = $true
        }
    }
    catch {
        $skillMatchesPin = $false
    }
}
# Decide first, delete later. The old order deleted the installed skill before
# the download was even attempted, so a failed fetch or a failed hash check left
# the machine with no SolidWorks server at all — which is exactly what happened
# once in the field. Nothing below touches $SkillDest until the archive is in
# hand and verified.
$needsFetch = (-not (Test-Path -LiteralPath $SkillDest)) -or $Force -or (-not $skillMatchesPin)
if ($needsFetch) {
    # Always the archive of the pinned ref: no git needed, and the result is the
    # same commit on every machine. A branch name works too (GitHub redirects).
    $tmp = Join-Path $env:TEMP "sw-skill.zip"
    $expand = Join-Path $env:TEMP "sw-skill-extract"
    $curl = Get-Command curl.exe -ErrorAction SilentlyContinue
    if ($curl) {
        & curl.exe -sL -o $tmp $SkillZip
        if ($LASTEXITCODE -ne 0) { throw "skill archive download failed: $SkillZip" }
    }
    else {
        Invoke-WebRequest -Uri $SkillZip -OutFile $tmp -UseBasicParsing
    }
    if ($SkillZipSha256) {
        # Get-FileHash is a cmdlet from the Microsoft.PowerShell.Utility module and
        # is not always loadable in the shell that runs this script (a constrained
        # or module-restricted session reports CommandNotFoundException). The
        # integrity check must not depend on that, so fall back to .NET.
        $actualHash = try {
            (Get-FileHash -LiteralPath $tmp -Algorithm SHA256).Hash.ToLowerInvariant()
        }
        catch {
            $sha = [System.Security.Cryptography.SHA256]::Create()
            $stream = [System.IO.File]::OpenRead($tmp)
            try { ([System.BitConverter]::ToString($sha.ComputeHash($stream)) -replace "-", "").ToLowerInvariant() }
            finally { $stream.Dispose(); $sha.Dispose() }
        }
        $expectedHash = $SkillZipSha256.Trim().ToLowerInvariant()
        if ($actualHash -ne $expectedHash) {
            Remove-Item -Force -LiteralPath $tmp -ErrorAction SilentlyContinue
            throw "skill archive SHA-256 mismatch for ${SkillRef}: got $actualHash, expected $expectedHash"
        }
        Write-Host "    SHA-256 verified ($($actualHash.Substring(0, 12))...)"
    }
    if (Test-Path $expand) { Remove-Item -Recurse -Force $expand }
    Expand-Archive -Path $tmp -Destination $expand -Force
    $inner = Get-ChildItem -LiteralPath $expand -Directory | Select-Object -First 1
    if (-not $inner) { throw "unexpected zip layout in $expand" }
    if (Test-Path -LiteralPath $SkillDest) {
        Remove-Item -Recurse -Force -LiteralPath $SkillDest
    }
    Move-Item -LiteralPath $inner.FullName -Destination $SkillDest
    Remove-Item -Recurse -Force $expand
    Remove-Item -Force $tmp
    $pinRecord = [ordered]@{
        repo        = $SkillRepoUrl
        commit      = $SkillRef
        installedAt = (Get-Date).ToUniversalTime().ToString("o")
    }
    $pinJson = ($pinRecord | ConvertTo-Json) + "`n"
    [System.IO.File]::WriteAllText($SkillPinFile, $pinJson, (New-Object System.Text.UTF8Encoding($false)))
    Write-Host "    extracted to $SkillDest"
}
else {
    Write-Host "    skill already present at pinned commit, skipping (use -Force to re-fetch)"
}

# ---------- 6. Python packages ----------
Say "[6/7] Installing Python packages (pip cache -> D:\pip_cache)..."
$pyAcad = Join-Path $VenvAcad "Scripts\python.exe"
$pySw   = Join-Path $VenvSw   "Scripts\python.exe"

& $pyAcad -m pip install "autocad-mcp-pro[full]==$AutocadVersion" --quiet
if ($LASTEXITCODE -ne 0) { throw "pip install autocad-mcp-pro[full]==$AutocadVersion failed" }

$swReq = Join-Path $SkillDest "mcp-server\requirements.txt"
if (-not (Test-Path -LiteralPath $swReq)) { throw "requirements not found: $swReq" }
& $pySw -m pip install -r $swReq --quiet
if ($LASTEXITCODE -ne 0) { throw "pip install -r mcp-server/requirements.txt failed" }

# root requirements.txt carries the skill's own deps (PyMuPDF/ezdxf/matplotlib)
$swRootReq = Join-Path $SkillDest "requirements.txt"
if (Test-Path -LiteralPath $swRootReq) {
    & $pySw -m pip install -r $swRootReq --quiet
    if ($LASTEXITCODE -ne 0) { throw "pip install -r root requirements.txt failed" }
}

# ---------- 6b. upstream fixes this bundle depends on ----------
Say "[6b] Applying the upstream fixes this bundle depends on..."
$patchScript = Join-Path $PSScriptRoot "patches\apply_patches.py"
if (Test-Path -LiteralPath $patchScript) {
    & $pyAcad $patchScript --base $BaseDir
    if ($LASTEXITCODE -ne 0) {
        Write-Host "    one or more patches no longer match the installed upstream."
        Write-Host "    Check whether upstream shipped the fix; see patches/README.md for the PR links."
    }
}
else {
    Write-Host "    patches/apply_patches.py not found, skipping"
}

# ---------- 6c. delivery checker (pinned) ----------
Say "[6c] Installing $DeliverSpec for 'dsh-sw-cad deliver'..."
$deliverPy = if (Test-Path -LiteralPath $pySw) { $pySw } elseif (Test-Path -LiteralPath $pyAcad) { $pyAcad } else { $Python }
& $deliverPy -m pip install --quiet --disable-pip-version-check $DeliverSpec
if ($LASTEXITCODE -ne 0) { throw "pip install $DeliverSpec failed in $deliverPy" }

# ---------- 7. register the bundle in the active dsh profile ----------
Say "[7/7] Registering the dsh bundle in profile '$DshProfile'..."
$kitDir = $PSScriptRoot

# The AutoCAD skill is authored in this kit (upstream has none). Link the
# installed copy to it instead of copying SKILL.md: a copy goes stale silently
# the next time this kit is updated, and the model keeps loading a workflow that
# no longer matches the code. One source, one behaviour.
$acadSkillDir = Join-Path $SkillsDir "autocad-mcp-pro"
$acadSkillSrc = Join-Path $kitDir "skills\autocad-mcp-pro"
if (-not (Test-Path -LiteralPath (Join-Path $acadSkillDir "SKILL.md"))) {
    if (Test-Path -LiteralPath $acadSkillSrc) {
        New-Item -ItemType Directory -Force -Path $SkillsDir | Out-Null
        if (Test-Path -LiteralPath $acadSkillDir) { Remove-Item -LiteralPath $acadSkillDir -Recurse -Force }
        try {
            New-Item -ItemType Junction -Path $acadSkillDir -Target $acadSkillSrc -ErrorAction Stop | Out-Null
            Write-Host "    autocad-mcp-pro skill linked to the kit (single source)"
        }
        catch {
            New-Item -ItemType Directory -Force -Path $acadSkillDir | Out-Null
            Copy-Item -LiteralPath (Join-Path $acadSkillSrc "SKILL.md") -Destination (Join-Path $acadSkillDir "SKILL.md") -Force
            Write-Host "    autocad-mcp-pro skill copied (junction unavailable)"
        }
    }
}

$ProfileDir = Join-Path $DshHome (Join-Path "profiles" $DshProfile)
$ProfilePkg = Join-Path $ProfileDir "package.json"
if (-not (Test-Path -LiteralPath $ProfilePkg)) {
    $profilesRoot = Join-Path $DshHome "profiles"
    $available = @()
    if (Test-Path -LiteralPath $profilesRoot) {
        $available = Get-ChildItem -LiteralPath $profilesRoot -Directory |
            Where-Object { $_.Name -ne "node_modules" } |
            Select-Object -ExpandProperty Name
    }
    throw "dsh profile '$DshProfile' not found under $profilesRoot. Available: $($available -join ', '). Pass -DshProfile <name>."
}

$BundleLink = $null
if ($SkipDshPatch) {
    Write-Host "    skipping profile registration (-SkipDshPatch)"
}
else {
    # Copy the package rather than junction it: a junction into wherever this
    # kit happened to live breaks the moment that directory is moved or cleaned.
    $PkgDest = Join-Path $BaseDir "dsh-sw-cad"
    $sameDir = $false
    if (Test-Path -LiteralPath $PkgDest) {
        $sameDir = ((Resolve-Path -LiteralPath $kitDir).Path -eq (Resolve-Path -LiteralPath $PkgDest).Path)
    }
    if ($sameDir) {
        Write-Host "    package already at $PkgDest"
    }
    else {
        New-Item -ItemType Directory -Force -Path $PkgDest | Out-Null
        & robocopy $kitDir $PkgDest /E /XD ".git" "node_modules" /NFL /NDL /NJH /NJS /NP | Out-Null
        if ($LASTEXITCODE -gt 7) { throw "robocopy failed with exit code $LASTEXITCODE" }
        Write-Host "    copied package -> $PkgDest"
    }

    $bak = "$ProfilePkg.bak-$(Get-Date -Format 'yyyyMMdd-HHmmss')"
    Copy-Item -LiteralPath $ProfilePkg -Destination $bak -Force
    Write-Host "    backup: $bak"

    # The profile nests bundles under dsh.profile; editing that with
    # PSCustomObject is easy to get wrong, so let node do the JSON.
    $BundleLink = "link:" + ($PkgDest -replace '\\', '/')
    $helper = Join-Path $env:TEMP "dsh-sw-cad-register.js"
    $helperSrc = @'
const fs = require("fs");
const pkgPath = process.argv[2];
const linkSpec = process.argv[3];
const name = process.argv[4];
const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8"));
pkg.dependencies = pkg.dependencies || {};
pkg.dependencies[name] = linkSpec;
pkg.dsh = pkg.dsh || {};
pkg.dsh.profile = pkg.dsh.profile || {};
pkg.dsh.profile.bundles = pkg.dsh.profile.bundles || [];
if (pkg.dsh.profile.bundles.indexOf(name) === -1) { pkg.dsh.profile.bundles.push(name); }
fs.writeFileSync(pkgPath, JSON.stringify(pkg, null, 2) + "\n");
console.log("registered " + name + " -> " + linkSpec);
'@
    [System.IO.File]::WriteAllText($helper, $helperSrc, (New-Object System.Text.UTF8Encoding($false)))
    & node $helper $ProfilePkg $BundleLink "dsh-sw-cad"
    if ($LASTEXITCODE -ne 0) { throw "failed to register the bundle in $ProfilePkg" }

    Push-Location -LiteralPath $ProfileDir
    try {
        & pnpm install
        if ($LASTEXITCODE -ne 0) { throw "pnpm install failed in $ProfileDir" }
    }
    finally {
        Pop-Location
    }
    Write-Host "    pnpm install done"
}

# ---------- verify ----------
$acadExe = Join-Path $VenvAcad "Scripts\autocad-mcp.exe"
$swServer = $SwServer
$skillVisible = Join-Path $Junction "solidworks-automation\SKILL.md"
$acadSkillVisible = Join-Path $Junction "autocad-mcp-pro\SKILL.md"
$mustExist = @($acadExe, $swServer, $SkillPinFile, $skillVisible, $acadSkillVisible)
if ($BundleLink) {
    $mustExist += (Join-Path $ProfileDir "node_modules\dsh-sw-cad\package.json")
}
foreach ($f in $mustExist) {
    if (-not (Test-Path -LiteralPath $f)) { throw "verify failed, missing: $f" }
}
& $deliverPy -c "import cad_deliver" *> $null
if ($LASTEXITCODE -ne 0) { throw "verify failed: cad_deliver is not importable in $deliverPy" }

Write-Host ""
Write-Host "=================================================="
Write-Host " Install complete. Everything heavy is on $BaseDir."
Write-Host "   Skills (on-demand entry):"
Write-Host "     - solidworks-automation  (script-based, any COM-capable SW)"
Write-Host "     - autocad-mcp-pro        (MCP discovery mode, any COM-capable AutoCAD)"
Write-Host "   AutoCAD MCP : $acadExe   (6 entry tools, ~1,267 tokens idle)"
Write-Host "   SW MCP      : $pySw $swServer   (3 discovery entries, ~474 tokens idle)"
Write-Host "                 SW_MCP_DISCOVERY=search; full mode is 72 tools, ~26.1k tokens"
if ($BundleLink) {
    Write-Host "   dsh profile : $DshProfile  (bundle dsh-sw-cad -> $BundleLink)"
    Write-Host "                 The plugin adds the two MCP servers when dsh loads it."
    Write-Host ""
    Write-Host " RESTART dsh now. The bundle is read at startup, so the plugin list and"
    Write-Host " the two MCP servers only appear after a restart."
}
else {
    Write-Host "   dsh profile : not registered (-SkipDshPatch)"
}
Write-Host ""
Write-Host " Verify:"
Write-Host "   dsh --profile $DshProfile --dump-config"
Write-Host "   SW self-check: & '$pySw' '$SkillDest\scripts\sw_preflight.py'"
Write-Host ""
Write-Host " Discovery is upstream's now; nothing to rebuild after a skill update."
Write-Host ""
Write-Host " Reminder: start AutoCAD / SolidWorks first (detected by COM, not by version),"
Write-Host " and run dsh/Codex as the SAME Windows user and integrity level as the CAD apps."
Write-Host "=================================================="
