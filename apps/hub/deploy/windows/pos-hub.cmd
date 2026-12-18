@echo off
rem 10 A6h (HA5-19): the operator command. Sets POS_HUB_HOME and POS_HUB_CONFIG (section 7.5) and runs
rem `launcher cli <args>` with the launcher's own Node copy; the launcher runs the hub build A6b picks (or --build).
rem Installed as C:\Program Files\PosHub\pos-hub.cmd, folder on the machine PATH. The hub refuses commands
rem run by anyone but an elevated Administrator (host.isHubOperator).
setlocal
set "POS_HUB_HOME=%ProgramData%\PosHub"
set "POS_HUB_CONFIG=%ProgramData%\PosHub\config.json"
"%~dp0launcher\pos-hub-launcher.exe" "%~dp0launcher\launcher.mjs" cli %*
exit /b %ERRORLEVEL%
