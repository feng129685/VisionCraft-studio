@echo off
setlocal
title VisionCraft Studio - Stop Server
cd /d "%~dp0"

echo [VisionCraft-Studio] Stopping server...
echo.

powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0stop_server.ps1"

echo.
echo Press any key to close this window.
pause >nul
