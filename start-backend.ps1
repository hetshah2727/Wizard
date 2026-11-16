# Starts the FastAPI backend (Windows PowerShell). Run from the project root.
$ErrorActionPreference = "Stop"
Set-Location "$PSScriptRoot\backend"
if (-not (Test-Path ".venv\Scripts\python.exe")) { throw "Virtual env missing. See README: Backend setup." }
$env:HF_HUB_DISABLE_SYMLINKS_WARNING = "1"
& .\.venv\Scripts\python.exe -m uvicorn main:app --host 127.0.0.1 --port 8000
