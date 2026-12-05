@echo off
setlocal
cd /d "%~dp0"

where python >nul 2>&1
if errorlevel 1 (
    echo Python was not found. Install Python 3 and try again.
    pause
    exit /b 1
)

docker compose up -d --build
if errorlevel 1 (
    echo Failed to start Docker services. Check that Docker Desktop is running.
    pause
    exit /b 1
)

start "Schedule Portal Frontend" cmd /k python -m http.server 8080 --directory frontend
timeout /t 2 /nobreak >nul
start "" "http://localhost:8080"

echo Schedule Portal started.
echo Enter a schedule number or link on the page to load the schedule.
endlocal
