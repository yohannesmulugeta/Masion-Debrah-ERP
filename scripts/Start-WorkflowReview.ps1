# Starts only the disposable Maison workflow review project on this computer.
# Requires Docker Desktop, the Supabase CLI and the repository's npm dependencies.
param([switch]$BackendOnly)
$ErrorActionPreference = 'Stop'
$repo = Split-Path $PSScriptRoot -Parent
$reviewRoot = Join-Path ([IO.Path]::GetTempPath()) 'maison-workflow-qa/review'
$localProject = Join-Path $reviewRoot 'supabase'
$projectId = 'maison_workflow_review_1911'
$network = 'maison_isolated_review'
$database = "supabase_db_$projectId"

New-Item -ItemType Directory -Force -Path $localProject | Out-Null
if (Test-Path (Join-Path $localProject '.temp/project-ref')) {
    throw 'The review directory contains a linked project. Use an unlinked review directory.'
}
$config = (Get-Content -Raw -LiteralPath (Join-Path $repo 'supabase/config.toml')).Replace(
    'project_id = "Masion_Debrah"', "project_id = `"$projectId`"").Replace('5432', '5642')
if (-not $config.Contains("project_id = `"$projectId`"") -or -not $config.Contains('port = 56422')) {
    throw 'Check the local review project ID and database port in the copied configuration.'
}
Set-Content -Encoding utf8 -LiteralPath (Join-Path $localProject 'config.toml') -Value $config
$reviewMigrations = Join-Path $localProject 'migrations'
New-Item -ItemType Directory -Force -Path $reviewMigrations | Out-Null
Get-ChildItem -LiteralPath (Join-Path $repo 'supabase/migrations') -Filter '*.sql' |
    Copy-Item -Destination $reviewMigrations

$networks = docker network ls --format '{{.Name}}'
if ($LASTEXITCODE -ne 0) { throw 'Start Docker Desktop, then rerun this script.' }
if ($network -notin $networks) {
    docker network create -o 'com.docker.network.bridge.host_binding_ipv4=127.0.0.1' $network | Out-Null
    if ($LASTEXITCODE -ne 0) { throw 'Could not create the review network.' }
}
supabase start --workdir $reviewRoot --network-id $network --exclude logflare --exclude edge-runtime --exclude imgproxy --exclude mailpit --exclude postgres-meta --exclude realtime --exclude studio --exclude vector | Out-Null
if ($LASTEXITCODE -ne 0) { throw 'Local Supabase startup failed.' }

supabase migration up --local --workdir $reviewRoot | Out-Null
if ($LASTEXITCODE -ne 0) { throw 'Could not apply the pending disposable review migrations.' }

$fixture = Get-Content -Raw -LiteralPath (Join-Path $repo 'tests/sql/isolated_review_access.sql')
("SET maison.disposable_review='yes';" + $fixture) | docker exec -i $database psql -q -v ON_ERROR_STOP=1 -U postgres -d postgres
if ($LASTEXITCODE -ne 0) { throw 'Could not enable the disposable review fixture.' }
if ($BackendOnly) { return }

# These values belong only to the Vite child process and this script invocation.
$reviewSettings = @{
    VITE_ERP_MODE = 'live'
    VITE_WORKFLOW_REVIEW = 'isolated'
    VITE_SUPABASE_URL = 'http://127.0.0.1:56421'
    VITE_SUPABASE_ANON_KEY = (supabase status --workdir $reviewRoot --output json 2>$null | ConvertFrom-Json).PUBLISHABLE_KEY
}
if (-not $reviewSettings.VITE_SUPABASE_ANON_KEY) { throw 'Local publishable browser key is unavailable.' }
$previousSettings = @{}
Push-Location $repo
try {
    foreach ($entry in $reviewSettings.GetEnumerator()) {
        $previousSettings[$entry.Key] = [Environment]::GetEnvironmentVariable($entry.Key)
        [Environment]::SetEnvironmentVariable($entry.Key, $entry.Value)
    }
    npm run dev -- --mode workflow-review --host 127.0.0.1 --port 56430 --strictPort
} finally {
    foreach ($entry in $previousSettings.GetEnumerator()) {
        [Environment]::SetEnvironmentVariable($entry.Key, $entry.Value)
    }
    Pop-Location
}
