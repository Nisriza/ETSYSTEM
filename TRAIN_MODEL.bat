@echo off
rem Double-click to train a new model. See ml/README.md.
title ETS model training
cd /d "%~dp0"
python -c "import pandas, sklearn, joblib" 2>nul || python -m pip install -r ml\requirements.txt
python ml\train\make_model.py %*
echo.
pause
