@echo off
chcp 65001 >nul
title Fish Guide Bot
cd /d "%~dp0"
py -3 bot.py
pause
