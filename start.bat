@echo off
chcp 65001 >nul
cd /d "%~dp0"

echo ============================================
echo   TrailTracker Node.js - локальный запуск
echo ============================================
echo.

where node >nul 2>nul
if errorlevel 1 (
    echo [ОШИБКА] Node.js не найден.
    echo Установите Node.js с https://nodejs.org и повторите.
    pause
    exit /b 1
)

echo Запуск сервера на http://localhost:3000 ...
start "TrailTracker Server" cmd /k "node server.js"

timeout /t 2 /nobreak >nul

echo Открываю браузер...
start "" "http://localhost:3000"

echo.
echo Сервер запущен в отдельном окне.
echo Чтобы остановить - закройте окно "TrailTracker Server".
echo.
pause
