@echo off
setlocal
cd /d "%~dp0"
where node >nul 2>&1
if errorlevel 1 (
  echo Install Node.js 22.12 or newer LTS from https://nodejs.org/
  pause
  exit /b 1
)
if not exist node_modules\miniflare\package.json (
  call npm ci
  if errorlevel 1 (
    pause
    exit /b 1
  )
)
call npm run lan
if errorlevel 1 pause
