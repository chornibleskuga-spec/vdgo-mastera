@echo off
chcp 65001 >nul
title ВДГО Мастер — локальный запуск
echo ========================================
echo     ВДГО МАСТЕР — ЛОКАЛЬНЫЙ ЗАПУСК
echo ========================================
echo.

where node >nul 2>&1
if errorlevel 1 (
    echo [X] Node.js не найден.
    echo.
    echo Приложению нужен только Node.js для локального просмотра.
    echo Скачайте LTS-версию: https://nodejs.org
    echo После установки запустите этот файл снова.
    echo.
    pause
    exit /b 1
)

echo [+] Node.js найден
echo [+] Сервер: http://127.0.0.1:4173/
echo.
echo Открываю браузер. Закройте это окно, чтобы остановить сервер.
echo.

start "" "http://127.0.0.1:4173/"
node "%~dp0server.js"
pause
