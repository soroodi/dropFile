@echo off
setlocal EnableExtensions
cd /d "%~dp0"
title dropFile
chcp 65001 >nul

rem ---------------------------------------------------------------------------
rem  Find Node.js. First try PATH, then the usual install folders (Node is not
rem  always added to PATH on Windows).
rem ---------------------------------------------------------------------------
set "NODE_EXE="
set "NODE_DIR="

for /f "delims=" %%N in ('where node 2^>nul') do if not defined NODE_EXE set "NODE_EXE=%%N"

if not defined NODE_EXE call :find_node "%ProgramFiles%\nodejs"
if not defined NODE_EXE if defined ProgramW6432 call :find_node "%ProgramW6432%\nodejs"
if not defined NODE_EXE call :find_node "%ProgramFiles(x86)%\nodejs"
if not defined NODE_EXE if defined LOCALAPPDATA call :find_node "%LOCALAPPDATA%\Programs\nodejs"
if not defined NODE_EXE if defined NVM_SYMLINK call :find_node "%NVM_SYMLINK%"
if not defined NODE_EXE if defined VOLTA_HOME call :find_node "%VOLTA_HOME%\bin"
if not defined NODE_EXE if defined LOCALAPPDATA call :find_node "%LOCALAPPDATA%\Volta\bin"
if not defined NODE_EXE if defined APPDATA call :find_node "%APPDATA%\npm"
if not defined NODE_EXE if defined USERPROFILE call :find_node "%USERPROFILE%\scoop\apps\nodejs\current"
if not defined NODE_EXE if defined USERPROFILE call :find_node "%USERPROFILE%\scoop\apps\nodejs-lts\current"
if not defined NODE_EXE call :find_node "C:\nodejs"

if not defined NODE_EXE (
  echo.
  echo   Node.js was not found on this computer.
  echo   Install Node.js 20 or newer from https://nodejs.org/ and run this file again.
  echo.
  pause
  exit /b 1
)

rem Make node and npm visible to npm install and server.js.
if defined NODE_DIR set "PATH=%NODE_DIR%;%PATH%"

set "NODE_MAJOR="
for /f "tokens=1 delims=." %%V in ('node -p "process.versions.node" 2^>nul') do set "NODE_MAJOR=%%V"
if defined NODE_MAJOR if %NODE_MAJOR% LSS 20 (
  echo.
  echo   dropFile needs Node.js 20 or newer, but version %NODE_MAJOR% was found:
  echo   %NODE_EXE%
  echo   Install a newer Node.js from https://nodejs.org/ and run this file again.
  echo.
  pause
  exit /b 1
)

if not exist node_modules (
  echo.
  echo   First run: installing dropFile dependencies...
  call npm install
  if errorlevel 1 (
    echo.
    echo   Dependency installation failed. Check your internet connection and try again.
    echo.
    pause
    exit /b 1
  )
)

echo.
echo   Starting dropFile... your browser will open automatically.
echo   Keep this window open while you use dropFile. Press Ctrl+C to stop.
echo.
node server.js --open
echo.
pause
exit /b 0

:find_node
if exist "%~1\node.exe" (
  set "NODE_EXE=%~1\node.exe"
  set "NODE_DIR=%~1"
)
exit /b 0
