@echo off
cd /d "%~dp0"
if not exist .venv (
    python -m venv .venv || (echo Can cai Python 3.9+ truoc: https://www.python.org/downloads/ & pause & exit /b 1)
)
call .venv\Scripts\activate.bat
python -m pip install -q --upgrade pip
python -m pip install -q -U -r requirements.txt
start "" http://127.0.0.1:5000
python app.py
pause
