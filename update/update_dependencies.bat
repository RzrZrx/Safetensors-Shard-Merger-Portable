@echo off
setlocal
cd /d "%~dp0"

echo -
echo This will try to update all python dependencies.
echo -
pause
..\python_embeded\python.exe -s -m pip install --upgrade flask safetensors psutil numpy --no-warn-script-location
..\python_embeded\python.exe -s -m pip install --upgrade torch --index-url https://download.pytorch.org/whl/cpu --no-warn-script-location
pause
