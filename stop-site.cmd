@echo off
title Stop the online test series
cd /d "%~dp0"
node scripts\run-site.js --stop
echo Press any key to close this window.
pause >nul
