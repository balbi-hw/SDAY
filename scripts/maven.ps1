param([Parameter(ValueFromRemainingArguments = $true)][string[]]$MavenArguments)
$ErrorActionPreference = 'Stop'
$workspace = Split-Path $PSScriptRoot -Parent
Set-Location $workspace
$maven = Join-Path $workspace '.tools/apache-maven-3.9.9/bin/mvn.cmd'
if (-not (Test-Path -LiteralPath $maven)) {
    New-Item -ItemType Directory -Force .tools | Out-Null
    $archive = Join-Path $workspace '.tools/maven.zip'
    $baseUrl = 'https://repo.maven.apache.org/maven2/org/apache/maven/apache-maven/3.9.9/apache-maven-3.9.9-bin.zip'
    Invoke-WebRequest $baseUrl -OutFile $archive
    $checksum = (Invoke-WebRequest ($baseUrl + '.sha512')).Content.Trim().Split(' ')[0]
    if ((Get-FileHash -LiteralPath $archive -Algorithm SHA512).Hash -ne $checksum) { throw 'Maven checksum mismatch' }
    Expand-Archive -LiteralPath $archive -DestinationPath (Join-Path $workspace '.tools') -Force
}
& $maven '-f' 'backend/pom.xml' "-Dmaven.repo.local=$workspace/.m2" @MavenArguments
exit $LASTEXITCODE
