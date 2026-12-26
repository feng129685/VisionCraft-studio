$ErrorActionPreference = "Stop"

$projectRoot = $PSScriptRoot
$runtimeDir = Join-Path $projectRoot ".runtime"
$statePath = Join-Path $runtimeDir "server-processes.json"
$legacyStatePath = Join-Path $projectRoot ".server-processes.json"
$standardPythonExe = Join-Path $projectRoot ".venv\Scripts\python.exe"
$pythonExe = Join-Path $projectRoot ".venv310-gpu\Scripts\python.exe"

function Get-LocalConfig {
    $configuredPath = $env:VISIONCRAFT_LOCAL_CONFIG
    if ([string]::IsNullOrWhiteSpace($configuredPath)) {
        $configuredPath = Join-Path $projectRoot ".visioncraft.local.json"
    }

    if (-not (Test-Path $configuredPath)) {
        return $null
    }

    try {
        return Get-Content $configuredPath -Raw | ConvertFrom-Json
    }
    catch {
        return $null
    }
}

function Get-ConfigStringArray {
    param(
        [object]$Config,
        [string]$Name
    )

    if ($null -eq $Config) {
        return @()
    }

    $property = $Config.PSObject.Properties[$Name]
    if ($null -eq $property -or $null -eq $property.Value) {
        return @()
    }

    if ($property.Value -is [System.Array]) {
        return @($property.Value | ForEach-Object { [string]$_ })
    }

    return @([string]$property.Value)
}

function Stop-ManagedProcess {
    param([int]$ProcessId)

    if (-not $ProcessId) {
        return
    }

    $process = Get-Process -Id $ProcessId -ErrorAction SilentlyContinue
    if ($null -eq $process) {
        return
    }

    try {
        Stop-Process -Id $ProcessId -ErrorAction Stop
        $process.WaitForExit(10000) | Out-Null
    }
    catch {
        Stop-Process -Id $ProcessId -Force -ErrorAction SilentlyContinue
    }
}

foreach ($candidateStatePath in @($statePath, $legacyStatePath)) {
if (Test-Path $candidateStatePath) {
    try {
        $state = Get-Content $candidateStatePath -Raw | ConvertFrom-Json
        foreach ($pidValue in @($state.python_pid, $state.tunnel_pid)) {
            if ($pidValue) {
                Stop-ManagedProcess -ProcessId ([int]$pidValue)
            }
        }
        if ($state.python_path) {
            $pythonExe = $state.python_path
        }
    }
    finally {
        Remove-Item $candidateStatePath -Force -ErrorAction SilentlyContinue
    }
}
}

$localConfig = Get-LocalConfig
$legacyPythonPaths = @()
if (-not [string]::IsNullOrWhiteSpace($env:VISIONCRAFT_LEGACY_ROOT)) {
    $legacyPythonPaths += (Join-Path $env:VISIONCRAFT_LEGACY_ROOT ".venv310-gpu\Scripts\python.exe")
}
foreach ($legacyRoot in (Get-ConfigStringArray -Config $localConfig -Name "legacy_roots")) {
    if (-not [string]::IsNullOrWhiteSpace($legacyRoot)) {
        $legacyPythonPaths += (Join-Path $legacyRoot ".venv310-gpu\Scripts\python.exe")
    }
}

$candidatePythonPaths = @($standardPythonExe, $pythonExe) + $legacyPythonPaths | Where-Object { -not [string]::IsNullOrWhiteSpace($_) }
$pythonProcesses = Get-Process -Name python -ErrorAction SilentlyContinue | Where-Object {
    $candidatePythonPaths -contains $_.Path
}

foreach ($process in $pythonProcesses) {
    Stop-ManagedProcess -ProcessId $process.Id
}

Write-Host "Project server processes stopped." -ForegroundColor Green
