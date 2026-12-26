param(
    [Parameter(Mandatory = $true)]
    [string]$TunnelToken,
    [string]$CloudflaredPath = $env:VISIONCRAFT_CLOUDFLARED_PATH
)

if ([string]::IsNullOrWhiteSpace($CloudflaredPath)) {
    $cloudflaredCommand = Get-Command cloudflared -ErrorAction SilentlyContinue
    if ($cloudflaredCommand) {
        $CloudflaredPath = $cloudflaredCommand.Source
    }
}

if (-not (Test-Path $CloudflaredPath)) {
    throw "cloudflared not found. Install cloudflared or set VISIONCRAFT_CLOUDFLARED_PATH."
}

Write-Host "Starting cloudflared named tunnel with token ..."
& $CloudflaredPath tunnel --no-autoupdate run --token $TunnelToken
