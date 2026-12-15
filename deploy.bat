@echo off
setlocal
cd /d "%~dp0" || exit /b 1

if /i "%~1"=="--backend" (
    py -3 "%~dp0backend\deploy_gas.py" || exit /b 1
    exit /b 0
)

git status --short || exit /b 1
set "SURVEY_BRANCH="
for /f "delims=" %%B in ('git branch --show-current') do set "SURVEY_BRANCH=%%B"
if not "%SURVEY_BRANCH%"=="main" (
    echo Switch to main before deploying GitHub Pages.
    exit /b 1
)

git add -A || exit /b 1
git diff --cached --quiet
if errorlevel 2 exit /b 1
if errorlevel 1 (
    git diff --cached --stat
    choice /m "Commit and publish these changes"
    if errorlevel 2 exit /b 1
    git commit -m "Update survey system" || exit /b 1
)

git -c credential.helper= -c "credential.helper=!gh auth git-credential" push https://github.com/lab-google/Survey.git main || exit /b 1
echo GitHub Actions: https://github.com/lab-google/Survey/actions
echo GitHub Pages: https://lab-google.github.io/Survey/
