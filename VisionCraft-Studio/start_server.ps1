param(
    [string]$TunnelToken = $env:CLOUDFLARE_TUNNEL_TOKEN,
    [int]$Port = 7589,
    [string]$PublicHostname = $env:VISIONCRAFT_PUBLIC_HOSTNAME,
    [string]$CloudflaredPath = $env:VISIONCRAFT_CLOUDFLARED_PATH,
    [string]$HfHome = $env:HF_HOME,
    [string]$LegacyProjectRoot = $env:VISIONCRAFT_LEGACY_ROOT,
    [switch]$LocalOnly
)

$ErrorActionPreference = "Stop"

Add-Type @"
using System;
using System.Runtime.InteropServices;

public static class ProjectJobObject
{
    [StructLayout(LayoutKind.Sequential)]
    public struct JOBOBJECT_BASIC_LIMIT_INFORMATION
    {
        public long PerProcessUserTimeLimit;
        public long PerJobUserTimeLimit;
        public uint LimitFlags;
        public UIntPtr MinimumWorkingSetSize;
        public UIntPtr MaximumWorkingSetSize;
        public uint ActiveProcessLimit;
        public long Affinity;
        public uint PriorityClass;
        public uint SchedulingClass;
    }

    [StructLayout(LayoutKind.Sequential)]
    public struct IO_COUNTERS
    {
        public ulong ReadOperationCount;
        public ulong WriteOperationCount;
        public ulong OtherOperationCount;
        public ulong ReadTransferCount;
        public ulong WriteTransferCount;
        public ulong OtherTransferCount;
    }

    [StructLayout(LayoutKind.Sequential)]
    public struct JOBOBJECT_EXTENDED_LIMIT_INFORMATION
    {
        public JOBOBJECT_BASIC_LIMIT_INFORMATION BasicLimitInformation;
        public IO_COUNTERS IoInfo;
        public UIntPtr ProcessMemoryLimit;
        public UIntPtr JobMemoryLimit;
        public UIntPtr PeakProcessMemoryUsed;
        public UIntPtr PeakJobMemoryUsed;
    }

    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)]
    public static extern IntPtr CreateJobObject(IntPtr jobAttributes, string name);

    [DllImport("kernel32.dll", SetLastError = true)]
    public static extern bool SetInformationJobObject(
        IntPtr job,
        int infoType,
        IntPtr jobObjectInfo,
        uint jobObjectInfoLength);

    [DllImport("kernel32.dll", SetLastError = true)]
    public static extern bool AssignProcessToJobObject(IntPtr job, IntPtr process);

    [DllImport("kernel32.dll", SetLastError = true)]
    public static extern bool CloseHandle(IntPtr handle);
}
"@

$projectRoot = $PSScriptRoot
$runtimeDir = Join-Path $projectRoot ".runtime"
$appPath = Join-Path $projectRoot "gradio_app.py"
$legacyStatePath = Join-Path $projectRoot ".server-processes.json"
$statePath = Join-Path $runtimeDir "server-processes.json"
$stdoutLog = Join-Path $runtimeDir "gradio_app.stdout.log"
$stderrLog = Join-Path $runtimeDir "gradio_app.stderr.log"
$tunnelOutLog = Join-Path $runtimeDir "cloudflared.stdout.log"
$tunnelErrLog = Join-Path $runtimeDir "cloudflared.stderr.log"
$hubCache = $null
$windowsPowerShell = Join-Path $env:SystemRoot "System32\WindowsPowerShell\v1.0\powershell.exe"
$jobObjectHandle = [IntPtr]::Zero
$pythonExe = $null
$groundingCheckpoint = $null
$samCheckpoint = $null
$resolvedLegacyRoot = $null

if (-not (Test-Path $runtimeDir)) {
    New-Item -ItemType Directory -Path $runtimeDir -Force | Out-Null
}
try {
    (Get-Item -LiteralPath $runtimeDir -Force).Attributes = ((Get-Item -LiteralPath $runtimeDir -Force).Attributes -bor [System.IO.FileAttributes]::Hidden)
}
catch {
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

function Stop-StaleStateProcesses {
    param([string]$Path)

    if (-not (Test-Path $Path)) {
        return
    }

    try {
        $state = Get-Content $Path -Raw | ConvertFrom-Json
        foreach ($pidValue in @($state.python_pid, $state.tunnel_pid)) {
            if ($pidValue) {
                Stop-ManagedProcess -ProcessId ([int]$pidValue)
            }
        }
    }
    catch {
        Write-Warning "Failed to clean stale process state: $($_.Exception.Message)"
    }
    finally {
        Remove-Item $Path -Force -ErrorAction SilentlyContinue
    }
}

function Wait-Until {
    param(
        [scriptblock]$Condition,
        [int]$TimeoutSeconds,
        [string]$Description
    )

    $deadline = (Get-Date).AddSeconds($TimeoutSeconds)
    while ((Get-Date) -lt $deadline) {
        if (& $Condition) {
            return $true
        }

        Start-Sleep -Seconds 2
    }

    throw "Timed out while waiting for $Description."
}

function Test-TcpPortListening {
    param(
        [string]$ComputerName = "127.0.0.1",
        [int]$Port,
        [int]$TimeoutMilliseconds = 500
    )

    $client = [System.Net.Sockets.TcpClient]::new()
    $asyncResult = $null
    try {
        $asyncResult = $client.BeginConnect($ComputerName, $Port, $null, $null)
        if (-not $asyncResult.AsyncWaitHandle.WaitOne($TimeoutMilliseconds, $false)) {
            return $false
        }

        $client.EndConnect($asyncResult) | Out-Null
        return $true
    }
    catch [System.Net.Sockets.SocketException] {
        return $false
    }
    catch [System.ObjectDisposedException] {
        return $false
    }
    finally {
        if ($asyncResult -and $asyncResult.AsyncWaitHandle) {
            $asyncResult.AsyncWaitHandle.Close()
        }
        $client.Dispose()
    }
}

function New-KillOnCloseJobObject {
    $jobName = "GroundedSegmentAnything-" + [Guid]::NewGuid().ToString()
    $handle = [ProjectJobObject]::CreateJobObject([IntPtr]::Zero, $jobName)
    if ($handle -eq [IntPtr]::Zero) {
        throw "Failed to create Windows job object."
    }

    $limits = New-Object ProjectJobObject+JOBOBJECT_EXTENDED_LIMIT_INFORMATION
    $limits.BasicLimitInformation.LimitFlags = 0x2000

    $length = [Runtime.InteropServices.Marshal]::SizeOf($limits)
    $pointer = [Runtime.InteropServices.Marshal]::AllocHGlobal($length)
    try {
        [Runtime.InteropServices.Marshal]::StructureToPtr($limits, $pointer, $false)
        $ok = [ProjectJobObject]::SetInformationJobObject($handle, 9, $pointer, [uint32]$length)
        if (-not $ok) {
            throw "Failed to configure Windows job object."
        }
    }
    finally {
        [Runtime.InteropServices.Marshal]::FreeHGlobal($pointer)
    }

    return $handle
}

function Add-ProcessToJobObject {
    param(
        [IntPtr]$Handle,
        [System.Diagnostics.Process]$Process
    )

    if ($Handle -eq [IntPtr]::Zero) {
        throw "Job object handle is not valid."
    }

    $ok = [ProjectJobObject]::AssignProcessToJobObject($Handle, $Process.Handle)
    if (-not $ok) {
        throw "Failed to assign process $($Process.Id) to the job object."
    }
}

function Show-RecentLogs {
    Write-Host ""
    Write-Host "Recent Gradio stdout:" -ForegroundColor Yellow
    if (Test-Path $stdoutLog) {
        Get-Content $stdoutLog -Tail 40
    }

    Write-Host ""
    Write-Host "Recent Gradio stderr:" -ForegroundColor Yellow
    if (Test-Path $stderrLog) {
        Get-Content $stderrLog -Tail 40
    }

    Write-Host ""
    Write-Host "Recent tunnel stderr:" -ForegroundColor Yellow
    if (Test-Path $tunnelErrLog) {
        Get-Content $tunnelErrLog -Tail 60
    }
}

function Resolve-FirstExistingPath {
    param([string[]]$Candidates)

    foreach ($candidate in $Candidates) {
        if ([string]::IsNullOrWhiteSpace($candidate)) {
            continue
        }

        if (Test-Path $candidate) {
            return (Resolve-Path $candidate).Path
        }
    }

    return $null
}

function Resolve-ExistingProjectRoot {
    param([string[]]$Candidates)

    foreach ($candidate in $Candidates) {
        if ([string]::IsNullOrWhiteSpace($candidate)) {
            continue
        }

        if (Test-Path $candidate) {
            return (Resolve-Path $candidate).Path
        }
    }

    return $null
}

function Resolve-CloudflaredExecutable {
    param([string]$PreferredPath)

    $commandPath = $null
    $cloudflaredCommand = Get-Command cloudflared -ErrorAction SilentlyContinue
    if ($cloudflaredCommand) {
        $commandPath = $cloudflaredCommand.Source
    }

    return Resolve-FirstExistingPath -Candidates @(
        $PreferredPath,
        $env:VISIONCRAFT_CLOUDFLARED_PATH,
        $commandPath,
        "C:\Program Files (x86)\cloudflared\cloudflared.exe",
        "C:\Program Files\cloudflared\cloudflared.exe",
        $(if ($env:LOCALAPPDATA) { Join-Path $env:LOCALAPPDATA "Microsoft\WinGet\Packages\Cloudflare.cloudflared_Microsoft.Winget.Source_8wekyb3d8bbwe\cloudflared.exe" })
    )
}

function Resolve-TunnelTokenFromCloudflaredService {
    try {
        $service = Get-ItemProperty "HKLM:\SYSTEM\CurrentControlSet\Services\Cloudflared" -ErrorAction Stop
        $imagePath = [string]$service.ImagePath
        if ($imagePath -match '--token\s+"?([^"\s]+)"?') {
            return $Matches[1]
        }
    }
    catch {
    }

    return $null
}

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
        Write-Warning "Failed to parse local config: $configuredPath"
        return $null
    }
}

function Get-ConfigString {
    param(
        [object]$Config,
        [string]$Name
    )

    if ($null -eq $Config) {
        return $null
    }

    $property = $Config.PSObject.Properties[$Name]
    if ($null -eq $property -or $null -eq $property.Value) {
        return $null
    }

    return [string]$property.Value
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

$localConfig = Get-LocalConfig
if ([string]::IsNullOrWhiteSpace($PublicHostname)) {
    $PublicHostname = Get-ConfigString -Config $localConfig -Name "public_hostname"
}
if ([string]::IsNullOrWhiteSpace($PublicHostname)) {
    $PublicHostname = "localhost"
}
if ([string]::IsNullOrWhiteSpace($HfHome)) {
    $HfHome = Get-ConfigString -Config $localConfig -Name "hf_home"
}
if ([string]::IsNullOrWhiteSpace($HfHome)) {
    $HfHome = Join-Path $projectRoot "hf_cache"
}
$hubCache = Join-Path $HfHome "hub"

if (-not (Test-Path $appPath)) {
    throw "Application file not found: $appPath"
}

$legacyCandidates = @($LegacyProjectRoot) + (Get-ConfigStringArray -Config $localConfig -Name "legacy_roots")
$resolvedLegacyRoot = Resolve-ExistingProjectRoot -Candidates $legacyCandidates

$pythonExe = Resolve-FirstExistingPath -Candidates @(
    (Join-Path $projectRoot ".venv\Scripts\python.exe"),
    (Join-Path $projectRoot ".venv310-gpu\Scripts\python.exe"),
    $(if ($resolvedLegacyRoot) { Join-Path $resolvedLegacyRoot ".venv310-gpu\Scripts\python.exe" })
)

if (-not $pythonExe) {
    throw "Python executable not found. Create .venv, set VISIONCRAFT_LEGACY_ROOT, or add legacy_roots in .visioncraft.local.json."
}

$groundingCheckpoint = Resolve-FirstExistingPath -Candidates @(
    (Join-Path $projectRoot "weights\groundingdino_swint_ogc.pth"),
    (Join-Path $projectRoot "groundingdino_swint_ogc.pth"),
    $(if ($resolvedLegacyRoot) { Join-Path $resolvedLegacyRoot "groundingdino_swint_ogc.pth" })
)
$samCheckpoint = Resolve-FirstExistingPath -Candidates @(
    (Join-Path $projectRoot "weights\sam_vit_h_4b8939.pth"),
    (Join-Path $projectRoot "sam_vit_h_4b8939.pth"),
    $(if ($resolvedLegacyRoot) { Join-Path $resolvedLegacyRoot "sam_vit_h_4b8939.pth" })
)

if (-not $groundingCheckpoint) {
    throw "GroundingDINO checkpoint not found. Place it in weights\ or set VISIONCRAFT_GROUNDING_CHECKPOINT."
}

if (-not $samCheckpoint) {
    throw "SAM checkpoint not found. Place it in weights\ or set VISIONCRAFT_SAM_CHECKPOINT."
}

$CloudflaredPath = Resolve-CloudflaredExecutable -PreferredPath $CloudflaredPath
if ([string]::IsNullOrWhiteSpace($TunnelToken)) {
    $TunnelToken = Resolve-TunnelTokenFromCloudflaredService
}

if ($LocalOnly -or [string]::IsNullOrWhiteSpace($TunnelToken) -or [string]::IsNullOrWhiteSpace($CloudflaredPath) -or -not (Test-Path $CloudflaredPath)) {
    $LocalOnly = $true
}

foreach ($path in @($statePath, $legacyStatePath)) {
    Stop-StaleStateProcesses -Path $path
}

$existingPython = Get-Process -Name python -ErrorAction SilentlyContinue | Where-Object {
    $_.Path -eq $pythonExe
}
if ($existingPython) {
    throw "A project Python process is already running. Use stop_server.ps1 first if you want a clean restart."
}

if (Test-TcpPortListening -Port $Port) {
    throw "Port $Port is already in use."
}

foreach ($logPath in @($stdoutLog, $stderrLog, $tunnelOutLog, $tunnelErrLog)) {
    if (Test-Path $logPath) {
        Remove-Item $logPath -Force
    }
}

$pythonCommand = @"
`$env:HF_HOME = '$HfHome'
`$env:HUGGINGFACE_HUB_CACHE = '$hubCache'
`$env:HF_HUB_DISABLE_SYMLINKS_WARNING = '1'
`$env:VISIONCRAFT_LEGACY_ROOT = '$resolvedLegacyRoot'
`$env:VISIONCRAFT_GROUNDING_CHECKPOINT = '$groundingCheckpoint'
`$env:VISIONCRAFT_SAM_CHECKPOINT = '$samCheckpoint'
Set-Location '$projectRoot'
& '$pythonExe' '-u' '$appPath' '--port' '$Port'
"@

$jobObjectHandle = New-KillOnCloseJobObject

$pythonProcess = Start-Process -FilePath $windowsPowerShell `
    -ArgumentList "-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", $pythonCommand `
    -WorkingDirectory $projectRoot `
    -PassThru `
    -RedirectStandardOutput $stdoutLog `
    -RedirectStandardError $stderrLog
Add-ProcessToJobObject -Handle $jobObjectHandle -Process $pythonProcess

$tunnelProcess = $null
if (-not $LocalOnly) {
    $tunnelProcess = Start-Process -FilePath $CloudflaredPath `
        -ArgumentList "tunnel", "--protocol", "http2", "--no-autoupdate", "run", "--token", $TunnelToken `
        -WorkingDirectory $projectRoot `
        -PassThru `
        -RedirectStandardOutput $tunnelOutLog `
        -RedirectStandardError $tunnelErrLog
    Add-ProcessToJobObject -Handle $jobObjectHandle -Process $tunnelProcess
}

$state = @{
    python_pid = $pythonProcess.Id
    tunnel_pid = $(if ($tunnelProcess) { $tunnelProcess.Id } else { $null })
    python_path = $pythonExe
    port = $Port
    public_hostname = $PublicHostname
    local_only = [bool]$LocalOnly
    started_at = (Get-Date).ToString("s")
}
$state | ConvertTo-Json | Set-Content -Path $statePath -Encoding UTF8

$null = Register-EngineEvent -SourceIdentifier PowerShell.Exiting -MessageData @{ state_path = $statePath } -Action {
    $path = $event.MessageData.state_path
    if (Test-Path $path) {
        try {
            $savedState = Get-Content $path -Raw | ConvertFrom-Json
            foreach ($pidValue in @($savedState.python_pid, $savedState.tunnel_pid)) {
                if ($pidValue) {
                    Stop-Process -Id ([int]$pidValue) -Force -ErrorAction SilentlyContinue
                }
            }
        }
        catch {
        }
        finally {
            Remove-Item $path -Force -ErrorAction SilentlyContinue
        }
    }
} | Out-Null

try {
    Wait-Until -TimeoutSeconds 90 -Description "Gradio to answer on http://127.0.0.1:$Port" -Condition {
        try {
            (Invoke-WebRequest -UseBasicParsing "http://127.0.0.1:$Port/" -TimeoutSec 5).StatusCode -eq 200
        }
        catch {
            $false
        }
    }

    if (-not $LocalOnly) {
        Wait-Until -TimeoutSeconds 60 -Description "Cloudflare tunnel registration" -Condition {
            if (-not (Test-Path $tunnelErrLog)) {
                return $false
            }

            (Get-Content $tunnelErrLog -Raw) -match "Registered tunnel connection"
        }
    }

    Write-Host ""
    Write-Host "Services are up." -ForegroundColor Green
    Write-Host "Local URL : http://127.0.0.1:$Port"
    if ($LocalOnly) {
        Write-Host "Public URL: tunnel disabled (local-only startup mode)"
        Write-Host "Logs      : .runtime/gradio_app.stdout.log / .runtime/gradio_app.stderr.log"
        Write-Host "Stop      : .\stop_server.ps1 or stop_server.bat"
    }
    else {
        Write-Host "Public URL: https://$PublicHostname"
        Write-Host "Logs      : .runtime/gradio_app.stdout.log / .runtime/gradio_app.stderr.log / .runtime/cloudflared.stderr.log"
        Write-Host "Stop      : .\stop_server.ps1 or stop_server.bat"
    }
    Write-Host "Python    : $pythonExe"
    Write-Host "Grounding : $groundingCheckpoint"
    Write-Host "SAM       : $samCheckpoint"
    Write-Host ""
    if ($LocalOnly) {
        Write-Host "Keep this window open while testing locally. Press Ctrl+C to stop the service." -ForegroundColor Cyan
    }
    else {
        Write-Host "Keep this window open while presenting. Press Ctrl+C to stop both processes." -ForegroundColor Cyan
    }

    while ($true) {
        Start-Sleep -Seconds 5

        if (-not (Get-Process -Id $pythonProcess.Id -ErrorAction SilentlyContinue)) {
            throw "Gradio process exited unexpectedly."
        }

        if ($tunnelProcess -and -not (Get-Process -Id $tunnelProcess.Id -ErrorAction SilentlyContinue)) {
            throw "cloudflared process exited unexpectedly."
        }
    }
}
catch {
    Show-RecentLogs
    throw
}
finally {
    Unregister-Event -SourceIdentifier PowerShell.Exiting -ErrorAction SilentlyContinue
    Stop-ManagedProcess -ProcessId $pythonProcess.Id
    if ($tunnelProcess) {
        Stop-ManagedProcess -ProcessId $tunnelProcess.Id
    }
    Remove-Item $statePath -Force -ErrorAction SilentlyContinue
    if ($jobObjectHandle -ne [IntPtr]::Zero) {
        [ProjectJobObject]::CloseHandle($jobObjectHandle) | Out-Null
    }
}
