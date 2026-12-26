@echo off
setlocal
cd /d "%~dp0"
chcp 65001 >nul
title VisionCraft Local Demo
node scripts/start-demo.mjs %*
if errorlevel 1 pause
