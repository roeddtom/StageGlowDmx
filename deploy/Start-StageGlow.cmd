@echo off
cd /d "%~dp0"
echo StageGlow is starting. Your browser will open http://localhost:8080.
echo Leave this window open while using StageGlow. Press Ctrl+C to stop it.
echo.
stageglow.exe -listen 127.0.0.1:8080 -data "%~dp0data" -open-local-browser
echo.
echo StageGlow stopped. If it failed to start, check the message above.
pause
