@echo off
title Browser Together
chcp 65001 > nul
color 0A

echo.
echo  ╔══════════════════════════════════════╗
echo  ║        BROWSER TOGETHER  🌐          ║
echo  ║   Share a browser session over LAN  ║
echo  ╚══════════════════════════════════════╝
echo.

:: Install dependencies if missing
if not exist node_modules (
    echo  [1/2] Installing dependencies...
    call npm install
    if errorlevel 1 ( echo  ERROR: npm install failed. & pause & exit /b 1 )
    echo.
    echo  [2/2] Installing Playwright browser...
    call npx playwright install chromium
    if errorlevel 1 ( echo  ERROR: Playwright install failed. & pause & exit /b 1 )
    echo.
)

:: Start server then open browser
echo  Starting server...
echo.
start "" "http://localhost:3000"
node server.js

pause
