@echo off
setlocal
title IFC verkleinen (IfcOpenShell -> glTF -> 3D Tiles)

REM conda env 'ifc' op PATH zetten (als die bestaat)
if exist "%USERPROFILE%\.conda\envs\ifc\Library\bin\IfcConvert.exe" (
  set "PATH=%USERPROFILE%\.conda\envs\ifc\Library\bin;%PATH%"
)
echo =====================================================
echo  IFC-verklein-tool
 echo  Kies een .ifc bestand (bijv. 200MB) in het venster.
echo =====================================================

REM Kies IFC bestand via диалога
for /f "delims=" %%I in ('powershell -NoProfile -Command "$f=New-Object System.Windows.Forms.OpenFileDialog; $f.Filter='IFC bestanden (*.ifc)|*.ifc'; $f.Title='Kies IFC model'; if($f.ShowDialog()-eq'OK'){$f.FileName}else{exit 1}"') do set "IFC=%%I"
if not defined IFC exit /b 1

set "OUT=%~dp0out"
if not exist "%OUT%" mkdir "%OUT%"
set "NAME=%~n1"

echo.
echo [1/2] IFC -> glTF met IfcConvert...
IfcConvert "%IFC%" "%OUT%\%NAME%.glb" --use-world-coords
if errorlevel 1 (
  echo FOUT: IfcConvert niet gevonden. Installeer IfcOpenShell: conda install -c conda-forge ifcopenshell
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
