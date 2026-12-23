<#
.SYNOPSIS
    Syncs current Antigravity LS credentials into project-hub plugin and refreshes the MCP server on Windows.
#>
$ErrorActionPreference = "Stop"

$LsAddress = $env:ANTIGRAVITY_LS_ADDRESS
$CsrfToken = $env:ANTIGRAVITY_CSRF_TOKEN

if ([string]::IsNullOrWhiteSpace($LsAddress) -or [string]::IsNullOrWhiteSpace($CsrfToken)) {
    Write-Error "Error: ANTIGRAVITY_LS_ADDRESS or ANTIGRAVITY_CSRF_TOKEN is not set in current shell."
    exit 1
}

$PluginDataDir = Join-Path $env:USERPROFILE ".gemini\config\plugins\project-hub\data"
if (-not (Test-Path $PluginDataDir)) {
    New-Item -ItemType Directory -Path $PluginDataDir -Force | Out-Null
}

$TargetFile = Join-Path $PluginDataDir "connection.json"
$Payload = @{
    lsAddress = $LsAddress.Trim()
    csrfToken = $CsrfToken.Trim()
} | ConvertTo-Json -Depth 2

$Utf8NoBom = New-Object System.Text.UTF8Encoding($false)
[System.IO.File]::WriteAllText($TargetFile, $Payload + "`n", $Utf8NoBom)

# Best-effort restrict file ACL to current user
try {
    icacls $TargetFile /inheritance:r /grant:r "$($env:USERNAME):(R,W)" | Out-Null
} catch {
    # ignore if icacls is unavailable
}

Write-Host "Synced connection.json -> $LsAddress"

$RefreshUri = "http://$LsAddress/exa.language_server_pb.LanguageServerService/RefreshMcpServers"
$Headers = @{
    "Content-Type"          = "application/json"
    "x-codeium-csrf-token"  = $CsrfToken.Trim()
}
Invoke-RestMethod -Method Post -Uri $RefreshUri -Headers $Headers -Body '{"serverName": "project-hub_projects"}' | Out-Null
Write-Host "Refreshed project-hub_projects MCP server successfully."
