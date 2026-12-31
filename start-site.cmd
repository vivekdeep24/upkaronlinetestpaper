@echo off
title Online test series
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js was not found, so the site cannot start.
  goto end
)
node scripts\run-site.js
:end
echo.
echo You can read the messages above, and in site.log in this folder.
echo Press any key to close this window.
pause >nul
