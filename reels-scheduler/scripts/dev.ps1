<#
.SYNOPSIS
  Local development without Docker: a portable PostgreSQL 18 in tools/, plus helpers to run
  and test the backend with a capped JVM heap.

.EXAMPLE
  .\scripts\dev.ps1 setup     # one-time: download PostgreSQL, create the database, write backend/.env
  .\scripts\dev.ps1 start     # start PostgreSQL (port 5432)
  .\scripts\dev.ps1 run       # run the backend on http://localhost:8085
  .\scripts\dev.ps1 test      # run all backend tests
  .\scripts\dev.ps1 status
  .\scripts\dev.ps1 stop

  Machines WITH Docker can use `docker compose up` from the reels-scheduler folder instead.
#>
param([Parameter(Position = 0)][ValidateSet('setup', 'start', 'stop', 'status', 'run', 'test')][string]$Command = 'status')

$ErrorActionPreference = 'Stop'
$Root      = Split-Path -Parent $PSScriptRoot
$Tools     = Join-Path $Root 'tools'
$PgHome    = Join-Path $Tools 'postgres'
$PgData    = Join-Path $Tools 'pgdata'
$PgLog     = Join-Path $Tools 'postgres.log'
$Backend   = Join-Path $Root 'backend'
$EnvFile   = Join-Path $Backend '.env'
$PgVersion = '18.7.0'          # zonky's packaging of the official PostgreSQL build (Maven Central)
$Port      = 5432
$DbName    = 'reels'
$DbUser    = 'reels'

function Get-PgCtl { Join-Path $PgHome 'bin\pg_ctl.exe' }

function Test-PgRunning {
    if (-not (Test-Path (Get-PgCtl))) { return $false }
    & (Get-PgCtl) status -D $PgData *> $null
    return $LASTEXITCODE -eq 0
}

function New-RandomBase64([int]$bytes) {
    $b = New-Object byte[] $bytes
    [System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b)
    [Convert]::ToBase64String($b)
}

function Install-Postgres {
    if (Test-Path (Get-PgCtl)) { Write-Host "PostgreSQL already installed in $PgHome"; return }
    New-Item -ItemType Directory -Force $Tools | Out-Null
    $jarName = "embedded-postgres-binaries-windows-amd64-$PgVersion.jar"
    $m2 = Join-Path $env:USERPROFILE ".m2\repository\io\zonky\test\postgres\embedded-postgres-binaries-windows-amd64\$PgVersion\$jarName"
    $jar = Join-Path $Tools ($jarName + '.zip')   # a .jar is a zip; Expand-Archive insists on the .zip extension
    if (Test-Path $m2) {
        Copy-Item $m2 $jar
    } else {
        $url = "https://repo1.maven.org/maven2/io/zonky/test/postgres/embedded-postgres-binaries-windows-amd64/$PgVersion/$jarName"
        Write-Host "Downloading PostgreSQL $PgVersion ..."
        Invoke-WebRequest $url -OutFile $jar -UseBasicParsing
    }
    $unzip = Join-Path $Tools 'pg-unzip'
    Expand-Archive -Path $jar -DestinationPath $unzip -Force          # a .jar is a zip
    New-Item -ItemType Directory -Force $PgHome | Out-Null
    $txz = Get-ChildItem $unzip -Filter *.txz | Select-Object -First 1
    tar -xf $txz.FullName -C $PgHome                                   # Windows tar handles .txz
    Remove-Item $unzip, $jar -Recurse -Force
    Write-Host "PostgreSQL $PgVersion installed in $PgHome"
}

function Initialize-Database([string]$password) {
    if (Test-Path (Join-Path $PgData 'PG_VERSION')) {
        Write-Host "Database cluster already exists in $PgData"
    } else {
        $pwFile = Join-Path $Tools 'pwfile.tmp'
        Set-Content -Path $pwFile -Value $password -NoNewline -Encoding ascii
        try {
            & (Join-Path $PgHome 'bin\initdb.exe') -D $PgData -U $DbUser --auth=scram-sha-256 --pwfile=$pwFile -E UTF8 --locale=C | Out-Host
            if ($LASTEXITCODE -ne 0) { throw 'initdb failed' }
        } finally {
            Remove-Item $pwFile -Force -ErrorAction SilentlyContinue
        }
    }
    $marker = Join-Path $PgData '.reels-db-created'
    if (Test-Path $marker) { return }
    if (Test-PgRunning) { throw 'Stop PostgreSQL before setup: .\scripts\dev.ps1 stop' }
    # No psql in this minimal build: create the database in single-user mode. cmd does the
    # redirection from a plain-ASCII file (PowerShell 5.1 pipes would add a BOM, and would treat
    # PostgreSQL's normal stderr logging as errors).
    $sql = Join-Path $Tools 'create-db.sql'
    Set-Content -Path $sql -Value "CREATE DATABASE $DbName;" -Encoding ascii
    $postgres = Join-Path $PgHome 'bin\postgres.exe'
    try {
        $out = cmd /c "`"$postgres`" --single -D `"$PgData`" postgres < `"$sql`" 2>&1"
    } finally {
        Remove-Item $sql -Force -ErrorAction SilentlyContinue
    }
    $text = ($out | Out-String)
    if ($text -match 'ERROR' -and $text -notmatch 'already exists') { throw "Creating the database failed:`n$text" }
    New-Item -ItemType File $marker | Out-Null
    Write-Host "Created database '$DbName' (user '$DbUser')"
}

function Write-EnvFile([string]$dbPassword) {
    if (Test-Path $EnvFile) { Write-Host "Keeping existing $EnvFile"; return }
    $ownerPassword = 'change-me-' + (New-RandomBase64 9).Replace('/', 'x').Replace('+', 'y')
    @"
# Local development settings (read by Spring Boot like environment variables). Never commit.
DB_URL=jdbc:postgresql://localhost:$Port/$DbName
DB_USER=$DbUser
DB_PASSWORD=$dbPassword
APP_ENCRYPTION_KEY=$(New-RandomBase64 32)
APP_OWNER_EMAIL=owner@example.com
APP_OWNER_PASSWORD=$ownerPassword
CORS_ALLOWED_ORIGINS=http://localhost:5173
COOKIE_SECURE=false
"@ | Set-Content -Path $EnvFile -Encoding utf8
    Write-Host "Wrote $EnvFile"
    Write-Host "  Owner sign-in: owner@example.com / $ownerPassword  (change it after first sign-in)"
}

function Read-EnvValue([string]$name) {
    if (-not (Test-Path $EnvFile)) { return $null }
    $line = Get-Content $EnvFile | Where-Object { $_ -match "^$name=" } | Select-Object -First 1
    if ($line) { return $line.Substring($name.Length + 1) }
}

switch ($Command) {
    'setup' {
        Install-Postgres
        $dbPassword = Read-EnvValue 'DB_PASSWORD'
        if (-not $dbPassword) { $dbPassword = (New-RandomBase64 18).Replace('/', 'x').Replace('+', 'y') }
        # Save the password BEFORE the cluster is created with it, so a failed run can't leave
        # a database whose password is recorded nowhere.
        Write-EnvFile $dbPassword
        Initialize-Database $dbPassword
        Write-Host "`nSetup complete. Next: .\scripts\dev.ps1 start  then  .\scripts\dev.ps1 run"
    }
    'start' {
        if (Test-PgRunning) { Write-Host "PostgreSQL is already running on port $Port"; break }
        # Through cmd with output redirected: otherwise the server inherits PowerShell's output
        # pipe and the call never returns.
        cmd /c "`"$(Get-PgCtl)`" start -D `"$PgData`" -l `"$PgLog`" -o `"-p $Port`" -w > nul 2>&1"
        if ($LASTEXITCODE -ne 0) { throw "PostgreSQL failed to start; see $PgLog" }
        Write-Host "PostgreSQL started on port $Port"
    }
    'stop' {
        if (-not (Test-PgRunning)) { Write-Host 'PostgreSQL is not running'; break }
        cmd /c "`"$(Get-PgCtl)`" stop -D `"$PgData`" -m fast -w > nul 2>&1"
        Write-Host 'PostgreSQL stopped'
    }
    'status' {
        if (Test-PgRunning) { Write-Host "PostgreSQL: running on port $Port ($PgData)" } else { Write-Host 'PostgreSQL: stopped' }
    }
    'run' {
        if (-not (Test-PgRunning)) { throw 'Start PostgreSQL first: .\scripts\dev.ps1 start' }
        Push-Location $Backend
        try {
            $env:MAVEN_OPTS = '-Xmx512m -Xms64m'
            mvn -B spring-boot:run "-Dspring-boot.run.jvmArguments=-Xmx512m -XX:+UseSerialGC"
        } finally { Pop-Location }
    }
    'test' {
        Push-Location $Backend
        try {
            $env:MAVEN_OPTS = '-Xmx512m -Xms64m'
            mvn -B test
        } finally { Pop-Location }
    }
}
