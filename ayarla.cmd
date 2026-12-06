@echo off
rem Makineye ozel ayarlari ve sifreleri sorar, heal.env dosyasina yazar. Sifreler gizli girilir.
powershell -NoProfile -File "%~dp0tools\setup-secrets.ps1"
pause
