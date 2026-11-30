@echo off
cd /d "%~dp0"
if not exist node_modules (
  echo Installing components - first time only...
  call npm install
)
echo Opening the app in your browser. Close this window to stop it.
call npx vite --port 5180 --open
