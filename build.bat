@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo.
echo ==============================
echo   词屿 (Lyric Isle) - 打包
echo ==============================
echo.
echo 清理旧构建...
if exist dist rmdir /s /q dist 2>nul
echo 开始构建...
echo.
call npm run build:win
if %ERRORLEVEL% EQU 0 (
    echo.
    echo ==============================
    echo   打包完成！
    echo   产物: dist\词屿-Portable.exe
    echo ==============================
) else (
    echo.
    echo 打包失败 (错误码: %ERRORLEVEL%)
)
pause
