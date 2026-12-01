$ErrorActionPreference = 'Stop'
Set-Location (Split-Path $PSScriptRoot -Parent)
& "$PSScriptRoot/maven.ps1" '-q' '-DskipTests' 'package'
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
java -jar backend/target/quiz-room-1.0.0.jar
exit $LASTEXITCODE
