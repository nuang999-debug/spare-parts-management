@echo off
rem Backs up the production (Neon) database to %USERPROFILE%\SpareParts-backup.
chcp 65001 >nul
cd /d "%~dp0"
node scripts\backup-neon.mjs
echo.
pause
