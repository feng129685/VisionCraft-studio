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

Write-Host "Installing cloudflared as a Windows service ..."
& $CloudflaredPath service install $TunnelToken
Write-Host "Service install command completed."
