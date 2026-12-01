param(
    [Parameter(Mandatory = $true)][string]$ServerUrl,
    [ValidateRange(1, 1000)][int]$Users = 60,
    [ValidateRange(30, 86400)][int]$Seconds = 600,
    [string]$DashboardHost = '0.0.0.0',
    [ValidateRange(1024, 65535)][int]$DashboardPort = 5665,
    [string]$K6Path = 'k6'
)
$ErrorActionPreference = 'Stop'
if (-not (Get-Command $K6Path -ErrorAction SilentlyContinue)) {
    throw 'k6 not found. Install k6 or pass -K6Path C:\path\to\k6.exe. See scripts/load/README.md.'
}
$target = [Uri]$ServerUrl
if ($target.Scheme -notin @('ws', 'wss')) { throw 'Use ws://SERVER_IP:3000/ws or wss://.../ws' }
$reportRoot = Join-Path $PSScriptRoot '../../outputs/load-tests'
$reportDir = Join-Path $reportRoot (Get-Date -Format 'yyyyMMdd-HHmmss-fff')
New-Item -ItemType Directory -Path $reportDir -Force | Out-Null
$reportDir = (Resolve-Path $reportDir).Path
$settings = @{
    K6_WEB_DASHBOARD = 'true'
    K6_WEB_DASHBOARD_HOST = $DashboardHost
    K6_WEB_DASHBOARD_PORT = "$DashboardPort"
    K6_WEB_DASHBOARD_PERIOD = '2s'
    K6_WEB_DASHBOARD_EXPORT = (Join-Path $reportDir 'dashboard.html')
}
$previous = @{}
foreach ($key in $settings.Keys) {
    $previous[$key] = [Environment]::GetEnvironmentVariable($key, 'Process')
    [Environment]::SetEnvironmentVariable($key, $settings[$key], 'Process')
}
try {
    Write-Host "Target: $ServerUrl / users: $Users / seconds: $Seconds"
    Write-Host "Dashboard on this PC: http://localhost:$DashboardPort"
    Write-Host "From server PC: http://LOAD_GENERATOR_LAN_IP:$DashboardPort"
    Write-Host "Reports: $reportDir"
    & $K6Path run --no-usage-report -e "SERVER_URL=$ServerUrl" -e "USERS=$Users" -e "SECONDS=$Seconds" -e "SUMMARY_PATH=$(Join-Path $reportDir 'summary.json')" (Join-Path $PSScriptRoot 'quiz.k6.js')
    $resultCode = $LASTEXITCODE
    $summaryFile = Join-Path $reportDir 'summary.json'
    if (Test-Path -LiteralPath $summaryFile) {
        $summary = Get-Content -LiteralPath $summaryFile -Raw | ConvertFrom-Json
        if (-not $summary.passed) { $resultCode = 1 }
    } else { $resultCode = 1 }
} finally {
    foreach ($key in $settings.Keys) {
        [Environment]::SetEnvironmentVariable($key, $previous[$key], 'Process')
    }
}
exit $resultCode
