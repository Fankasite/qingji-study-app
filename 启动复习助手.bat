@echo off
chcp 65001 >nul
echo ==========================================
echo   轻记 · 碎片化复习助手 (PWA 手机/电脑端)
echo ==========================================
for /f "tokens=2 delims=:" %%a in ('ipconfig ^| findstr /i "IPv4"') do (
  for /f "tokens=*" %%b in ("%%a") do echo 手机同Wi-Fi访问地址: http://%%b:8080/
)
echo 电脑本地访问地址: http://127.0.0.1:8080/
echo.
start "" http://127.0.0.1:8080/
python -m http.server 8080 --directory "%~dp0" --bind 0.0.0.0
pause
