<#
.SYNOPSIS
    One-click installer/updater for the Antigravity Project Hub MCP App plugin on Windows.
.EXAMPLE
    .\install-plugin.ps1
    .\install-plugin.ps1 -Build
#>
[CmdletBinding()]
param(
    [switch]$Build
)

$ErrorActionPreference = "Stop"
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

$RepoDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$PluginName = "project-hub"
$TargetDir = Join-Path $env:USERPROFILE ".gemini\config\plugins\$PluginName"
$VenvDir = Join-Path $TargetDir ".venv"
$VenvPython = Join-Path $VenvDir "Scripts\python.exe"
$VenvPip = Join-Path $VenvDir "Scripts\pip.exe"

Write-Host "==> Installing Antigravity plugin '$PluginName' to $TargetDir" -ForegroundColor Cyan

function Resolve-PythonCommand {
    $candidates = @(
        @{ Exe = "py"; Args = @("-3") },
        @{ Exe = "python"; Args = @() },
        @{ Exe = "python3"; Args = @() }
    )
    foreach ($c in $candidates) {
        $cmd = Get-Command $c.Exe -ErrorAction SilentlyContinue
        if (-not $cmd) { continue }
        try {
            $ver = & $c.Exe @($c.Args + @("-c", "import sys; print(f'{sys.version_info.major}.{sys.version_info.minor}')")) 2>$null
            if ($LASTEXITCODE -eq 0 -and $ver) {
                $parts = $ver.Trim().Split(".")
                if ([int]$parts[0] -ge 3 -and [int]$parts[1] -ge 10) {
                    return $c
                }
            }
        } catch {
            continue
        }
    }
    throw "Python 3.10+ is required. Please install Python from https://www.python.org/downloads/ (check 'Add python.exe to PATH')."
}

$PyCmd = Resolve-PythonCommand
Write-Host "==> Found Python via '$($PyCmd.Exe) $($PyCmd.Args -join ' ')'"

$BuiltHtml = Join-Path $RepoDir "plugin\assets\app.html"
if ($Build -or -not (Test-Path $BuiltHtml)) {
    if (-not (Get-Command npm -ErrorAction SilentlyContinue)) {
        throw "Node.js / npm is required to build plugin/assets/app.html. Install Node.js 18+ from https://nodejs.org/."
    }
    Write-Host "==> Building MCP App single-file UI bundle..." -ForegroundColor Cyan
    Push-Location $RepoDir
    try {
        if (-not (Test-Path (Join-Path $RepoDir "node_modules"))) {
            npm install
            if ($LASTEXITCODE -ne 0) { throw "npm install failed." }
        }
        npm run build:plugin
        if ($LASTEXITCODE -ne 0) { throw "npm run build:plugin failed." }
    } finally {
        Pop-Location
    }
}

# Create plugin directory layout (preserving existing data/)
$subDirs = @("assets", "bin", "server", "skills\projects", "data")
foreach ($sub in $subDirs) {
    $p = Join-Path $TargetDir $sub
    if (-not (Test-Path $p)) {
        New-Item -ItemType Directory -Path $p -Force | Out-Null
    }
}

Copy-Item (Join-Path $RepoDir "plugin\plugin.json") (Join-Path $TargetDir "plugin.json") -Force
Copy-Item (Join-Path $RepoDir "plugin\assets\app.html") (Join-Path $TargetDir "assets\app.html") -Force
Copy-Item (Join-Path $RepoDir "plugin\assets\logo.svg") (Join-Path $TargetDir "assets\logo.svg") -Force
Copy-Item (Join-Path $RepoDir "plugin\bin\sync-connection.sh") (Join-Path $TargetDir "bin\sync-connection.sh") -Force
Copy-Item (Join-Path $RepoDir "plugin\bin\sync-connection.ps1") (Join-Path $TargetDir "bin\sync-connection.ps1") -Force
Copy-Item (Join-Path $RepoDir "plugin\server\mcp_server.py") (Join-Path $TargetDir "server\mcp_server.py") -Force
Copy-Item (Join-Path $RepoDir "plugin\skills\projects\SKILL.md") (Join-Path $TargetDir "skills\projects\SKILL.md") -Force

if (-not (Test-Path $VenvPython)) {
    Write-Host "==> Creating isolated Python virtualenv at $VenvDir..." -ForegroundColor Cyan
    & $PyCmd.Exe @($PyCmd.Args + @("-m", "venv", $VenvDir))
    if ($LASTEXITCODE -ne 0) { throw "Failed to create Python virtual environment." }
}

Write-Host "==> Installing Python MCP SDK dependency (mcp>=2.0.0)..." -ForegroundColor Cyan
& $VenvPip install --quiet --upgrade -r (Join-Path $RepoDir "plugin\requirements.txt")
if ($LASTEXITCODE -ne 0) { throw "Failed to install Python dependencies." }

# Write mcp_config.json (UTF-8 without BOM) pointing directly to the isolated venv python.exe
$McpConfig = @{
    mcpServers = @{
        projects = @{
            command = $VenvPython
            args    = @(
                '${PLUGIN_ROOT}/server/mcp_server.py',
                '--data_dir=${PLUGIN_DATA}'
            )
        }
    }
} | ConvertTo-Json -Depth 5

$Utf8NoBom = New-Object System.Text.UTF8Encoding($false)
[System.IO.File]::WriteAllText((Join-Path $TargetDir "mcp_config.json"), $McpConfig + "`n", $Utf8NoBom)

Write-Host ""
Write-Host "Installed '$PluginName' successfully!" -ForegroundColor Green
Write-Host "Next steps / 后续步骤:"
Write-Host "  1. Open Antigravity -> Plugins Manager and enable 'Project Hub (project-hub)'."
Write-Host "     打开 Antigravity -> Plugins Manager，启用 'Project Hub · 项目会话管理'。"
Write-Host "  2. In any Antigravity chat, send '/projects sync' (or '/projects 同步连接') to link local Antigravity."
Write-Host "     在任意对话中发送 '/projects 同步连接'，自动绑定本机连接凭据并刷新服务。"
Write-Host "  3. Click 'Projects / 项目' in the left sidebar (or press Ctrl+R to reload)."
