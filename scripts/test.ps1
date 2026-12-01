$ErrorActionPreference = 'Stop'
Set-Location (Split-Path $PSScriptRoot -Parent)
New-Item -ItemType Directory -Force backend/build | Out-Null
$sources = @(Get-ChildItem backend/src/main/java/quiz/*.java, backend/src/test/java/quiz/*.java | ForEach-Object { $_.FullName })
javac -encoding UTF-8 -d backend/build $sources
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
java -cp backend/build quiz.QuestionCatalogTest
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
java -cp backend/build quiz.GameEngineTest
exit $LASTEXITCODE
