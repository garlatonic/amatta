@echo off
setlocal
cd /d "%~dp0" || goto :failed
if /i "%~1"=="--prepare" goto :prepareOnly
call :prepare
if errorlevel 1 goto :failed
start "" "%electronDir%\electron.exe" .
if errorlevel 1 goto :failed
exit /b 0

:prepareOnly
if not defined AMATTA_BUILD_LOG exit /b 1
call :prepare > "%AMATTA_BUILD_LOG%" 2>&1
exit /b %errorlevel%

:prepare
call npm.cmd run build
if errorlevel 1 exit /b 1
set "electronDir=node_modules\electron\dist"
if defined ELECTRON_OVERRIDE_DIST_PATH set "electronDir=%ELECTRON_OVERRIDE_DIST_PATH%"
if not exist "%electronDir%\electron.exe" (
    node -e "require('electron')"
    if errorlevel 1 exit /b 1
)
exit /b 0

:failed
if /i "%~1"=="--prepare" exit /b 1
pause
exit /b 1
