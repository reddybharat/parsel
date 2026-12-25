@echo off
rem Forgot your Parsel password? Sets a new one for an account on this computer.
setlocal
cd /d "%~dp0..\.."
title Parsel - reset password

if not exist venv\Scripts\python.exe goto :not_set_up
if not exist backend\.env goto :not_set_up

echo ============================================
echo   Reset your Parsel password
echo   Your transactions and settings are kept.
echo ============================================
echo.
cd backend
..\venv\Scripts\python.exe -m auth.reset_password
set "RESULT=%errorlevel%"
echo.
pause
exit /b %RESULT%

:not_set_up
echo Parsel is not set up yet. Double-click run-parsel\windows\setup.bat first.
pause
exit /b 1
