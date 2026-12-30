@echo off
rem Table QR load test (docs/runbooks/qr-load.md)
"%~dp0pos-hub.exe" "%~dp0load.mjs" %*
echo.
pause
