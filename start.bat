@echo off
setlocal
chcp 65001 >nul 2>&1
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0start.ps1" %*
if not "%ERRORLEVEL%"=="0" (
  echo.
  pause
)
