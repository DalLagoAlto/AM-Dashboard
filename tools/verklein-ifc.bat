@echo off
setlocal enabledelayedexpansion
title IFC batch-conversie (IFC-In -> IFC-Out)

set "IN=%~dp0IFC-In"
set "OUT=%~dp0IFC-Out"
if not exist "%IN%" mkdir "%IN%"
if not exist "%OUT%" mkdir "%OUT%"

echo conda env pad: %USERPROFILE%\.conda\envs\ifc
if exist "%USERPROFILE%\.conda\envs\ifc" (
  set "PATH=%USERPROFILE%\.conda\envs\ifc\Library\bin;%USERPROFILE%\.conda\envs\ifc\Scripts;%USERPROFILE%\.conda\envs\ifc;%PATH%"
)

where IfcConvert >nul 2>&1
if errorlevel 1 set "IFCCONVERT=%USERPROFILE%\.conda\envs\ifc\Library\bin\IfcConvert.exe"
if not defined IFCCONVERT set "IFCCONVERT=IfcConvert"

echo.
echo Gooi .ifc bestanden in: %IN%
echo Output verschijnt in:   %OUT%
echo.

for %%F in ("%IN%\*.ifc") do (
  set "NAME=%%~nF"
  echo [1/2] !NAME!.ifc -> glTF...
  "%IFCCONVERT%" "%%F" "%OUT%\!NAME!.glb"
  if errorlevel 1 (
    echo FOUT bij !NAME!.ifc
  ) else (
    echo [2/2] !NAME!.glb -> 3D Tiles...
    npx --yes 3d-tiles-tools create-tileset "%OUT%\!NAME!.glb" -o "%OUT%\!NAME!_tiles"
    if errorlevel 1 (echo FOUT tileset !NAME!) else (echo OK: %OUT%\!NAME!_tiles\tileset.json)
  )
)

echo.
echo KLAAR! Alles staat in %OUT%
pause
