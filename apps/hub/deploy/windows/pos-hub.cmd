@echo off
rem spec 10 A6h, 3.3: the operator command on Windows (C:\Program Files\PosHub\pos-hub.cmd, on the
rem Administrators' PATH). Sets the hub's folders and runs the launcher in cli mode, which runs hub.mjs <args> of the
rem build A6b picks (or --build <version>). Exit code = the hub's.
setlocal
set "POS_HUB_HOME=%ProgramData%\PosHub"
set "POS_HUB_CONFIG=%ProgramData%\PosHub\config.json"
"%~dp0launcher\pos-hub-launcher.exe" "%~dp0launcher\launcher.mjs" cli %*
exit /b %ERRORLEVEL%
