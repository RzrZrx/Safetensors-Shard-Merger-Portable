@echo off
setlocal enabledelayedexpansion
cd /d "%~dp0"

echo ============================================================
echo   Safetensors Shard Merger - Setup
echo   This will download Python and install all dependencies.
echo ============================================================
echo.

set PYTHON_VERSION=3.11.9
set PYTHON_DIR=python_embeded

:: -----------------------------------------------------------
:: Step 1: Download Python embeddable package
:: -----------------------------------------------------------
if exist "%PYTHON_DIR%\python.exe" (
    echo [OK] Python already installed. Skipping download.
    goto install_deps
)

echo [1/4] Downloading Python %PYTHON_VERSION% embeddable package...
curl -L -o python_embed.zip "https://www.python.org/ftp/python/%PYTHON_VERSION%/python-%PYTHON_VERSION%-embed-amd64.zip"

if not exist python_embed.zip (
    echo [ERROR] Failed to download Python. Check your internet connection.
    pause
    exit /b 1
)

echo [2/4] Extracting Python...
mkdir "%PYTHON_DIR%" 2>nul
tar -xf python_embed.zip -C "%PYTHON_DIR%"
del python_embed.zip

:: -----------------------------------------------------------
:: Step 2: Enable pip support (uncomment 'import site' in ._pth)
:: -----------------------------------------------------------
echo [3/4] Configuring Python paths...

:: Create Lib\site-packages directory (like ComfyUI does)
mkdir "%PYTHON_DIR%\Lib\site-packages" 2>nul

:: Patch the ._pth file: uncomment 'import site' and add app path
for %%f in ("%PYTHON_DIR%\python*._pth") do (
    powershell -NoProfile -Command "(Get-Content '%%f') -replace '^\s*#\s*import site','import site' | Set-Content '%%f'"
    echo       Patched %%f
)

:: -----------------------------------------------------------
:: Step 3: Install pip
:: -----------------------------------------------------------
echo [4/4] Installing pip...
curl -L -o "%PYTHON_DIR%\get-pip.py" "https://bootstrap.pypa.io/get-pip.py"

if not exist "%PYTHON_DIR%\get-pip.py" (
    echo [ERROR] Failed to download get-pip.py.
    pause
    exit /b 1
)

"%PYTHON_DIR%\python.exe" "%PYTHON_DIR%\get-pip.py" --no-warn-script-location

:: -----------------------------------------------------------
:: Step 4: Install dependencies
:: -----------------------------------------------------------
:install_deps
echo.
echo Installing Python packages...

echo   - flask...
"%PYTHON_DIR%\python.exe" -s -m pip install flask --no-warn-script-location -q

echo   - safetensors...
"%PYTHON_DIR%\python.exe" -s -m pip install safetensors --no-warn-script-location -q

echo   - psutil...
"%PYTHON_DIR%\python.exe" -s -m pip install psutil --no-warn-script-location -q

echo   - numpy...
"%PYTHON_DIR%\python.exe" -s -m pip install numpy --no-warn-script-location -q

echo   - torch (CPU-only, ~200MB download)...
"%PYTHON_DIR%\python.exe" -s -m pip install torch --index-url https://download.pytorch.org/whl/cpu --no-warn-script-location -q

echo.
echo ============================================================
echo   Setup complete! Run 'run.bat' to start the application.
echo ============================================================
echo.
pause
