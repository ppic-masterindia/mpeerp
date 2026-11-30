@echo off
setlocal

cd /d "D:\MPEE ERP\as on 30 11 26"
set "PATH=C:\Program Files\nodejs;%PATH%"

call npm.cmd run build
if errorlevel 1 exit /b 1

start "MPEE ERP Server" cmd /k "npm.cmd start"
timeout /t 5 /nobreak >nul
start "MPEE ERP Public Tunnel" cmd /k ""C:\Program Files (x86)\cloudflared\cloudflared.exe" tunnel --url http://localhost:3000"
