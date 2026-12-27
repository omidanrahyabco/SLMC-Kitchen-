@echo off
setlocal EnableExtensions
title SLMC Coating Kitchen Workbench v5 - Build Windows EXE
set "LOG=%~dp0build_windows_log.txt"
echo ==== SLMC Workbench v5 Build Started %DATE% %TIME% ==== > "%LOG%"

set "PYCMD="
where py >nul 2>&1 && set "PYCMD=py -3"
if not defined PYCMD (
  where python >nul 2>&1 && set "PYCMD=python"
)
if not defined PYCMD (
  echo [ERROR] Python 3.10+ not found in PATH. | tee -a "%LOG%" 2>nul
  echo [ERROR] Python 3.10+ not found in PATH. >> "%LOG%"
  echo Please install Python 3.11 from python.org and enable "Add Python to PATH".
  pause
  exit /b 1
)

echo Using Python: %PYCMD%
echo Using Python: %PYCMD% >> "%LOG%"
%PYCMD% -c "import sys; assert sys.version_info >= (3,10), sys.version" >> "%LOG%" 2>&1
if errorlevel 1 (
  echo [ERROR] Python 3.10 or newer is required.
  echo [ERROR] Python 3.10 or newer is required. >> "%LOG%"
  pause
  exit /b 1
)

echo Upgrading pip and installing dependencies...
%PYCMD% -m pip install --upgrade pip >> "%LOG%" 2>&1
%PYCMD% -m pip install -r "%~dp0requirements.txt" pyinstaller >> "%LOG%" 2>&1
if errorlevel 1 (
  echo [ERROR] Failed to install dependencies. See build_windows_log.txt
  pause
  exit /b 1
)

echo Building standalone SLMC_Workbench.exe...
%PYCMD% -m PyInstaller --noconfirm --clean "%~dp0SLMC_Workbench.spec" >> "%LOG%" 2>&1
if errorlevel 1 (
  echo [ERROR] PyInstaller build failed. See build_windows_log.txt
  pause
  exit /b 1
)

echo.
echo [SUCCESS] Standalone EXE built at: %~dp0dist\SLMC_Workbench.exe
echo [SUCCESS] Build finished %DATE% %TIME% >> "%LOG%"
pause
