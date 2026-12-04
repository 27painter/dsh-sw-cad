#requires -Version 5.1
<#
.SYNOPSIS
  Check this machine for everything dsh-sw-cad needs, and install whatever is missing.

.DESCRIPTION
  Idempotent: it inspects first and only touches the pieces that are absent or stale,
  so running it twice is a no-op. Safe to hand to an agent.

  Detection covers:
    - Python >= 3.11
    - venv-autocad + the autocad-mcp-pro package (AutoCAD upstream)
    - venv-solidworks + the SolidWorks upstream's dependencies
    - the SolidWorks skill clone
    - the ~/.dsh/skills junction and the two ~/.codex/skills junctions
    - the mcp entries in ~/.dsh/cordis.patch.yml and ~/.codex/config.toml

  Missing core pieces are handed to install.ps1, the full installer. Small ones
  (junctions, config entries) are fixed in place.

  Writes nothing on C: except ~/.dsh and ~/.codex. Never touches AutoCAD,
  SolidWorks or the registry.

.PARAMETER Python
  Base interpreter used to create the venvs. Default: "python" from PATH.
.PARAMETER BaseDir
  Root for all runtime artifacts. Default: D:\cad-agents.
.PARAMETER WorkDir
  AutoCAD working directory, also the MCP ALLOWED_PATHS whitelist. Default: D:\AutoCad.
.PARAMETER Check
  Report only, change nothing. Exit code 0 when everything is in place, 1 otherwise.
.PARAMETER NoDshPatch
  Do not read or rewrite ~/.dsh/cordis.patch.yml. Set this when the two MCP
  servers are registered by the npm bundle patch (dsh plugin add) instead.
.PARAMETER SkipCodex
  Ignore the Codex junctions and config.
.PARAMETER Force
  Passed to install.ps1: rebuild the venvs and re-clone the skill.
.EXAMPLE
  .\bootstrap.ps1 -Check
.EXAMPLE
  .\bootstrap.ps1
.EXAMPLE
  .\bootstrap.ps1 -BaseDir "E:\cad" -WorkDir "E:\AutoCad"
#>
param(
    [string]$Python = "python",
    [string]$BaseDir = "D:\cad-agents",
    [string]$WorkDir = "D:\AutoCad",
    [switch]$Check,
    [switch]$SkipCodex,
    [switch]$NoDshPatch,
    [string]$DshProfile = "desktop",
    [switch]$Force,
    [string]$AutocadVersion = "1.6.0",
    [string]$SkillRef = "2750ac0892fa2854a4495a296ba238a2f2baa83d",
    [string]$SkillZipSha256 = "ad59059e30ce38472ff1609e25dc0aa2becf8b8afd441fd1db9a0d4baae94abf",
    [string]$DeliverVersion = "1.0.1"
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

$VenvAcad    = Join-Path $BaseDir "venv-autocad"
$VenvSw      = Join-Path $BaseDir "venv-solidworks"
$SkillsDir   = Join-Path $BaseDir "dsh-skills"
$SkillDest   = Join-Path $SkillsDir "solidworks-automation"
$SwServer    = Join-Path $SkillDest "mcp-server\server.py"
$SkillPinFile = Join-Path $SkillDest ".pin.json"
$DshHome     = if ($env:DSH_HOME) { $env:DSH_HOME } else { Join-Path $env:USERPROFILE ".dsh" }
$PatchFile   = Join-Path $DshHome "cordis.patch.yml"
$Junction    = Join-Path $DshHome "skills"
$ProfileDir  = Join-Path $DshHome (Join-Path "profiles" $DshProfile)
$CodexHome   = Join-Path $env:USERPROFILE ".codex"
$CodexSkills = Join-Path $CodexHome "skills"
$CodexConfig = Join-Path $CodexHome "config.toml"
$Installer   = Join-Path $PSScriptRoot "install.ps1"
$Snippet     = Join-Path $PSScriptRoot "codex-config.snippet.toml"

$PyAcad = Join-Path $VenvAcad "Scripts\python.exe"
$PySw   = Join-Path $VenvSw   "Scripts\python.exe"
$AcadExe = Join-Path $VenvAcad "Scripts\autocad-mcp.exe"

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

function Add-Item {
    param($Group, $Name, $State, $Detail, $Repair)
    $script:items += [pscustomobject]@{
        Group = $Group; Name = $Name; State = $State; Detail = $Detail; Repair = $Repair
    }
}

function Invoke-NativeQuiet {
    param(
        [Parameter(Mandatory)][string]$FilePath,
        [string[]]$ArgumentList = @()
    )
    $prev = $ErrorActionPreference
    $ErrorActionPreference = "Continue"
    try {
        $global:LASTEXITCODE = 0
        $stdout = & $FilePath @ArgumentList 2>$null
        $code = $LASTEXITCODE
        $lines = if ($null -eq $stdout) { @() } else { @($stdout) }
        return [pscustomobject]@{
            ExitCode = $code
            Stdout   = $lines
        }
    }
    finally {
        $ErrorActionPreference = $prev
    }
}

function Get-DeliverPython {
    # `deliver` runs on the SolidWorks venv when it exists, then the AutoCAD
    # venv, then configured/PATH python. The check must use the same one:
    # asking a bare `python` can pass while deliver, which runs somewhere else,
    # still fails on this machine.
    foreach ($candidate in @($PySw, $PyAcad)) {
        if ($candidate -and (Test-Path -LiteralPath $candidate)) { return $candidate }
    }
    if ($Python) {
        if (Test-Path -LiteralPath $Python) { return $Python }
        $cmd = Get-Command $Python -ErrorAction SilentlyContinue
        if ($cmd) { return $cmd.Source }
    }
    $onPath = Get-Command python -ErrorAction SilentlyContinue
    if ($onPath) { return $onPath.Source }
    return $null
}

function Test-FileContains {
    param([string]$Path, [string[]]$Needles)
    $missing = @()
    if (-not (Test-Path -LiteralPath $Path)) {
        return $Needles
    }
    $text = Get-Content -LiteralPath $Path -Raw -ErrorAction SilentlyContinue
    if ($null -eq $text) { return $Needles }
    foreach ($n in $Needles) {
        if ($text.IndexOf($n) -lt 0) { $missing += $n }
    }
    return $missing
}

function Get-MissingModules {
    param([string]$Py, [string[]]$Modules)
    $list = ($Modules | ForEach-Object { "'" + $_ + "'" }) -join ","
    $code = "import importlib.util as u; print('|'.join([m for m in [$list] if u.find_spec(m) is None]))"
    $out = & $Py -c $code 2>$null
    if ($LASTEXITCODE -ne 0 -or $null -eq $out) { return $Modules }
    $text = ($out -join "").Trim()
    if ($text -eq "") { return @() }
    return $text.Split("|")
}

function Invoke-Detect {
    $script:items = @()

    # 1. Python
    $pyResolved = $null
    if (Test-Path -LiteralPath $Python) {
        $pyResolved = $Python
    }
    else {
        $cmd = Get-Command $Python -ErrorAction SilentlyContinue
        if ($cmd) { $pyResolved = $cmd.Source }
    }
    if (-not $pyResolved) {
        Add-Item "core" "python" "MISSING" "no interpreter found for '$Python'" $null
    }
    else {
        $ver = & $pyResolved -c "import sys; print('%d.%d' % sys.version_info[:2])" 2>$null
        if ($LASTEXITCODE -ne 0 -or -not $ver) {
            Add-Item "core" "python" "MISSING" "'$pyResolved' will not run" $null
        }
        else {
            $parts = $ver.Split(".")
            $okVer = ([int]$parts[0] -gt 3) -or ([int]$parts[0] -eq 3 -and [int]$parts[1] -ge 11)
            if ($okVer) {
                Add-Item "core" "python" "OK" "$ver at $pyResolved" $null
            }
            else {
                Add-Item "core" "python" "MISSING" "$ver is too old, need >= 3.11" $null
            }
        }
    }

    # 2. AutoCAD upstream
    if (-not (Test-Path -LiteralPath $PyAcad)) {
        Add-Item "core" "venv-autocad" "MISSING" $VenvAcad $null
    }
    elseif (-not (Test-Path -LiteralPath $AcadExe)) {
        Add-Item "core" "autocad-mcp-pro" "MISSING" "package not installed in $VenvAcad" $null
    }
    else {
        $pipProbe = Invoke-NativeQuiet -FilePath $PyAcad -ArgumentList @("-m", "pip", "show", "autocad-mcp-pro")
        $verLine = ($pipProbe.Stdout | Select-String -Pattern "^Version:" | Select-Object -First 1)
        if ($pipProbe.ExitCode -eq 0 -and $verLine) {
            $verText = $verLine.Line.Replace("Version:", "").Trim()
            if ($verText -eq $AutocadVersion) {
                Add-Item "core" "autocad-mcp-pro" "OK" "v$verText (pinned)" $null
            }
            else {
                Add-Item "core" "autocad-mcp-pro" "WARN" "v$verText != pinned v$AutocadVersion; fix: $PyAcad -m pip install `"autocad-mcp-pro[full]==$AutocadVersion`"" $null
            }
        }
        else {
            Add-Item "core" "autocad-mcp-pro" "MISSING" "pip show autocad-mcp-pro failed" $null
        }
    }

    # 3. SolidWorks upstream deps
    if (-not (Test-Path -LiteralPath $PySw)) {
        Add-Item "core" "venv-solidworks" "MISSING" $VenvSw $null
    }
    else {
        $missing = @(Get-MissingModules $PySw @("mcp", "fitz", "ezdxf", "win32com"))
        if ($missing.Count -eq 0) {
            Add-Item "core" "sw-dependencies" "OK" "mcp, pymupdf, ezdxf, pywin32 present" $null
        }
        else {
            Add-Item "core" "sw-dependencies" "MISSING" ("missing: " + ($missing -join ", ")) $null
        }
    }

    # 4. SolidWorks skill clone
    if ((Test-Path -LiteralPath $SwServer) -and (Test-Path -LiteralPath (Join-Path $SkillDest "SKILL.md"))) {
        $shortWant = if ($SkillRef.Length -ge 12) { $SkillRef.Substring(0, 12) } else { $SkillRef }
        if (Test-Path -LiteralPath $SkillPinFile) {
            try {
                $pinObj = Get-Content -LiteralPath $SkillPinFile -Raw | ConvertFrom-Json
                $gotCommit = if ($pinObj -and $pinObj.commit) { [string]$pinObj.commit } else { "" }
                if ($gotCommit -eq $SkillRef) {
                    Add-Item "core" "sw-skill" "OK" "$shortWant (pinned) at $SkillDest" $null
                }
                else {
                    $shortGot = if ($gotCommit.Length -ge 12) { $gotCommit.Substring(0, 12) } elseif ($gotCommit) { $gotCommit } else { "(unknown)" }
                    Add-Item "core" "sw-skill" "WARN" "commit $shortGot != pinned $shortWant at $SkillDest; fix: dsh-sw-cad install --force" $null
                }
            }
            catch {
                Add-Item "core" "sw-skill" "WARN" "unreadable .pin.json (pinned $shortWant) at $SkillDest; fix: dsh-sw-cad install --force" $null
            }
        }
        elseif (Test-Path -LiteralPath (Join-Path $SkillDest ".git")) {
            $gitProbe = Invoke-NativeQuiet -FilePath "git" -ArgumentList @("-C", $SkillDest, "rev-parse", "HEAD")
            $head = (($gitProbe.Stdout | Select-Object -First 1) -as [string])
            if ($head) { $head = $head.Trim() } else { $head = "" }
            if ($gitProbe.ExitCode -eq 0 -and $head -eq $SkillRef) {
                Add-Item "core" "sw-skill" "OK" "$shortWant (pinned, git) at $SkillDest" $null
            }
            else {
                $shortGot = if ($head.Length -ge 12) { $head.Substring(0, 12) } elseif ($head) { $head } else { "(unknown)" }
                Add-Item "core" "sw-skill" "WARN" "git commit $shortGot != pinned $shortWant at $SkillDest; fix: dsh-sw-cad install --force" $null
            }
        }
        else {
            Add-Item "core" "sw-skill" "WARN" "unverified (no .pin.json, pinned $shortWant) at $SkillDest; fix: dsh-sw-cad install" $null
        }
    }
    else {
        Add-Item "core" "sw-skill" "MISSING" $SkillDest $null
    }

    # 4b. The delivery check now lives in cad-deliver-mcp. Without it
    # `dsh-sw-cad deliver` can only refuse. It sits in the light group because
    # fixing it is one pip command, not an upstream install: putting it in core
    # would drag the whole installer along for a single package.
    $deliverPy = Get-DeliverPython
    if (-not $deliverPy) {
        Add-Item "light" "cad-deliver" "MISSING" "no interpreter available to check (see python above)" $null
    }
    else {
        # `python -c` writes a traceback to stderr when the import fails, and
        # PowerShell would surface that as a native-command error and stop the
        # script. Swallow every stream and read the exit code instead.
        $deliverOk = $false
        try {
            & $deliverPy -c "import cad_deliver" *> $null
            $deliverOk = ($LASTEXITCODE -eq 0)
        }
        catch {
            $deliverOk = $false
        }

        if ($deliverOk) {
            $deliverVerRaw = $null
            try {
                $deliverVerRaw = (& $deliverPy -c "import cad_deliver; print(cad_deliver.__version__)" 2>$null)
            }
            catch {
                $deliverVerRaw = $null
            }
            $deliverVer = if ($null -ne $deliverVerRaw) { (($deliverVerRaw) -join "").Trim() } else { "" }
            if ([string]::IsNullOrWhiteSpace($deliverVer)) {
                Add-Item "light" "cad-deliver" "WARN" "version unknown (pinned v$DeliverVersion) at $deliverPy; fix: $deliverPy -m pip install `"$DeliverSpec`"" $null
            }
            elseif ($deliverVer -eq $DeliverVersion) {
                Add-Item "light" "cad-deliver" "OK" "v$deliverVer (pinned) at $deliverPy" $null
            }
            else {
                Add-Item "light" "cad-deliver" "WARN" "v$deliverVer != pinned v$DeliverVersion at $deliverPy; fix: $deliverPy -m pip install `"$DeliverSpec`"" $null
            }
        }
        else {
            Add-Item "light" "cad-deliver" "MISSING" "not importable in $deliverPy; fix: $deliverPy -m pip install `"$DeliverSpec`"" $null
        }
    }

    # 5. dsh skills junction
    $swVisible = Join-Path $Junction "solidworks-automation\SKILL.md"
    $acadVisible = Join-Path $Junction "autocad-mcp-pro\SKILL.md"
    if ((Test-Path -LiteralPath $swVisible) -and (Test-Path -LiteralPath $acadVisible)) {
        Add-Item "light" "dsh-skills-junction" "OK" $Junction $null
    }
    else {
        Add-Item "light" "dsh-skills-junction" "MISSING" $Junction $null
    }

    # 6. dsh profile registration. The profile composes its tree from
    #    profiles/<name>/package.json, not from the global cordis.patch.yml, so
    #    that is what has to carry the bundle. Checking the global patch here is
    #    what made the plugin look missing while the profile was fine.
    if (-not $NoDshPatch) {
        $profilePkg = Join-Path $ProfileDir "package.json"
        $profileLink = Join-Path $ProfileDir "node_modules\dsh-sw-cad"
        if (-not (Test-Path -LiteralPath $profilePkg)) {
            Add-Item "light" "dsh-config" "MISSING" "no package.json in profile '$DshProfile'" $null
        }
        else {
            $registered = Test-FileContains $profilePkg @('"dsh-sw-cad"')
            if ($registered.Count -eq 0 -and (Test-Path -LiteralPath $profileLink)) {
                Add-Item "light" "dsh-config" "OK" $profilePkg $null
            }
            elseif ($registered.Count -eq 0) {
                Add-Item "light" "dsh-config" "MISSING" "bundle not linked into profile '$DshProfile'" $null
            }
            else {
                Add-Item "light" "dsh-config" "MISSING" "dsh-sw-cad missing from profile '$DshProfile' bundles" $null
            }
        }
    }

    if ($SkipCodex) {
        return
    }

    # 7/8. Codex wiring comes in two shapes, and both are valid:
    #   (a) the plugin -- a marketplace entry plus [plugins."dsh-sw-cad@..."].
    #       It ships its own skills and its own MCP entries, so nothing needs to
    #       be junctioned or appended to config.toml;
    #   (b) the manual layout -- junctions into ~/.codex/skills plus
    #       [mcp_servers.autocad] / [mcp_servers.solidworks] in config.toml.
    # Checking only (b) made `doctor` report a permanent false MISSING on every
    # plugin install, which turned a check that must stay meaningful into noise.
    $codexPlugin = $false
    if (Test-Path -LiteralPath $CodexConfig) {
        $cfgText = Get-Content -LiteralPath $CodexConfig -Raw -ErrorAction SilentlyContinue
        if ($cfgText -match '(?m)^\[plugins\."dsh-sw-cad@[^"]+"\]' -or
            $cfgText -match '(?m)^\[marketplaces\.dsh-sw-cad\]') {
            $codexPlugin = $true
        }
    }

    if ($codexPlugin) {
        Add-Item "light" "codex-plugin" "OK" "installed as a Codex plugin; skills and MCP entries come from the plugin" $null
    }
    else {
        # 7. Codex junctions
        $cSw = Join-Path $CodexSkills "solidworks-automation\SKILL.md"
        $cAcad = Join-Path $CodexSkills "autocad-mcp-pro\SKILL.md"
        if ((Test-Path -LiteralPath $cSw) -and (Test-Path -LiteralPath $cAcad)) {
            Add-Item "light" "codex-skills-junction" "OK" $CodexSkills $null
        }
        else {
            Add-Item "light" "codex-skills-junction" "MISSING" $CodexSkills $null
        }

        # 8. Codex config entries
        $needCodex = @("[mcp_servers.autocad]", "[mcp_servers.solidworks]")
        $missCodex = @(Test-FileContains $CodexConfig $needCodex)
        if ($missCodex.Count -eq 0) {
            Add-Item "light" "codex-config" "OK" $CodexConfig $null
        }
        else {
            Add-Item "light" "codex-config" "MISSING" ("absent: " + ($missCodex -join ", ")) $null
        }
    }

    # 9. upstream fixes this bundle depends on (see patches/README.md)
    $patchScript = Join-Path $PSScriptRoot "patches\apply_patches.py"
    if (-not (Test-Path -LiteralPath $patchScript)) {
        Add-Item "light" "upstream-patches" "MISSING" "patches/apply_patches.py is missing" $null
    }
    elseif (-not (Test-Path -LiteralPath $PyAcad)) {
        Add-Item "light" "upstream-patches" "MISSING" "needs venv-autocad first" $null
    }
    else {
        $patchOut = & $PyAcad $patchScript --base $BaseDir --check 2>&1
        if ($LASTEXITCODE -eq 0) {
            Add-Item "light" "upstream-patches" "OK" "all applied" $null
        }
        else {
            $pending = @($patchOut | Where-Object { $_ -match '^\[(PATCHED|DRIFT|SKIP)' })
            Add-Item "light" "upstream-patches" "MISSING" (($pending -join "; ")) $null
        }
    }
}

function Show-Items {
    foreach ($i in $script:items) {
        Write-Host ("  [{0,-7}] {1,-22} {2}" -f $i.State, $i.Name, $i.Detail)
    }
}

function Invoke-Installer {
    if (-not (Test-Path -LiteralPath $Installer)) { throw "install.ps1 not found next to bootstrap.ps1" }
    & $Installer -BaseDir $BaseDir -WorkDir $WorkDir -Python $Python -Force:$Force -SkipDshPatch:$NoDshPatch -DshProfile $DshProfile -AutocadVersion $AutocadVersion -SkillRef $SkillRef -SkillZipSha256 $SkillZipSha256 -DeliverVersion $DeliverVersion
}

function Repair-Patches {
    $patchScript = Join-Path $PSScriptRoot "patches\apply_patches.py"
    & $PyAcad $patchScript --base $BaseDir
    if ($LASTEXITCODE -ne 0) {
        Write-Host "  one or more patches no longer match the installed upstream."
        Write-Host "  Check whether upstream shipped the fix; see patches/README.md for the PR links."
    }
}

function Repair-DshJunction {
    New-Item -ItemType Directory -Force -Path $DshHome | Out-Null
    New-Item -ItemType Directory -Force -Path $SkillsDir | Out-Null
    if (Test-Path -LiteralPath $Junction) {
        Write-Host "  $Junction exists but does not resolve; remove it and re-run with -Force"
        return
    }
    New-Item -ItemType Junction -Path $Junction -Target $SkillsDir | Out-Null
    Write-Host "  junctioned $Junction -> $SkillsDir"
}

function Repair-CodexJunction {
    New-Item -ItemType Directory -Force -Path $CodexSkills | Out-Null
    foreach ($pair in @(
            @("solidworks-automation", (Join-Path $SkillsDir "solidworks-automation")),
            @("autocad-mcp-pro", (Join-Path $SkillsDir "autocad-mcp-pro")))) {
        $link = Join-Path $CodexSkills $pair[0]
        if (-not (Test-Path -LiteralPath $link)) {
            New-Item -ItemType Junction -Path $link -Target $pair[1] | Out-Null
            Write-Host "  junctioned $link -> $($pair[1])"
        }
    }
}

function Repair-CodexConfig {
    if (-not (Test-Path -LiteralPath $Snippet)) { throw "codex-config.snippet.toml not found" }
    New-Item -ItemType Directory -Force -Path $CodexHome | Out-Null
    if (Test-Path -LiteralPath $CodexConfig) {
        $bak = "$CodexConfig.bak-$(Get-Date -Format 'yyyyMMdd-HHmmss')"
        Copy-Item -LiteralPath $CodexConfig -Destination $bak -Force
        Write-Host "  backup: $bak"
        $existing = Get-Content -LiteralPath $CodexConfig -Raw
        if ($existing -and -not $existing.EndsWith("`n")) {
            Add-Content -LiteralPath $CodexConfig -Value ""
        }
    }
    Add-Content -LiteralPath $CodexConfig -Value ""
    Add-Content -LiteralPath $CodexConfig -Value "# --- appended by dsh-sw-cad/bootstrap.ps1 ---"
    Get-Content -LiteralPath $Snippet | Add-Content -LiteralPath $CodexConfig
    Write-Host "  appended $Snippet to $CodexConfig"
}

function Repair-DeliverCore {
    $py = Get-DeliverPython
    if (-not $py) {
        Write-Host "  no interpreter to install into; fix the python check first"
        return
    }
    Write-Host "  installing $DeliverSpec into $py"
    # Pinned to the validated version in lib/upstream.json.
    & $py -m pip install --quiet --disable-pip-version-check $DeliverSpec
    if ($LASTEXITCODE -ne 0) {
        Write-Host "  pip install failed; install it by hand into ${py}:"
        Write-Host "    $py -m pip install `"$DeliverSpec`""
    }
}

# ---------------------------------------------------------------- main

Write-Host ""
Write-Host "dsh-sw-cad bootstrap -- BaseDir $BaseDir"
Write-Host ""

Invoke-Detect
Write-Host "Before:"
Show-Items

$coreBad = @($script:items | Where-Object { $_.Group -eq "core" -and $_.State -ne "OK" })
$lightBad = @($script:items | Where-Object { $_.Group -eq "light" -and $_.State -ne "OK" })

if ($Check) {
    Write-Host ""
    if ($coreBad.Count -eq 0 -and $lightBad.Count -eq 0) {
        Write-Host "Everything is in place."
        exit 0
    }
    $wouldFix = (($coreBad + $lightBad) | ForEach-Object { $_.Name }) -join ", "
    Write-Host "Would fix: $wouldFix"
    exit 1
}

if ($coreBad.Count -gt 0) {
    Write-Host ""
    Write-Host "Installing the missing upstream pieces:"
    Invoke-Installer
    Invoke-Detect
}

# light repairs, in dependency order
$fixOrder = @("cad-deliver", "dsh-skills-junction", "dsh-config",
              "codex-skills-junction", "codex-config", "upstream-patches")
foreach ($name in $fixOrder) {
    $item = $script:items | Where-Object { $_.Name -eq $name -and $_.State -ne "OK" } | Select-Object -First 1
    if (-not $item) { continue }
    Write-Host ""
    Write-Host "Fixing $name ($($item.State)):"
    switch ($name) {
        "cad-deliver" { Repair-DeliverCore }
        "dsh-skills-junction" { Repair-DshJunction }
        "dsh-config" { Invoke-Installer }
        "codex-skills-junction" { Repair-CodexJunction }
        "codex-config" { Repair-CodexConfig }
        "upstream-patches" { Repair-Patches }
    }
    Invoke-Detect
}

Invoke-Detect
Write-Host ""
Write-Host "After:"
Show-Items
Write-Host ""

$remaining = @($script:items | Where-Object { $_.State -ne "OK" })
if ($remaining.Count -gt 0) {
    Write-Host ("Still unresolved: " + (($remaining | ForEach-Object { $_.Name }) -join ", "))
    Write-Host "See the Troubleshooting section of README.md."
    exit 1
}

Write-Host "All set. Next:"
Write-Host "  pnpm dsh --profile headless --dump-config"
Write-Host "  codex mcp list"
Write-Host "  start AutoCAD / SolidWorks as the same Windows user as your agent"
Write-Host ""
exit 0
