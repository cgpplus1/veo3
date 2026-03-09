@echo off
echo =================================================
echo   🚀 Veo 3 Project Environment Setup (Batch)
echo =================================================
echo.

:: --- 1) Install FFmpeg via Chocolatey ---
echo [1/4] Installing FFmpeg via Chocolatey...
choco install ffmpeg -y
echo.

:: --- 2) Check Node.js installation ---
echo [2/4] Checking Node.js installation...
where node >nul 2>nul
if %errorlevel% neq 0 (
    echo ❌ Node.js not found in PATH. Adding default path...
    setx /M PATH "%PATH%;C:\Program Files\nodejs\"
    echo ✅ Node.js path added: C:\Program Files\nodejs\
) else (
    for /f "tokens=*" %%i in ('node -v') do echo ✅ Node.js found: %%i
)
echo.

:: --- 3) Check Python installation ---
echo [3/4] Checking Python installation...
where python >nul 2>nul
if %errorlevel% neq 0 (
    echo ❌ Python not found in PATH. Adding default path...
    set "pyPath=C:\Users\%USERNAME%\AppData\Local\Programs\Python\Python311"
    set "pyScripts=%pyPath%\Scripts"
    setx /M PATH "%PATH%;%pyPath%;%pyScripts%"
    echo ✅ Python path added: %pyPath%
    echo ✅ Python Scripts path added: %pyScripts%
) else (
    for /f "tokens=*" %%i in ('python --version') do echo ✅ Python found: %%i
)
echo.

:: --- 4) Verify tools ---
echo [4/4] Verifying installations...
for /f "tokens=*" %%i in ('ffmpeg -version ^| findstr /c:"ffmpeg version"') do echo FFmpeg: %%i
for /f "tokens=*" %%i in ('ffprobe -version ^| findstr /c:"ffprobe version"') do echo FFprobe: %%i
for /f "tokens=*" %%i in ('node -v') do echo Node.js: %%i
for /f "tokens=*" %%i in ('npm -v') do echo npm: %%i
for /f "tokens=*" %%i in ('python --version') do echo Python: %%i
for /f "tokens=*" %%i in ('pip --version') do echo pip: %%i
echo.

echo =================================================
echo ✅ Setup complete! 
echo 🔄 Please restart Command Prompt or PC if new PATH entries were added.
echo =================================================
pause
