@echo off
setlocal
cd /d "%~dp0"
title YMM Music - Server + Cloudflare

where powershell.exe >nul 2>nul
if errorlevel 1 (
  echo [ERROR] PowerShell is required.
  pause
  exit /b 1
)

powershell.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%~dp0start-cloudflare.ps1"
set "EXIT_CODE=%ERRORLEVEL%"

if not "%EXIT_CODE%"=="0" (
  echo.
  echo Startup failed. Error code: %EXIT_CODE%
  pause
)
exit /b %EXIT_CODE%
