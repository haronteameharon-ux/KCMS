@echo off
cd /d "%~dp0"
set "PY="
py -3 --version >nul 2>nul && set "PY=py -3"
if not defined PY python --version >nul 2>nul && set "PY=python"
if not defined PY (
  echo.
  echo   Python is not on this computer yet.
  echo   Get it from https://www.python.org/downloads/
  echo   In the installer, tick "Add python.exe to PATH". Then open this file again.
  echo.
  pause
  exit /b 1
)
title KCMS: make the school admin
%PY% scripts\import_accounts.py school-admin
echo.
pause
