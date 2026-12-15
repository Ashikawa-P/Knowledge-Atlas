@echo off
setlocal
cd /d "%~dp0"
set PYTHONDONTWRITEBYTECODE=1
set PYTHONUTF8=1
if exist "runtime\python.exe" (
  "runtime\python.exe" -B -X utf8 "server.py" %*
) else (
  py -3 -B -X utf8 "server.py" %*
)
if errorlevel 1 pause
