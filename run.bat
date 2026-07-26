@echo off
setlocal
cd /d "%~dp0"

.\python_embeded\python.exe -s server\app.py
echo.
echo If you see an error, try running setup.bat first.
pause
