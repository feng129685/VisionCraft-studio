param(
    [Parameter(ValueFromRemainingArguments = $true)]
    [string[]]$ServerArgs
)

$ErrorActionPreference = "Stop"

$projectRoot = Split-Path -Parent $PSScriptRoot
$runtimeDir = Join-Path $projectRoot ".runtime"
$serverScript = Join-Path $projectRoot "start_server.ps1"
$stdoutLog = Join-Path $runtimeDir "start_server_launcher.stdout.log"
$stderrLog = Join-Path $runtimeDir "start_server_launcher.stderr.log"
$defaultPort = 7589
$port = $defaultPort

function Get-ServerPort {
    param([string[]]$ArgsList)

    for ($index = 0; $index -lt $ArgsList.Count; $index++) {
        $arg = $ArgsList[$index]
        if ($arg -eq "-Port" -and $index + 1 -lt $ArgsList.Count) {
            $parsed = 0
            if ([int]::TryParse($ArgsList[$index + 1], [ref]$parsed)) {
                return $parsed
            }
        }

        if ($arg -match "^-Port[:=](\d+)$") {
            return [int]$Matches[1]
        }
    }

    return $defaultPort
}

function Test-ServerReady {
    param([int]$Port)

    try {
        $response = Invoke-WebRequest -UseBasicParsing -Uri "http://127.0.0.1:$Port/" -TimeoutSec 4
        return $response.StatusCode -eq 200
    }
    catch {
        return $false
    }
}

function Show-StartupLogs {
    Write-Host ""
    Write-Host "[VisionCraft-Studio] Startup logs:" -ForegroundColor Yellow
    if (Test-Path $stdoutLog) {
        Write-Host ""
        Write-Host "--- start_server stdout ---" -ForegroundColor DarkYellow
        Get-Content $stdoutLog -Tail 80
    }
    if (Test-Path $stderrLog) {
        Write-Host ""
        Write-Host "--- start_server stderr ---" -ForegroundColor DarkYellow
        Get-Content $stderrLog -Tail 80
    }

    $gradioStdout = Join-Path $runtimeDir "gradio_app.stdout.log"
    $gradioStderr = Join-Path $runtimeDir "gradio_app.stderr.log"
    if (Test-Path $gradioStdout) {
        Write-Host ""
        Write-Host "--- gradio stdout ---" -ForegroundColor DarkYellow
        Get-Content $gradioStdout -Tail 80
    }
    if (Test-Path $gradioStderr) {
        Write-Host ""
        Write-Host "--- gradio stderr ---" -ForegroundColor DarkYellow
        Get-Content $gradioStderr -Tail 80
    }
}

if (-not (Test-Path $serverScript)) {
    throw "Cannot find start_server.ps1: $serverScript"
}

if (-not (Test-Path $runtimeDir)) {
    New-Item -ItemType Directory -Path $runtimeDir -Force | Out-Null
}
try {
    (Get-Item -LiteralPath $runtimeDir -Force).Attributes = ((Get-Item -LiteralPath $runtimeDir -Force).Attributes -bor [System.IO.FileAttributes]::Hidden)
}
catch {
}

if (-not $ServerArgs -or $ServerArgs.Count -eq 0) {
    $ServerArgs = @("-LocalOnly", "-Port", "$defaultPort")
}
$port = Get-ServerPort -ArgsList $ServerArgs

if (Test-ServerReady -Port $port) {
    Write-Host "[VisionCraft-Studio] Server is already running." -ForegroundColor Green
    Write-Host "[VisionCraft-Studio] Open: http://127.0.0.1:$port/"
    exit 0
}

Remove-Item $stdoutLog, $stderrLog -Force -ErrorAction SilentlyContinue

$powershellExe = Join-Path $env:SystemRoot "System32\WindowsPowerShell\v1.0\powershell.exe"
$argumentList = @("-NoProfile", "-ExecutionPolicy", "Bypass", "-File", $serverScript) + $ServerArgs

Write-Host "[VisionCraft-Studio] Launching background server manager..."
Start-Process `
    -FilePath $powershellExe `
    -ArgumentList $argumentList `
    -WorkingDirectory $projectRoot `
    -WindowStyle Hidden `
    -RedirectStandardOutput $stdoutLog `
    -RedirectStandardError $stderrLog | Out-Null

Write-Host "[VisionCraft-Studio] Waiting for http://127.0.0.1:$port/ ..."
$deadline = (Get-Date).AddSeconds(120)
while ((Get-Date) -lt $deadline) {
    if (Test-ServerReady -Port $port) {
        Write-Host "[VisionCraft-Studio] Server started successfully." -ForegroundColor Green
        Write-Host "[VisionCraft-Studio] Open: http://127.0.0.1:$port/"
        Write-Host "[VisionCraft-Studio] Stop: double-click stop_server.bat"
        exit 0
    }

    Start-Sleep -Seconds 2
}

Write-Host "[VisionCraft-Studio] Startup timed out or failed." -ForegroundColor Red
Show-StartupLogs
exit 1
