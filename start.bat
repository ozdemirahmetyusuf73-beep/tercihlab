@echo off
chcp 65001 >nul
cd /d "%~dp0"
set URL=http://localhost:8765

where node >nul 2>nul
if not errorlevel 1 (
  echo TercihLab baslatiliyor...  %URL%
  echo Tarayicida acilmazsa su adresi acin: %URL%
  echo (PWA ve cevrimdisi icin yerel sunucu gerekir; file:// ile acmayin)
  node sunucu.js
  pause
  exit /b 0
)

where python >nul 2>nul
if errorlevel 1 (
  echo Node veya Python bulunamadi.
  echo Node icin: https://nodejs.org/  -  Python icin: https://www.python.org/downloads/
  echo Kurulumda "Add to PATH" secenegini isaretleyin.
  pause
  exit /b 1
)

echo TercihLab baslatiliyor...  %URL%
echo Tarayicida acilmazsa su adresi acin: %URL%
python -m http.server 8765
pause
