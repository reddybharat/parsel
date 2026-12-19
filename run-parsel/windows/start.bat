@echo off
rem Starts Parsel: Ollama (if installed) and the backend in the background, frontend
rem in this window, then opens the browser. Close this window (or press Ctrl+C) to stop both.
setlocal
cd /d "%~dp0..\.."
title Parsel - close this window to stop

if not exist venv\Scripts\python.exe goto :not_set_up
if not exist frontend\node_modules goto :not_set_up
if not exist backend\.env goto :not_set_up

echo ============================================
echo   Parsel is starting. Your browser opens at
echo   http://localhost:5173 once it is ready.
echo.
echo   Keep this window open while you use Parsel.
echo   Close it to stop Parsel.
echo ============================================
echo.
call :start_ollama
start "" /b cmd /c "cd backend && ..\venv\Scripts\python.exe -m uvicorn main:app"
venv\Scripts\python.exe run-parsel\open_browser.py --wait backend 60
if errorlevel 1 goto :backend_failed
start "" /b venv\Scripts\python.exe run-parsel\open_browser.py
cd frontend
rem --strictPort: fail instead of silently moving to another port, so the link above stays right.
call npm run dev -- --strictPort
echo.
echo Parsel stopped. See any message above. Close this window to finish.
pause
exit /b 0

:start_ollama
where ollama >nul 2>&1
if errorlevel 1 (
  echo Ollama ... not installed. Ask Parsel stays off until you run setup and answer Y.
  exit /b 0
)
venv\Scripts\python.exe run-parsel\open_browser.py --wait ollama 1
if not errorlevel 1 (
  echo Ollama ... already running
  exit /b 0
)
start "" /b cmd /c "ollama serve >nul 2>&1"
venv\Scripts\python.exe run-parsel\open_browser.py --wait ollama 15
if errorlevel 1 (
  echo Ollama ... didn't start; Ask Parsel won't work this time
) else (
  echo Ollama ... started
)
exit /b 0

:backend_failed
echo Backend didn't start; see the messages above.
pause
exit /b 1

:not_set_up
echo Parsel is not set up yet. Double-click run-parsel\windows\setup.bat first.
pause
exit /b 1
