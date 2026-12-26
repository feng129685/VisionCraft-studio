@echo off
setlocal
title VisionCraft Studio - Start Local Server
cd /d "%~dp0"

echo [VisionCraft-Studio] Starting local server...
echo.

powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\start_server_launcher.ps1" %*

echo.
echo Press any key to close this window.
pause >nul
