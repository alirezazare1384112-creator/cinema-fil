@echo off
chcp 65001 >nul
setlocal enabledelayedexpansion
cd /d "%~dp0"
title Cinephile Vault
if not defined PORT set "PORT=3000"

if not exist "package.json" goto wrong_place
if not exist "node_modules\next\dist\bin\next" goto install

rem ---------- find a working Node ----------
set "NODE_BIN="
where node.exe >nul 2>nul && set "NODE_BIN=node"
if not defined NODE_BIN if exist "%LOCALAPPDATA%\CinephileNode\node.exe" set "NODE_BIN=%LOCALAPPDATA%\CinephileNode\node.exe"
if not defined NODE_BIN goto no_node

"%NODE_BIN%" -v >nul 2>nul
if errorlevel 1 goto no_node

goto run

rem ---------- first run: install dependencies ----------
:install
echo ============================================================
echo  First run - installing dependencies.
echo  This takes a few minutes. Please keep this window open.
echo ============================================================
set "NPM_BIN="
for /f "delims=" %%i in ('where npm.cmd 2^>nul') do (
  if not defined NPM_BIN (
    call "%%i" -v >nul 2>nul
    if not errorlevel 1 set "NPM_BIN=%%i"
  )
)
if not defined NPM_BIN if exist "%LOCALAPPDATA%\CinephileNode\npm.cmd" set "NPM_BIN=%LOCALAPPDATA%\CinephileNode\npm.cmd"
if not defined NPM_BIN goto no_npm

call "%NPM_BIN%" install --no-audit --no-fund --loglevel=error
if errorlevel 1 (
  echo  Retrying from mirror registry...
  set "PRISMA_ENGINES_MIRROR=https://registry.npmmirror.com/-/binary/prisma"
  call "%NPM_BIN%" install --no-audit --no-fund --loglevel=error --registry=https://registry.npmmirror.com
)
if not exist "node_modules\next\dist\bin\next" goto install_failed

:run
if not exist "src\generated\prisma\client.ts" (
  echo  Preparing database client...
  "%NODE_BIN%" "node_modules\prisma\build\index.js" generate >nul 2>nul
)

rem ---------- already running? then just show it (instant) ----------
"%NODE_BIN%" "tools\launcher.js" up
if not errorlevel 1 (
  echo  Cinephile Vault is already running - opening it now.
  "%NODE_BIN%" "tools\launcher.js" open
  exit /b 0
)

rem ---------- fastest mode available ----------
rem  The launcher helper checks whether a production build (.next-prod) exists
rem  and is newer than the source files.  Fresh build  -> `next start`  (≈1s)
rem  Stale/missing    -> `next dev`      (always correct, but compiles on demand)
set "MODE=dev"
"%NODE_BIN%" "tools\launcher.js" mode > "%TEMP%\cinephile-mode.txt" 2>nul
if exist "%TEMP%\cinephile-mode.txt" set /p MODE=<"%TEMP%\cinephile-mode.txt"
del "%TEMP%\cinephile-mode.txt" >nul 2>nul

echo ============================================================
if /i "%MODE%"=="start" (
  echo  Cinephile Vault - fast start ^(production build^)
) else (
  echo  Cinephile Vault - dev mode ^(source changed or no build^)
  echo  Tip: run  npm run build:fast  once and every start becomes instant.
)
echo  Address: http://localhost:%PORT%
echo  Keep this window open - the server restarts automatically.
echo  To stop the app, close this window.
echo ============================================================

rem ---------- open the browser the moment the server answers ----------
start "" /B "%NODE_BIN%" "tools\launcher.js" open

:serve
if /i "%MODE%"=="start" (
  set "NEXT_DIST_DIR=.next-prod"
  "%NODE_BIN%" "node_modules\next\dist\bin\next" start
) else (
  "%NODE_BIN%" "node_modules\next\dist\bin\next" dev
)

echo.
echo [Cinephile Vault] server stopped - restarting in 3 seconds...
timeout /t 3 /nobreak >nul
goto serve

:wrong_place
echo ============================================================
echo  [ERROR] Wrong folder - package.json was not found here.
echo  Run this file from inside the project folder.
echo ============================================================
explorer .
pause
exit /b 1

:no_node
echo ============================================================
echo  [ERROR] Node.js was not found.
echo   1. Run setup.bat first (it installs Node for you), or
echo   2. Install Node 20+ from https://nodejs.org
echo ============================================================
pause
exit /b 1

:no_npm
echo ============================================================
echo  [ERROR] npm was not found next to Node.
echo  Re-install Node from https://nodejs.org and try again.
echo ============================================================
pause
exit /b 1

:install_failed
echo ============================================================
echo  [ERROR] Installing dependencies failed.
echo  Check your internet/VPN and run this file again.
echo ============================================================
pause
exit /b 1
