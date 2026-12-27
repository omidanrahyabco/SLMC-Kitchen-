@echo off
setlocal
title SLMC Coating Kitchen Workbench v5
set "PYCMD="
where py >nul 2>&1 && set "PYCMD=py -3"
if not defined PYCMD (
  where python >nul 2>&1 && set "PYCMD=python"
)
if not defined PYCMD (
  echo [ERROR] Python 3.10+ not found. You can also open SLMC_Coating_Workbench_Standalone_FA.html directly in Edge or Chrome.
  pause
  exit /b 1
)
%PYCMD% "%~dp0app.py"
if errorlevel 1 (
  echo [ERROR] App exited with an error.
  pause
)
