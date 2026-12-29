<#
.SYNOPSIS
    Initialize or configure an Unreal Engine 5 project with Git + full Git LFS
    (optimized for Azure DevOps unlimited private Git LFS, compatible with any Git LFS host).

.DESCRIPTION
    Creates UTF-8 (no BOM) UE5 .gitignore and .gitattributes (without 'lockable' so
    solo UE Editor / MCP / Python saves are never blocked by read-only locks), configures
    Windows long paths, UTF-8 path display, and Azure DevOps credential/LFS tuning, and
    optionally creates the initial baseline commit and binds/pushes a remote repository.

.EXAMPLE
    .\init-ue-git-lfs.ps1 -ProjectDir "<path-to-ue-project>" -InitialCommit

.EXAMPLE
    .\init-ue-git-lfs.ps1 -ProjectDir "<path-to-ue-project>" -RemoteUrl "https://dev.azure.com/<org>/<proj>/_git/<repo>" -Push
#>

[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)]
    [string]$ProjectDir,

    [string]$Branch = "main",

    [string]$RemoteUrl = "",

    [switch]$InitialCommit,

    [string]$CommitMessage = "chore: initialize UE5 Git + Git LFS baseline",

    [switch]$Push,

    [switch]$ForceTemplates
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

function Invoke-Git {
    param(
        [Parameter(Mandatory = $true)]
        [string[]]$GitArgs
    )
    & git -C $ProjectDir @GitArgs
    if ($LASTEXITCODE -ne 0) {
        throw "git command failed (exit $LASTEXITCODE): git $($GitArgs -join ' ')"
    }
}

function Write-Utf8NoBom {
    param(
        [Parameter(Mandatory = $true)]
        [string]$Path,
        [Parameter(Mandatory = $true)]
        [string]$Content
    )
    $normalized = $Content -replace "`r`n", "`n"
    $enc = New-Object System.Text.UTF8Encoding($false)
    [System.IO.File]::WriteAllText($Path, $normalized, $enc)
}

# 1. Validate environment and target UE project
if (-not (Get-Command git -ErrorAction SilentlyContinue)) {
    throw "git is not installed or not on PATH."
}
if (-not (Get-Command git-lfs -ErrorAction SilentlyContinue)) {
    throw "git-lfs is not installed or not on PATH. Install Git LFS before running this script."
}

$resolvedDir = (Resolve-Path -LiteralPath $ProjectDir).Path
$ProjectDir = $resolvedDir

$uprojectFiles = @(Get-ChildItem -LiteralPath $ProjectDir -Filter "*.uproject" -File)
if ($uprojectFiles.Count -eq 0) {
    throw "No .uproject file found in '$ProjectDir'. Aborting to prevent initializing the wrong directory."
}
$projectFile = $uprojectFiles[0].Name
Write-Host "[INFO] Target UE project: $projectFile ($ProjectDir)"

# 2. Initialize Git repo (idempotent)
$gitDir = Join-Path $ProjectDir ".git"
if (-not (Test-Path -LiteralPath $gitDir)) {
    Write-Host "[INFO] Initializing new Git repository on branch '$Branch'..."
    Invoke-Git @("init", "-b", $Branch)
} else {
    Write-Host "[INFO] Existing Git repository detected."
}

# 3. Configure UE5 + Windows + Azure DevOps Git LFS settings locally
Write-Host "[INFO] Applying local Git / Git LFS settings..."
Invoke-Git @("config", "--local", "core.longpaths", "true")
Invoke-Git @("config", "--local", "core.quotepath", "false")
Invoke-Git @("config", "--local", "core.safecrlf", "false")
Invoke-Git @("config", "--local", "i18n.commitEncoding", "utf-8")
Invoke-Git @("config", "--local", "i18n.logOutputEncoding", "utf-8")
Invoke-Git @("config", "--local", "credential.https://dev.azure.com.usehttppath", "true")
# Force system browser OAuth on Windows (avoids broken legacy GCM WebView on GitHub-federated Azure DevOps login)
Invoke-Git @("config", "--local", "credential.msauthUseBroker", "false")
Invoke-Git @("config", "--local", "credential.msauthFlow", "system")
# Force HTTP/1.1 to avoid Azure DevOps gateway HTTP 413 on >250 MB single-file Git LFS PUT uploads
Invoke-Git @("config", "--local", "http.version", "HTTP/1.1")
Invoke-Git @("config", "--local", "lfs.concurrenttransfers", "8")
Invoke-Git @("config", "--local", "http.postBuffer", "524288000")
Invoke-Git @("lfs", "install", "--local")

# 4. Write battle-tested UE 5.9 .gitignore
$gitignorePath = Join-Path $ProjectDir ".gitignore"
$gitignoreContent = @'
# ==============================================================================
# Unreal Engine 5 (.gitignore) - Daily Git + Full Git LFS Workflow
# ==============================================================================

# Build & Generated Artifacts (rebuilt from Source/ + Content/)
Binaries/
DerivedDataCache/
Intermediate/
Saved/
Releases/
StagedBuilds/
Build/Receipts/

# Plugin Build & Generated Artifacts
Plugins/*/Binaries/
Plugins/*/DerivedDataCache/
Plugins/*/Intermediate/
Plugins/*/Saved/

# Developer Sandbox Content
Content/Developers/

# Visual Studio / Rider / VS Code / Xcode / Clangd
.vs/
.vsconfig
.vscode/
.idea/
*.sln
*.suo
*.opensdf
*.sdf
*.VC.db
*.VC.opendb
*.db-shm
*.db-wal
*.xcodeproj/
*.xcworkspace/
compile_commands.json
.clangd/

# Aura / Profiling / Ephemeral Local Files
.Aura/
*.utrace
*.tmp
*.bak
*.log
*.dmp

# OS Metadata
Thumbs.db
desktop.ini
.DS_Store
'@

if (-not (Test-Path -LiteralPath $gitignorePath) -or $ForceTemplates) {
    Write-Utf8NoBom -Path $gitignorePath -Content $gitignoreContent
    Write-Host "[INFO] Wrote .gitignore (UTF-8 no BOM)"
} else {
    Write-Host "[INFO] Keeping existing .gitignore (pass -ForceTemplates to overwrite)."
}

# 5. Write battle-tested UE 5.9 .gitattributes (Full Git LFS, NO lockable for solo MCP workflow)
$gitattributesPath = Join-Path $ProjectDir ".gitattributes"
$gitattributesContent = @'
# ==============================================================================
# Unreal Engine 5 (.gitattributes) - Full Git LFS (Azure DevOps Unlimited LFS)
# Note: Intentionally omits 'lockable' so solo UE Editor / MCP / Python edits
# are never blocked by read-only file flags.
# ==============================================================================

# Text files
* text=auto
*.uproject text
*.uplugin text
*.ini text
*.cpp text
*.h text
*.c text
*.cs text
*.json text
*.xml text
*.yaml text
*.yml text
*.md text
*.txt text
*.py text
*.mjs text
*.js text
*.ps1 text
*.sh text eol=lf

# Unreal Engine Binary Assets (Git LFS)
*.uasset filter=lfs diff=lfs merge=lfs -text
*.umap filter=lfs diff=lfs merge=lfs -text
*.ubulk filter=lfs diff=lfs merge=lfs -text
*.uptnl filter=lfs diff=lfs merge=lfs -text
*.uexp filter=lfs diff=lfs merge=lfs -text

# Video & Audio (Git LFS)
*.mp4 filter=lfs diff=lfs merge=lfs -text
*.wmv filter=lfs diff=lfs merge=lfs -text
*.mov filter=lfs diff=lfs merge=lfs -text
*.avi filter=lfs diff=lfs merge=lfs -text
*.mkv filter=lfs diff=lfs merge=lfs -text
*.webm filter=lfs diff=lfs merge=lfs -text
*.wav filter=lfs diff=lfs merge=lfs -text
*.ogg filter=lfs diff=lfs merge=lfs -text
*.mp3 filter=lfs diff=lfs merge=lfs -text
*.flac filter=lfs diff=lfs merge=lfs -text
*.aif filter=lfs diff=lfs merge=lfs -text
*.aiff filter=lfs diff=lfs merge=lfs -text

# Textures, 2D Art & Fonts (Git LFS)
*.png filter=lfs diff=lfs merge=lfs -text
*.jpg filter=lfs diff=lfs merge=lfs -text
*.jpeg filter=lfs diff=lfs merge=lfs -text
*.tga filter=lfs diff=lfs merge=lfs -text
*.psd filter=lfs diff=lfs merge=lfs -text
*.bmp filter=lfs diff=lfs merge=lfs -text
*.tif filter=lfs diff=lfs merge=lfs -text
*.tiff filter=lfs diff=lfs merge=lfs -text
*.exr filter=lfs diff=lfs merge=lfs -text
*.hdr filter=lfs diff=lfs merge=lfs -text
*.dds filter=lfs diff=lfs merge=lfs -text
*.ico filter=lfs diff=lfs merge=lfs -text
*.ttf filter=lfs diff=lfs merge=lfs -text
*.otf filter=lfs diff=lfs merge=lfs -text

# 3D Source Art, Simulations & Archives (Git LFS)
*.fbx filter=lfs diff=lfs merge=lfs -text
*.obj filter=lfs diff=lfs merge=lfs -text
*.blend filter=lfs diff=lfs merge=lfs -text
*.abc filter=lfs diff=lfs merge=lfs -text
*.usd filter=lfs diff=lfs merge=lfs -text
*.usda filter=lfs diff=lfs merge=lfs -text
*.usdc filter=lfs diff=lfs merge=lfs -text
*.usdz filter=lfs diff=lfs merge=lfs -text
*.zip filter=lfs diff=lfs merge=lfs -text
*.7z filter=lfs diff=lfs merge=lfs -text
*.rar filter=lfs diff=lfs merge=lfs -text
*.pak filter=lfs diff=lfs merge=lfs -text
*.ucas filter=lfs diff=lfs merge=lfs -text
*.utoc filter=lfs diff=lfs merge=lfs -text
'@

if (-not (Test-Path -LiteralPath $gitattributesPath) -or $ForceTemplates) {
    Write-Utf8NoBom -Path $gitattributesPath -Content $gitattributesContent
    Write-Host "[INFO] Wrote .gitattributes (UTF-8 no BOM)"
} else {
    Write-Host "[INFO] Keeping existing .gitattributes (pass -ForceTemplates to overwrite)."
}

# 6. Bind remote if provided
if (-not [string]::IsNullOrWhiteSpace($RemoteUrl)) {
    $existingRemotes = @(& git -C $ProjectDir remote)
    if ($existingRemotes -contains "origin") {
        Write-Host "[INFO] Updating remote 'origin' -> $RemoteUrl"
        Invoke-Git @("remote", "set-url", "origin", $RemoteUrl)
    } else {
        Write-Host "[INFO] Adding remote 'origin' -> $RemoteUrl"
        Invoke-Git @("remote", "add", "origin", $RemoteUrl)
    }
}

# 7. Optional initial commit (CRITICAL: stage .gitattributes & .gitignore first)
if ($InitialCommit) {
    Write-Host "[INFO] Staging .gitattributes and .gitignore first to guarantee LFS filter activation..."
    Invoke-Git @("add", ".gitattributes", ".gitignore")

    Write-Host "[INFO] Staging project files (LFS hashing large Content assets may take 1-3 minutes)..."
    Invoke-Git @("add", "-A")

    $stagedChanges = & git -C $ProjectDir diff --cached --name-only
    if ($stagedChanges) {
        Invoke-Git @("commit", "-m", $CommitMessage)
        Write-Host "[OK] Created commit on branch '$Branch'."
    } else {
        Write-Host "[INFO] No staged changes to commit."
    }

    $lfsCount = (@(& git -C $ProjectDir lfs ls-files)).Count
    Write-Host "[INFO] Verified Git LFS tracked files: $lfsCount"
}

# 8. Optional push
if ($Push) {
    $remotes = @(& git -C $ProjectDir remote)
    if (-not ($remotes -contains "origin")) {
        throw "Cannot push: remote 'origin' is not configured. Pass -RemoteUrl or add 'origin' first."
    }
    Write-Host "[INFO] Pushing branch '$Branch' and Git LFS objects to 'origin'..."
    Invoke-Git @("push", "-u", "origin", $Branch)
    Write-Host "[OK] Push complete."
}

Write-Host "[DONE] UE5 Git + Git LFS setup finished for: $ProjectDir"
