<#
.SYNOPSIS
    Create a clean Unreal Engine 5 milestone archive snapshot in a Cloud Drive backup folder.

.DESCRIPTION
    Copies a clean, recoverable snapshot of an Unreal Engine 5 project into:
        <ArchiveRoot>\<ProjectName>\<ProjectName>_<Version>_<YYYYMMDD>_<Label>\
    Automatically excludes build/runtime caches (Saved, Intermediate, DerivedDataCache,
    Binaries, .git, IDE files, .Aura) while preserving .uproject, Source, Config, Content,
    Plugins source/content, and project scripts/docs.

    Generates ARCHIVE_MANIFEST.txt inside the archive with exact Git metadata and recovery
    instructions, appends to <ArchiveRoot>\<ProjectName>\ARCHIVE_INDEX.md, and optionally
    creates a matching annotated Git tag.

.EXAMPLE
    .\archive-ue-milestone.ps1 -ProjectDir "E:\Unreal_Projects\MyGame" -ArchiveRoot "E:\Unreal_Projects\00_ProjectBackup" -Version "v0.1" -Label "baseline" -CreateGitTag
#>

[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)]
    [string]$ProjectDir,

    [string]$ArchiveRoot = "",

    [Parameter(Mandatory = $true)]
    [string]$Version,

    [Parameter(Mandatory = $true)]
    [string]$Label,

    [string]$ProjectName = "",

    [string]$Notes = "",

    [switch]$CreateGitTag,

    [switch]$AllowDirty,

    [switch]$DryRun
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

function Write-Utf8NoBom {
    param(
        [Parameter(Mandatory = $true)]
        [string]$Path,
        [Parameter(Mandatory = $true)]
        [string]$Content
    )
    $enc = New-Object System.Text.UTF8Encoding($false)
    [System.IO.File]::WriteAllText($Path, $Content, $enc)
}

function Append-Utf8NoBom {
    param(
        [Parameter(Mandatory = $true)]
        [string]$Path,
        [Parameter(Mandatory = $true)]
        [string]$Content
    )
    $enc = New-Object System.Text.UTF8Encoding($false)
    [System.IO.File]::AppendAllText($Path, $Content, $enc)
}

# 1. Resolve ArchiveRoot
if ([string]::IsNullOrWhiteSpace($ArchiveRoot)) {
    if (-not [string]::IsNullOrWhiteSpace($env:UE_ARCHIVE_ROOT)) {
        $ArchiveRoot = $env:UE_ARCHIVE_ROOT
    } else {
        throw "ArchiveRoot is required. Pass -ArchiveRoot or set environment variable UE_ARCHIVE_ROOT."
    }
}

# 2. Validate UE ProjectDir
$ProjectDir = (Resolve-Path -LiteralPath $ProjectDir).Path
$uprojectFiles = @(Get-ChildItem -LiteralPath $ProjectDir -Filter "*.uproject" -File)
if ($uprojectFiles.Count -eq 0) {
    throw "No .uproject file found in '$ProjectDir'."
}
$uprojectFile = $uprojectFiles[0]
$uprojectJson = Get-Content -LiteralPath $uprojectFile.FullName -Raw -Encoding UTF8 | ConvertFrom-Json
$engineAssoc = if ($uprojectJson.EngineAssociation) { [string]$uprojectJson.EngineAssociation } else { "Unknown" }

if ([string]::IsNullOrWhiteSpace($ProjectName)) {
    $ProjectName = (Get-Item -LiteralPath $ProjectDir).Name
}

# Sanitize Version and Label for folder naming
$safeVersion = ($Version.Trim() -replace '[^\w\.\-]', '-')
$safeLabel = ($Label.Trim() -replace '[^\w\.\-\p{IsCJKUnifiedIdeographs}]', '-')
$safeLabel = ($safeLabel -replace '-+', '-').Trim('-')
if ([string]::IsNullOrWhiteSpace($safeVersion) -or [string]::IsNullOrWhiteSpace($safeLabel)) {
    throw "Version and Label must contain valid path characters."
}

# Compute Asia/Shanghai date stamp
$tz = [System.TimeZoneInfo]::FindSystemTimeZoneById("China Standard Time")
$nowChina = [System.TimeZoneInfo]::ConvertTimeFromUtc([DateTime]::UtcNow, $tz)
$dateStamp = $nowChina.ToString("yyyyMMdd")
$timestampIso = $nowChina.ToString("yyyy-MM-dd HH:mm:ss") + " +08:00"

$projectArchiveGroup = Join-Path $ArchiveRoot $ProjectName
$archiveFolderName = "${ProjectName}_${safeVersion}_${dateStamp}_${safeLabel}"
$targetDir = Join-Path $projectArchiveGroup $archiveFolderName

if (Test-Path -LiteralPath $targetDir) {
    throw "Target archive directory already exists: '$targetDir'. Use a new Version or Label to avoid overwriting an existing milestone."
}

# 3. Inspect Git repository state (if present)
$gitInfo = [ordered]@{
    IsGitRepo    = $false
    Branch       = "N/A"
    CommitSha    = "N/A"
    ShortSha     = "N/A"
    CommitDate   = "N/A"
    CommitMsg    = "N/A"
    RemoteOrigin = "N/A"
    DirtyCount   = 0
    LfsFileCount = 0
    CreatedTag   = "None"
}

$gitDir = Join-Path $ProjectDir ".git"
if ((Test-Path -LiteralPath $gitDir) -and (Get-Command git -ErrorAction SilentlyContinue)) {
    $gitInfo.IsGitRepo = $true
    $statusLines = @(& git -C $ProjectDir status --porcelain)
    $gitInfo.DirtyCount = $statusLines.Count

    if ($gitInfo.DirtyCount -gt 0 -and -not $AllowDirty) {
        $preview = ($statusLines | Select-Object -First 10) -join "`n  "
        throw "Git working tree has $($gitInfo.DirtyCount) uncommitted change(s). Commit before archiving so the milestone maps 1:1 to a Git commit (or pass -AllowDirty).`n  $preview"
    }

    $prevEap = $ErrorActionPreference
    $ErrorActionPreference = "Continue"
    $headCheck = & git -C $ProjectDir rev-parse --verify HEAD 2>$null
    $headExit = $LASTEXITCODE
    $ErrorActionPreference = $prevEap
    if ($headExit -eq 0 -and $headCheck) {
        $gitInfo.Branch = (& git -C $ProjectDir rev-parse --abbrev-ref HEAD).Trim()
        $gitInfo.CommitSha = $headCheck.Trim()
        $gitInfo.ShortSha = (& git -C $ProjectDir rev-parse --short HEAD).Trim()
        $gitInfo.CommitDate = (& git -C $ProjectDir show -s --format=%ci HEAD).Trim()
        $gitInfo.CommitMsg = (& git -C $ProjectDir show -s --format=%s HEAD).Trim()
        $remotes = @(& git -C $ProjectDir remote)
        if ($remotes -contains "origin") {
            $remoteUrl = & git -C $ProjectDir remote get-url origin
            if ($LASTEXITCODE -eq 0 -and $remoteUrl) {
                $gitInfo.RemoteOrigin = $remoteUrl.Trim()
            }
        }
        if (Get-Command git-lfs -ErrorAction SilentlyContinue) {
            $gitInfo.LfsFileCount = (@(& git -C $ProjectDir lfs ls-files)).Count
        }
    }
}

# 4. Calculate clean vs excluded sizes (top-level & plugin caches)
$excludedTopDirs = @(
    "Saved",
    "Intermediate",
    "DerivedDataCache",
    "Binaries",
    ".git",
    ".vs",
    ".vscode",
    ".idea",
    ".Aura",
    ".clangd",
    "Releases",
    "StagedBuilds"
)

$excludedDirPaths = New-Object System.Collections.Generic.List[string]
foreach ($d in $excludedTopDirs) {
    $full = Join-Path $ProjectDir $d
    if (Test-Path -LiteralPath $full) {
        $excludedDirPaths.Add($full)
    }
}
$devContent = Join-Path $ProjectDir "Content\Developers"
if (Test-Path -LiteralPath $devContent) { $excludedDirPaths.Add($devContent) }
$buildReceipts = Join-Path $ProjectDir "Build\Receipts"
if (Test-Path -LiteralPath $buildReceipts) { $excludedDirPaths.Add($buildReceipts) }

# Also exclude plugin caches explicitly by full path (never matches arbitrary Content subfolders)
$pluginsRoot = Join-Path $ProjectDir "Plugins"
if (Test-Path -LiteralPath $pluginsRoot) {
    Get-ChildItem -LiteralPath $pluginsRoot -Directory -ErrorAction SilentlyContinue | ForEach-Object {
        foreach ($sub in @("Binaries", "Intermediate", "DerivedDataCache", "Saved")) {
            $pSub = Join-Path $_.FullName $sub
            if (Test-Path -LiteralPath $pSub) {
                $excludedDirPaths.Add($pSub)
            }
        }
    }
}

$excludedFileGlobs = @(
    "*.sln", "*.suo", "*.opensdf", "*.sdf", "*.VC.db", "*.VC.opendb",
    "*.db-shm", "*.db-wal", "compile_commands.json",
    "*.tmp", "*.bak", "*.dmp", "*.utrace",
    "Thumbs.db", "desktop.ini", ".DS_Store"
)

Write-Host "[INFO] Scanning source directory sizes..."
$excludedBytes = [int64]0
foreach ($exPath in $excludedDirPaths) {
    $s = (Get-ChildItem -LiteralPath $exPath -Recurse -File -Force -ErrorAction SilentlyContinue | Measure-Object -Property Length -Sum).Sum
    if ($s) { $excludedBytes += [int64]$s }
}

$cleanBytes = [int64]0
$cleanFileCount = 0
Get-ChildItem -LiteralPath $ProjectDir -Force -ErrorAction SilentlyContinue | ForEach-Object {
    if ($_.PSIsContainer) {
        if ($excludedTopDirs -notcontains $_.Name) {
            $files = Get-ChildItem -LiteralPath $_.FullName -Recurse -File -Force -ErrorAction SilentlyContinue | Where-Object {
                $full = $_.FullName
                $skip = $false
                foreach ($ex in $excludedDirPaths) {
                    if ($full.StartsWith($ex + "\", [System.StringComparison]::OrdinalIgnoreCase)) {
                        $skip = $true; break
                    }
                }
                -not $skip
            }
            foreach ($f in $files) {
                $cleanBytes += $f.Length
                $cleanFileCount++
            }
        }
    } else {
        $matchEx = $false
        foreach ($g in $excludedFileGlobs) {
            if ($_.Name -like $g) { $matchEx = $true; break }
        }
        if (-not $matchEx) {
            $cleanBytes += $_.Length
            $cleanFileCount++
        }
    }
}

$cleanGB = [math]::Round($cleanBytes / 1GB, 2)
$cleanMB = [math]::Round($cleanBytes / 1MB, 2)
$excludedGB = [math]::Round($excludedBytes / 1GB, 2)

# Check destination drive free space
$targetDriveLetter = ([System.IO.Path]::GetPathRoot($ArchiveRoot)).Substring(0, 1)
$driveInfo = Get-PSDrive -Name $targetDriveLetter
$requiredBytes = [int64]($cleanBytes * 1.15) + 1GB
$freeGB = [math]::Round($driveInfo.Free / 1GB, 2)

Write-Host "[PLAN] Project       : $ProjectName (UE $engineAssoc)"
Write-Host "[PLAN] Source        : $ProjectDir"
Write-Host "[PLAN] Destination   : $targetDir"
Write-Host "[PLAN] Clean Size    : $cleanGB GB ($cleanMB MB, $cleanFileCount files)"
Write-Host "[PLAN] Excluded Cache: $excludedGB GB skipped (Saved/Intermediate/Binaries/.git/...)"
Write-Host "[PLAN] Drive Free    : $freeGB GB on ${targetDriveLetter}:"
Write-Host "[PLAN] Git HEAD      : $($gitInfo.Branch) @ $($gitInfo.ShortSha) (dirty=$($gitInfo.DirtyCount), LFS=$($gitInfo.LfsFileCount))"

if ($driveInfo.Free -lt $requiredBytes) {
    throw "Insufficient free space on ${targetDriveLetter}: ($freeGB GB free, need at least $([math]::Round($requiredBytes/1GB, 2)) GB)."
}

if ($DryRun) {
    Write-Host "[DRY-RUN] Validation succeeded. No files were copied."
    return
}

# 5. Create optional Git tag first so ARCHIVE_MANIFEST records the exact tag
if ($CreateGitTag) {
    if (-not $gitInfo.IsGitRepo -or $gitInfo.CommitSha -eq "N/A") {
        throw "Cannot create Git tag: '$ProjectDir' is not a committed Git repository."
    }
    $tagName = "${safeVersion}-${safeLabel}"
    $existingTag = & git -C $ProjectDir tag -l $tagName
    if ($existingTag) {
        throw "Git tag '$tagName' already exists. Choose a new Version or Label."
    }
    $tagMsg = "Milestone archive $archiveFolderName ($timestampIso)"
    if (-not [string]::IsNullOrWhiteSpace($Notes)) {
        $tagMsg += "`n`n$Notes"
    }
    & git -C $ProjectDir tag -a $tagName -m $tagMsg
    if ($LASTEXITCODE -ne 0) {
        throw "Failed to create Git tag '$tagName'."
    }
    $gitInfo.CreatedTag = $tagName
    Write-Host "[OK] Created annotated Git tag: $tagName"
}

# 6. Execute clean snapshot copy via Robocopy
New-Item -ItemType Directory -Path $targetDir -Force | Out-Null

$roboArgs = @(
    $ProjectDir,
    $targetDir,
    "/E",
    "/MT:16",
    "/R:2",
    "/W:2",
    "/XJ",
    "/NP",
    "/NDL",
    "/NFL"
)

if ($excludedDirPaths.Count -gt 0) {
    $roboArgs += "/XD"
    foreach ($ex in $excludedDirPaths) {
        $roboArgs += $ex
    }
}

$roboArgs += "/XF"
foreach ($g in $excludedFileGlobs) {
    $roboArgs += $g
}

Write-Host "[INFO] Copying clean milestone snapshot with robocopy..."
& robocopy @roboArgs | Out-Null
$rc = $LASTEXITCODE
if ($rc -ge 8) {
    throw "robocopy failed with exit code $rc. Partial archive at '$targetDir' should be inspected or removed."
}
Write-Host "[OK] Robocopy finished with exit code $rc (0-7 = success)."

# 7. Verify archived file count & size
$archivedStats = Get-ChildItem -LiteralPath $targetDir -Recurse -File -Force -ErrorAction SilentlyContinue | Measure-Object -Property Length -Sum
$archivedCount = $archivedStats.Count
$archivedBytes = if ($archivedStats.Sum) { [int64]$archivedStats.Sum } else { [int64]0 }
$archivedGB = [math]::Round($archivedBytes / 1GB, 2)
$archivedMB = [math]::Round($archivedBytes / 1MB, 2)

# 8. Write ARCHIVE_MANIFEST.txt inside the archived snapshot
$manifestPath = Join-Path $targetDir "ARCHIVE_MANIFEST.txt"
$manifestLines = @(
    "==============================================================================",
    "UNREAL ENGINE 5 MILESTONE ARCHIVE MANIFEST",
    "==============================================================================",
    "Archive Name      : $archiveFolderName",
    "Archived At       : $timestampIso",
    "Project Name      : $ProjectName",
    "Project File      : $($uprojectFile.Name)",
    "Engine Association: $engineAssoc",
    "Source Directory  : $ProjectDir",
    "Archive Directory : $targetDir",
    "",
    "--- Size & Content Summary ---",
    "Archived Files    : $archivedCount",
    "Archived Size     : $archivedGB GB ($archivedMB MB)",
    "Excluded Caches   : $excludedGB GB skipped (Saved, Intermediate, DerivedDataCache, Binaries, .git, IDE, .Aura)",
    "",
    "--- Git State ---",
    "Git Repository    : $($gitInfo.IsGitRepo)",
    "Branch            : $($gitInfo.Branch)",
    "Commit SHA        : $($gitInfo.CommitSha)",
    "Commit Date       : $($gitInfo.CommitDate)",
    "Commit Subject    : $($gitInfo.CommitMsg)",
    "Milestone Tag     : $($gitInfo.CreatedTag)",
    "Dirty File Count  : $($gitInfo.DirtyCount)",
    "Git LFS Files     : $($gitInfo.LfsFileCount)",
    "Remote Origin     : $($gitInfo.RemoteOrigin)",
    "",
    "--- Milestone Notes ---",
    $(if ([string]::IsNullOrWhiteSpace($Notes)) { "(none)" } else { $Notes }),
    "",
    "--- Recovery Guide ---",
    "1. Copy this folder to your local UE workspace drive (avoid editing directly inside Cloud Drive sync folders).",
    "2. Right-click $($uprojectFile.Name) -> 'Generate Visual Studio project files' (or double-click to rebuild Binaries).",
    "3. First launch automatically regenerates Intermediate/ and DerivedDataCache/."
)
Write-Utf8NoBom -Path $manifestPath -Content (($manifestLines -join "`r`n") + "`r`n")

# 9. Update project ARCHIVE_INDEX.md ledger
$indexPath = Join-Path $projectArchiveGroup "ARCHIVE_INDEX.md"
if (-not (Test-Path -LiteralPath $indexPath)) {
    $header = @(
        "# $ProjectName Milestone Archive Index",
        "",
        "| Date (+08:00) | Archive Folder | Git Commit | Git Tag | Files | Size (GB) | Cache Saved (GB) | Notes |",
        "| :--- | :--- | :--- | :--- | ---: | ---: | ---: | :--- |",
        ""
    ) -join "`r`n"
    Write-Utf8NoBom -Path $indexPath -Content $header
}
$safeNotes = if ([string]::IsNullOrWhiteSpace($Notes)) { "-" } else { ($Notes -replace '\|', '/' -replace "`r?`n", ' ') }
$row = "| $timestampIso | ``$archiveFolderName`` | ``$($gitInfo.ShortSha)`` | ``$($gitInfo.CreatedTag)`` | $archivedCount | $archivedGB | $excludedGB | $safeNotes |`r`n"
Append-Utf8NoBom -Path $indexPath -Content $row

Write-Host "[DONE] Milestone archive created successfully!"
Write-Host "       Archive  : $targetDir"
Write-Host "       Manifest : $manifestPath"
Write-Host "       Index    : $indexPath"
Write-Host "       Files    : $archivedCount ($archivedGB GB; saved $excludedGB GB of caches)"
