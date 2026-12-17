param(
    [ValidateSet("host", "pi2", "windows")]
    [string]$Target = "host",
    [switch]$SkipInstall,
    [string]$GoPath,
    [string]$Version
)

$ErrorActionPreference = "Stop"
if ($GoPath) {
    $goCommand = Get-Command $GoPath -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
} else {
    $goCommand = Get-Command go -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
    if (-not $goCommand -and $env:ProgramFiles) {
        $goCommand = Get-Command (Join-Path $env:ProgramFiles "Go\bin\go.exe") -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
    }
}
if (-not $goCommand) {
    throw "Go was not found. Install Go 1.27 or newer from https://go.dev/dl/ and open a new terminal, or pass -GoPath 'C:\path\to\go.exe'. An already-built build\stageglow-pi2.tar.gz can be copied to the Pi without rebuilding."
}
$goExecutable = $goCommand.Source
if (-not (Get-Command npm.cmd -CommandType Application -ErrorAction SilentlyContinue)) {
    throw "npm was not found. Install Node.js 24 or newer and open a new terminal."
}
if ($Target -eq "pi2" -and -not (Get-Command tar.exe -CommandType Application -ErrorAction SilentlyContinue)) {
    throw "tar.exe was not found. Enable the Windows tar tool to create the Pi deployment bundle."
}
$root = Split-Path -Parent $PSScriptRoot
Push-Location $root
try {
    if (-not $Version) {
        $Version = "0.1.0-dev"
        if (Get-Command git -CommandType Application -ErrorAction SilentlyContinue) {
            $revision = & git rev-parse --short=12 HEAD 2>$null
            if ($LASTEXITCODE -eq 0 -and $revision -match '^[0-9a-f]+$') {
                $Version += "+$revision"
                $changes = & git status --porcelain --untracked-files=no 2>$null
                if ($LASTEXITCODE -eq 0 -and $changes) { $Version += ".dirty" }
            }
        }
    }
    if ($Version -notmatch '^[0-9][0-9A-Za-z.+-]*$') { throw "Invalid version: $Version" }
    Write-Host "StageGlow version: $Version"
    Push-Location (Join-Path $root "web")
    try {
        if (-not $SkipInstall) {
            & npm.cmd ci
            if ($LASTEXITCODE -ne 0) { throw "Frontend dependency installation failed." }
        }
        & npm.cmd run build
        if ($LASTEXITCODE -ne 0) { throw "Frontend build failed." }
    } finally {
        Pop-Location
    }

    & $goExecutable test ./...
    if ($LASTEXITCODE -ne 0) { throw "Backend tests failed." }

    $previousOS = $env:GOOS
    $previousArch = $env:GOARCH
    $previousArm = $env:GOARM
    $previousCGO = $env:CGO_ENABLED
    try {
        $env:CGO_ENABLED = "0"
        $binary = "stageglow"
        if ($Target -eq "pi2") {
            $env:GOOS = "linux"
            $env:GOARCH = "arm"
            $env:GOARM = "7"
            $binary = "stageglow-linux-armv7"
        } elseif ($Target -eq "windows") {
            $env:GOOS = "windows"
            $env:GOARCH = "amd64"
            $binary = "stageglow.exe"
        } elseif ($env:OS -eq "Windows_NT") {
            $binary = "stageglow.exe"
        }
        New-Item -ItemType Directory -Force -Path (Join-Path $root "build") | Out-Null
        & $goExecutable build -trimpath -ldflags "-X stageglowdmx/internal/version.Version=$Version" -o (Join-Path $root "build\$binary") ./cmd/stageglow
        if ($LASTEXITCODE -ne 0) { throw "Backend build failed." }
        if ($Target -eq "pi2" -or $Target -eq "windows") {
            $licenses = @(
                @{ Module = "github.com/intermernet/gominiaudio"; File = "LICENSE-gominiaudio.txt" },
                @{ Module = "github.com/tphakala/go-audio-capture"; File = "LICENSE-go-audio-capture.txt" },
                @{ Module = "gonum.org/v1/gonum"; File = "LICENSE-gonum.txt" }
            )
            foreach ($license in $licenses) {
                $moduleDir = & $goExecutable list -m -f "{{.Dir}}" $license.Module
                if ($LASTEXITCODE -ne 0 -or -not $moduleDir) { throw "Could not locate license for $($license.Module)." }
                Copy-Item (Join-Path $moduleDir "LICENSE") (Join-Path $root "build\$($license.File)") -Force
            }
        }
        if ($Target -eq "pi2") {
            $package = Join-Path $root "build\stageglow-pi2"
            New-Item -ItemType Directory -Force -Path $package | Out-Null
            Copy-Item (Join-Path $root "build\$binary") $package
            foreach ($file in @("install.sh", "stageglow.service", "README.md")) {
                $text = [IO.File]::ReadAllText((Join-Path $root "deploy\$file")).Replace("`r`n", "`n")
                [IO.File]::WriteAllText((Join-Path $package $file), $text, (New-Object Text.UTF8Encoding($false)))
            }
            foreach ($license in $licenses) {
                Copy-Item (Join-Path $root "build\$($license.File)") $package -Force
            }
            $files = @($binary, "install.sh", "stageglow.service", "README.md") + @($licenses | ForEach-Object { $_.File })
            $checksums = foreach ($file in $files) {
                $hash = (Get-FileHash -Algorithm SHA256 (Join-Path $package $file)).Hash.ToLowerInvariant()
                "$hash  $file"
            }
            # Linux sha256sum expects LF, even when building on Windows.
            [IO.File]::WriteAllText((Join-Path $package "SHA256SUMS"), ($checksums -join "`n") + "`n", [Text.Encoding]::ASCII)
            & tar.exe -czf (Join-Path $root "build\stageglow-pi2.tar.gz") -C $package @files SHA256SUMS
            if ($LASTEXITCODE -ne 0) { throw "Pi deployment packaging failed." }
            Write-Host "Pi bundle: build\stageglow-pi2.tar.gz (binary, installer, service, guide and checksums)"
        } elseif ($Target -eq "windows") {
            $files = @(
                (Join-Path $root "build\stageglow.exe"),
                (Join-Path $root "deploy\Start-StageGlow.cmd"),
                (Join-Path $root "deploy\Windows-README.txt"),
                (Join-Path $root "build\LICENSE-gominiaudio.txt"),
                (Join-Path $root "build\LICENSE-go-audio-capture.txt"),
                (Join-Path $root "build\LICENSE-gonum.txt")
            )
            Compress-Archive -LiteralPath $files -DestinationPath (Join-Path $root "build\stageglow-windows.zip") -Force
            Write-Host "Windows bundle: build\stageglow-windows.zip (executable, launcher and guide)"
        }
    } finally {
        $env:GOOS = $previousOS
        $env:GOARCH = $previousArch
        $env:GOARM = $previousArm
        $env:CGO_ENABLED = $previousCGO
    }
} finally {
    Pop-Location
}
