@echo off
setlocal
cd /d "%~dp0"
if not exist "index.html" (
  echo ERROR: Existing index.html was not found. No changes were made.
  pause
  exit /b 1
)
if not exist "backups" mkdir "backups"
copy /Y "index.html" "backups\index_before_v2_8_290.html" >nul
if errorlevel 1 (
  echo ERROR: Could not create the backup. No update was applied.
  pause
  exit /b 1
)
copy /Y "new_index.html" "index.html" >nul
if errorlevel 1 (
  echo ERROR: Could not install the new index.html. Restore the backup if needed.
  pause
  exit /b 1
)
echo.
echo Local files prepared for Fozan Press V2.8.290.
echo Previous index backed up to backups\index_before_v2_8_290.html
echo Nothing has been uploaded to GitHub yet.
echo.
pause
