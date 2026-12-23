<#
.SYNOPSIS
    One-click launcher for the Antigravity Project Hub standalone Web UI on Windows.
#>
$ErrorActionPreference = "Stop"
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

$RepoDir = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $RepoDir

if (-not (Get-Command node -ErrorAction SilentlyContinue) -or -not (Get-Command npm -ErrorAction SilentlyContinue)) {
    throw "Node.js 18+ and npm are required. Download from https://nodejs.org/."
}

if (-not (Test-Path (Join-Path $RepoDir "node_modules"))) {
    Write-Host "==> Installing frontend/server npm dependencies..." -ForegroundColor Cyan
    npm install
    if ($LASTEXITCODE -ne 0) { throw "npm install failed." }
}

$VenvDir = Join-Path $RepoDir ".venv"
$VenvPython = Join-Path $VenvDir "Scripts\python.exe"
$VenvPip = Join-Path $VenvDir "Scripts\pip.exe"

if (-not (Test-Path $VenvPython)) {
    $pyExe = $null
    $pyArgs = @()
    if (Get-Command py -ErrorAction SilentlyContinue) {
        $pyExe = "py"; $pyArgs = @("-3")
    } elseif (Get-Command python -ErrorAction SilentlyContinue) {
        $pyExe = "python"
    }
    if ($pyExe) {
        Write-Host "==> Creating Python virtual environment & installing SDK runtime dependencies..." -ForegroundColor Cyan
        & $pyExe @($pyArgs + @("-m", "venv", $VenvDir))
        & $VenvPip install --upgrade -r (Join-Path $RepoDir "requirements.txt")
    } else {
        Write-Warning "Python 3.10+ not found; starting Web UI without standalone SDK runtime."
    }
}

if (-not (Test-Path (Join-Path $RepoDir "dist"))) {
    Write-Host "==> Building Web UI frontend..." -ForegroundColor Cyan
    npm run build
    if ($LASTEXITCODE -ne 0) { throw "npm run build failed." }
}

$Port = if ($env:PORT) { $env:PORT } else { "3847" }
$env:NODE_ENV = "production"
Write-Host "==> Starting Antigravity Project Hub Web UI on http://127.0.0.1:$Port" -ForegroundColor Green
node server/index.mjs
