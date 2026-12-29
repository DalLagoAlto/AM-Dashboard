@echo off
setlocal
title IFC verkleinen (IfcOpenShell -> glTF -> 3D Tiles)

REM conda env 'ifc' op PATH zetten (beide mogelijke bin-mappen)
echo conda env pad: %USERPROFILE%\.conda\envs\ifc
if exist "%USERPROFILE%\.conda\envs\ifc" (
  set "PATH=%USERPROFILE%\.conda\envs\ifc\Library\bin;%USERPROFILE%\.conda\envs\ifc\Scripts;%USERPROFILE%\.conda\envs\ifc;%PATH%"
)
echo =====================================================
echo  IFC-verklein-tool
 echo  Kies een .ifc bestand (bijv. 200MB) in het venster.
echo =====================================================

REM Kies IFC bestand via диалога
REM 1) gesleept bestand (%1), 2) dialog, 3) handmatige invoer
if not "%~1"=="" set "IFC=%~1"
if not defined IFC (
  set "PS1=%TEMP%\kies-ifc.ps1"
  >"%PS1%" echo $f = New-Object System.Windows.Forms.OpenFileDialog
  >>"%PS1%" echo $f.Filter = 'IFC bestanden (*.ifc)|*.ifc'
  >>"%PS1%" echo $f.Title = 'Kies IFC model'
  >>"%PS1%" echo if ($f.ShowDialog() -eq 'OK') { $f.FileName } else { '' }
  for /f "usebackq delims=" %%I in (`powershell -NoProfile -ExecutionPolicy Bypass -File "%PS1%" 2^>nul`) do set "IFC=%%I"
  del "%PS1%" 2>nul
)
if not defined IFC (
  set /p "IFC=Plak hier het volledige pad naar je .ifc bestand: "
)
if not defined IFC (
  echo FOUT: geen bestand opgegeven. Sleep een .ifc op deze bat of kies in het dialog.
  pause
  exit /b 1
)
if not exist "%IFC%" (
  echo FOUT: bestand niet gevonden: "%IFC%"
  pause
  exit /b 1
)

set "OUT=%USERPROFILE%\Documents\ifc-out"
if not exist "%OUT%" mkdir "%OUT%"
set "NAME=%~n1"

echo.
echo [1/2] IFC -> glTF met IfcConvert...
where IfcConvert >nul 2>&1
if errorlevel 1 set "IFCCONVERT=%USERPROFILE%\.conda\envs\ifc\Library\bin\IfcConvert.exe"
if not defined IFCCONVERT set "IFCCONVERT=IfcConvert"
echo commando: "%IFCCONVERT%" "%IFC%" "%OUT%\%NAME%.glb"
"%IFCCONVERT%" "%IFC%" "%OUT%\%NAME%.glb"
echo exit-code: %errorlevel%
if not exist "%OUT%\%NAME%.glb" (
  echo FOUT: geen glb aangemaakt. Probeer zonder --use-world-coords? of check IfcConvert versie.
  pause
  exit /b 1
)
for %%A in ("%OUT%\%NAME%.glb") do echo glb grootte: %%~zA bytes
if errorlevel 1 (
  echo FOUT: IfcConvert gaf een fout.
  pause
  exit /b 1
)

echo [2/2] glTF -> 3D Tiles tileset...
npx --yes 3d-tiles-tools create-tileset "%OUT%\%NAME%.glb" -o "%OUT%\%NAME%_tiles"
if errorlevel 1 (
  echo FOUT bij tileset-conversie.
  pause
  exit /b 1
)

echo.
echo KLAAR! Output in: %OUT%\%NAME%_tiles\tileset.json
echo Gebruik dit tileset in de 3D viewer.
pause
