@echo off
chcp 65001 >nul
title Fish Guide Bot
cd /d "%~dp0"
if exist "python\python.exe" (
    "python\python.exe" bot.py
) else (
    py -3 bot.py
)
pause
