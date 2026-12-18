<#
.SYNOPSIS
    GameSlate's setup on a Windows laptop: two firewall steps, RetroArch's network commands and
    the disc. It asks before each change and changes nothing you say no to.

.DESCRIPTION
    docs/specs/windows.md, WINDOWS-14..19. In order:
      1. Firewall: block RetroArch's command port (UDP 55355) from the network.
      2. RetroArch: turn on its network commands in retroarch.cfg (backed up first), only once
         step 1 is in place.
      3. Firewall: let your phone reach GameSlate (TCP 4310) on private networks only.
      4. The disc: which Castlevania: Symphony of the Night disc GameSlate reads.
    -Undo reverses each, with a yes for each. -WhatIf says what it would do and changes nothing.
    Only the firewall commands run as administrator: Windows asks for each.

.EXAMPLE
    Setup-GameSlate.cmd
    Setup-GameSlate.cmd -Undo
    (the .cmd runs this script with -ExecutionPolicy Bypass: it isn't signed, WINDOWS-21)
#>
[CmdletBinding(SupportsShouldProcess = $true)]
param(
    [switch]$Undo,
    # the retroarch.cfg to change, instead of choosing one of those found
    [string]$RetroArchCfg,
    # the disc, instead of choosing it in a window
    [string]$Disc,
    # internal: the one firewall step this run makes, as administrator
    [ValidateSet('', 'AddBlock', 'RemoveBlock', 'AddPhone', 'RemovePhone')]
    [string]$Elevated = '',
    # internal: the RetroArch program the block rules name
    [string]$RetroArchExe = '',
    # for tests: define the functions and stop
    [switch]$FunctionsOnly
)

$ErrorActionPreference = 'Stop'

$CommandPort = 55355
$GameSlatePort = 4310
$Group = 'GameSlate'
$BlockPortRule = 'GameSlate-RetroArch-Port-Block'
$BlockProgramRule = 'GameSlate-RetroArch-Program-Block'
$PhoneAllowRule = 'GameSlate-Phone-Allow'
$PhoneBlockRule = 'GameSlate-Phone-Block-Public'
$CfgKeys = [ordered]@{
    network_cmd_enable       = 'true'
    network_cmd_port         = "$CommandPort"
    network_cmd_bind_address = '127.0.0.1'
}
$NodeExe = Join-Path $PSScriptRoot 'app\node\node.exe'
$StateFile = Join-Path $env:USERPROFILE '.config\gameslate\windows-setup.json'
$Utf8 = New-Object System.Text.UTF8Encoding $false

# ---- pure parts (tested through powershell.exe: tests/windows-setup.test.ts) ----

# The value a cfg line gives a key, unquoted, or $null when no line does (the last line wins).
function Get-CfgValue([string]$Text, [string]$Key) {
    $value = $null
    $pattern = '^\s*' + [regex]::Escape($Key) + '\s*=\s*"?([^"]*)"?\s*$'
    foreach ($line in ($Text -split "`r?`n")) {
        $m = [regex]::Match($line, $pattern)
        if ($m.Success) { $value = $m.Groups[1].Value }
    }
    return $value
}

# The cfg text with the key set to the value: its first line replaced, later ones removed, or
# one line added at the end; every other line and the line endings kept. A $null value removes
# the key's lines.
function Set-CfgValue([string]$Text, [string]$Key, $Value) {
    $newline = "`n"
    if ($Text.Contains("`r`n")) { $newline = "`r`n" }
    $endsWithNewline = $Text.EndsWith("`n")
    $lines = New-Object System.Collections.Generic.List[string]
    if ($Text.Length -gt 0) {
        $body = $Text
        if ($endsWithNewline) { $body = $Text.Substring(0, $Text.Length - $newline.Length) }
        foreach ($l in ($body -split [regex]::Escape($newline))) { $lines.Add($l) }
    }
    $pattern = '^\s*' + [regex]::Escape($Key) + '\s*='
    $out = New-Object System.Collections.Generic.List[string]
    $done = $false
    foreach ($line in $lines) {
        if ($line -match $pattern) {
            if (-not $done -and $null -ne $Value) { $out.Add("$Key = `"$Value`"") }
            $done = $true
            continue
        }
        $out.Add($line)
    }
    if (-not $done -and $null -ne $Value) { $out.Add("$Key = `"$Value`"") }
    $result = [string]::Join($newline, $out)
    if ($endsWithNewline -or (-not $done -and $null -ne $Value)) { $result += $newline }
    return $result
}

# Whether an inbound rule's filters reach a program (by its path, wildcards allowed) or, when
# $Port is above 0, that UDP port.
function Test-RuleReaches([string]$Protocol, [string]$LocalPort, [string]$Program, [string]$Package, [int]$Port, [string]$ProgramLike) {
    # a Store app's rule (a package, or an owner: Windows' own app rules) lets only that app in
    if ($Package -and $Package -ne 'Any' -and $Package -ne '*') { return $false }
    $named = $Program -and $Program -ne 'Any' -and ($Program -like $ProgramLike)
    # Port 0: rules for this program only
    if ($Port -le 0) { return [bool]$named }
    $anyProgram = -not $Program -or $Program -eq 'Any'
    $udpPort = ($Protocol -eq 'UDP' -or $Protocol -eq 'Any') -and
        ($LocalPort -eq 'Any' -or (($LocalPort -split ',') -contains "$Port"))
    return [bool](($named -or $anyProgram) -and $udpPort)
}

# The folders a RetroArch may run from or be installed in: a running one's, %APPDATA%\RetroArch
# and the usual installs. Each once.
function Get-RetroArchFolders([string[]]$ExeFolders) {
    $places = @()
    $places += $ExeFolders
    $places += (Join-Path $env:APPDATA 'RetroArch')
    $places += 'C:\RetroArch-Win64', 'C:\RetroArch'
    if (${env:ProgramFiles(x86)}) { $places += Join-Path ${env:ProgramFiles(x86)} 'Steam\steamapps\common\RetroArch' }
    $folders = @()
    foreach ($p in $places) { if ($p -and -not ($folders -contains $p)) { $folders += $p } }
    return , $folders
}

# The retroarch.cfg files worth offering, in those folders.
function Find-RetroArchCfgs([string[]]$Folders) {
    $found = @()
    foreach ($p in $Folders) {
        $cfg = Join-Path $p 'retroarch.cfg'
        if (Test-Path -LiteralPath $cfg -PathType Leaf) { $found += $cfg }
    }
    return , $found
}

# The retroarch.exe in those folders with no retroarch.cfg beside it: a RetroArch never started
# yet, which writes its settings there on its first run (measured on 1.22.2, within a second).
function Find-RetroArchesWithoutCfg([string[]]$Folders) {
    $found = @()
    foreach ($p in $Folders) {
        $exe = Join-Path $p 'retroarch.exe'
        if ((Test-Path -LiteralPath $exe -PathType Leaf) -and -not (Test-Path -LiteralPath (Join-Path $p 'retroarch.cfg'))) { $found += $exe }
    }
    return , $found
}

# Starts a RetroArch once so it writes its default retroarch.cfg beside it, then closes that one
# process (by the id it started with), as its own window's close button would; stopped outright
# only if it hasn't closed in $CloseSec. Returns the cfg's path, or $null when none was written
# or it had to be stopped.
function Invoke-RetroArchFirstRun([string]$Exe, [int]$WaitSec = 30, [int]$CloseSec = 10) {
    $cfg = Join-Path (Split-Path -Parent $Exe) 'retroarch.cfg'
    $p = Start-Process -FilePath $Exe -WorkingDirectory (Split-Path -Parent $Exe) -PassThru
    $clock = [Diagnostics.Stopwatch]::StartNew()
    while (-not $p.HasExited -and $clock.Elapsed.TotalSeconds -lt $WaitSec) {
        $p.Refresh()
        if ($p.MainWindowHandle -ne 0 -and (Test-Path -LiteralPath $cfg -PathType Leaf)) { break }
        Start-Sleep -Milliseconds 250
    }
    if (-not $p.HasExited) {
        [void]$p.CloseMainWindow()
        if (-not $p.WaitForExit($CloseSec * 1000)) {
            # stopped mid-save, its file may be cut short: not one to change
            Stop-Process -Id $p.Id -Force
            [void]$p.WaitForExit($CloseSec * 1000)
            return $null
        }
    }
    if (Test-Path -LiteralPath $cfg -PathType Leaf) { return $cfg }
    return $null
}

# What to tell the player about each Public network they're on: their phone can't reach
# GameSlate there (the phone rule is for Private networks), and how to make it Private. Nothing
# here changes it.
function Get-PublicNetworkNotes($Profiles) {
    $notes = @()
    foreach ($n in @($Profiles | Where-Object { "$($_.NetworkCategory)" -eq 'Public' })) {
        $kind = 'Wi-Fi'
        if ("$($n.InterfaceAlias)" -notmatch 'Wi-?Fi|WLAN|Wireless') { $kind = 'Ethernet' }
        $notes += "  Your network '$($n.Name)' is set to Public, so your phone can't reach GameSlate on it."
        $notes += "  If it's your home network, make it Private: Settings > Network & internet > $kind > '$($n.Name)' > Network profile type: Private. This setup doesn't change it for you."
    }
    return , $notes
}

# Whether a program belongs to the player or to the administrators (an installer's), and not to
# another account: anyone may make a folder at C:\, so a retroarch.exe another account left in
# C:\RetroArch is never started.
function Test-OwnedByYouOrAdmins([string]$Path) {
    $owner = (Get-Acl -LiteralPath $Path).GetOwner([Security.Principal.SecurityIdentifier])
    $me = [Security.Principal.WindowsIdentity]::GetCurrent().User
    $trusted = @($me.Value, 'S-1-5-32-544', 'S-1-5-18', 'S-1-5-80-956008885-3418522649-1831038044-1853292631-2271478464')
    return $trusted -contains $owner.Value
}

# A fresh RetroArch has no retroarch.cfg until it first runs: with a yes, start it once to
# write one.
function New-RetroArchCfg([string[]]$Folders) {
    if ((Get-RetroArchProcesses).Count -gt 0) {
        Say '  RetroArch is open: close it, so the setup can look for its settings file, and run this again.'
        return $null
    }
    $exes = @(Find-RetroArchesWithoutCfg $Folders | Where-Object { Test-OwnedByYouOrAdmins $_ })
    if ($exes.Count -eq 0) { return $null }
    $exe = $exes[0]
    Say "  RetroArch is installed at $exe but hasn't been started yet, so it has no settings file (retroarch.cfg) to change."
    if (-not (Approve 'Start RetroArch once, and close it again, so it writes its settings file?' $exe 'start once and close')) { return $null }
    $cfg = Invoke-RetroArchFirstRun $exe
    if (-not $cfg) { Say '  RetroArch wrote no settings file. Start RetroArch yourself once, close it, and run this again.' }
    return $cfg
}

if ($FunctionsOnly) { return }

# ---- the firewall, as administrator ----

function Invoke-ElevatedStep([string]$Step) {
    switch ($Step) {
        'AddBlock' {
            Remove-NetFirewallRule -Name $BlockPortRule, $BlockProgramRule -ErrorAction SilentlyContinue
            New-NetFirewallRule -Name $BlockPortRule -Group $Group -DisplayName 'GameSlate: block RetroArch command port' `
                -Direction Inbound -Protocol UDP -LocalPort $CommandPort -Action Block -Profile Any | Out-Null
            if ($RetroArchExe) {
                New-NetFirewallRule -Name $BlockProgramRule -Group $Group -DisplayName 'GameSlate: block RetroArch from the network (UDP)' `
                    -Direction Inbound -Protocol UDP -Program $RetroArchExe -Action Block -Profile Any | Out-Null
            }
        }
        'RemoveBlock' {
            Remove-NetFirewallRule -Name $BlockPortRule, $BlockProgramRule -ErrorAction SilentlyContinue
        }
        'AddPhone' {
            Remove-NetFirewallRule -Name $PhoneAllowRule, $PhoneBlockRule -ErrorAction SilentlyContinue
            New-NetFirewallRule -Name $PhoneAllowRule -Group $Group -DisplayName 'GameSlate: phone access (private networks)' `
                -Direction Inbound -Protocol TCP -LocalPort $GameSlatePort -Program $NodeExe `
                -RemoteAddress LocalSubnet -Action Allow -Profile Private | Out-Null
            New-NetFirewallRule -Name $PhoneBlockRule -Group $Group -DisplayName 'GameSlate: no access on public networks' `
                -Direction Inbound -Program $NodeExe -Action Block -Profile Public, Domain | Out-Null
        }
        'RemovePhone' {
            Remove-NetFirewallRule -Name $PhoneAllowRule, $PhoneBlockRule -ErrorAction SilentlyContinue
        }
    }
}

if ($Elevated) {
    Invoke-ElevatedStep $Elevated
    return
}

# Runs one firewall step as administrator: Windows asks. Only the step's name and a path go to
# it, each as its own argument.
function Start-Elevated([string]$Step, [string]$Exe = '') {
    $arguments = @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', "`"$PSCommandPath`"", '-Elevated', $Step)
    if ($Exe) { $arguments += @('-RetroArchExe', "`"$Exe`"") }
    $p = Start-Process -FilePath 'powershell.exe' -Verb RunAs -ArgumentList $arguments -Wait -PassThru
    if ($p.ExitCode -ne 0) { throw "The firewall step '$Step' didn't finish (exit $($p.ExitCode))." }
}

# ---- asking ----

# A yes from the player for one change; under -WhatIf, says what would happen and says no.
function Approve([string]$Question, [string]$Target, [string]$Action) {
    if ($WhatIfPreference) {
        [void]$PSCmdlet.ShouldProcess($Target, $Action)
        return $false
    }
    Write-Host ''
    $answer = Read-Host "$Question [y/N]"
    return ($answer -match '^\s*(y|yes)\s*$')
}

function Say([string]$Text) { Write-Host $Text }

function Read-State {
    if (Test-Path -LiteralPath $StateFile) {
        return Get-Content -LiteralPath $StateFile -Raw | ConvertFrom-Json
    }
    return $null
}

function Save-State($State) {
    $dir = Split-Path -Parent $StateFile
    if (-not (Test-Path -LiteralPath $dir)) { New-Item -ItemType Directory -Path $dir | Out-Null }
    [IO.File]::WriteAllText($StateFile, ($State | ConvertTo-Json -Depth 4), $Utf8)
}

function Get-RetroArchProcesses { @(Get-Process -Name retroarch -ErrorAction SilentlyContinue) }

function Test-BlockRuleThere {
    return $null -ne (Get-NetFirewallRule -Name $BlockPortRule -ErrorAction SilentlyContinue)
}

function Test-FirewallOnEverywhere {
    $off = @(Get-NetFirewallProfile | Where-Object { -not $_.Enabled })
    return $off.Count -eq 0
}

# Enabled inbound rules (not GameSlate's) whose filters reach a program or a UDP port (0: none).
function Get-RulesReaching([string]$Action, [string]$ProgramLike, [int]$Port) {
    $rules = @(Get-NetFirewallRule -Direction Inbound -Action $Action -Enabled True -ErrorAction SilentlyContinue |
        Where-Object { $_.Group -ne $Group })
    if ($rules.Count -eq 0) { return , @() }
    $apps = @{}
    foreach ($f in (Get-NetFirewallApplicationFilter -All)) { $apps[$f.InstanceID] = $f }
    # the port filters of the rules whose program could be this one, a rule at a time:
    # Get-NetFirewallPortFilter -All needs an administrator
    $maybe = @($rules | Where-Object {
            $af = $apps[$_.Name]
            $null -ne $af -and (Test-RuleReaches 'Any' 'Any' $af.Program "$($af.Package)$($_.Owner)" $Port $ProgramLike)
        })
    if ($maybe.Count -eq 0) { return , @() }
    $ports = @{}
    foreach ($f in ($maybe | Get-NetFirewallPortFilter)) { $ports[$f.InstanceID] = $f }
    $found = @()
    foreach ($r in $maybe) {
        $pf = $ports[$r.Name]
        $af = $apps[$r.Name]
        if ($null -eq $pf) { continue }
        if (Test-RuleReaches $pf.Protocol "$($pf.LocalPort)" $af.Program "$($af.Package)$($r.Owner)" $Port $ProgramLike) { $found += $r }
    }
    return , $found
}

function Pick-RetroArchCfg {
    if ($RetroArchCfg) { return $RetroArchCfg }
    $exeFolders = @(Get-RetroArchProcesses | ForEach-Object { Split-Path -Parent $_.Path })
    $folders = Get-RetroArchFolders $exeFolders
    $found = Find-RetroArchCfgs $folders
    if ($found.Count -eq 0) {
        $made = New-RetroArchCfg $folders
        if ($made) { $found = @($made) }
    }
    if ($found.Count -eq 0) {
        Say '  No retroarch.cfg was found. Start RetroArch once and close it (it writes the file then), and run this again;'
        Say '  or run this again with -RetroArchCfg <path to retroarch.cfg>.'
        return $null
    }
    for ($i = 0; $i -lt $found.Count; $i++) { Say "  $($i + 1). $($found[$i])" }
    if ($found.Count -eq 1) { return $found[0] }
    $n = Read-Host "Which one does your RetroArch use? (1-$($found.Count))"
    $index = 0
    if ([int]::TryParse($n, [ref]$index) -and $index -ge 1 -and $index -le $found.Count) { return $found[$index - 1] }
    Say 'No file chosen: RetroArch is left as it is.'
    return $null
}

# ---- the steps ----

function Step-BlockRetroArch {
    Say 'Step 1 of 4: block RetroArch''s command port from the network.'
    Say '  RetroArch 1.22 lets any device on your Wi-Fi control it through this port once it is on.'
    $earlier = Get-RulesReaching 'Allow' '*retroarch*' $CommandPort
    foreach ($r in $earlier) { Say "  An earlier rule lets RetroArch in: '$($r.DisplayName)'. The block rule wins over it." }
    $exe = ''
    $running = Get-RetroArchProcesses
    if ($running.Count -gt 0) { $exe = $running[0].Path }
    if (-not (Approve "Add the firewall rules that block RetroArch's command port (UDP $CommandPort) from the network?" 'Windows Firewall' "block inbound UDP $CommandPort")) { return }
    Start-Elevated 'AddBlock' $exe
    Say '  Done: RetroArch''s command port is blocked from the network. GameSlate on this laptop still reaches it.'
}

function Step-RetroArchCfg {
    Say ''
    Say 'Step 2 of 4: turn on RetroArch''s network commands, which GameSlate reads the game through.'
    if (-not $WhatIfPreference) {
        if (-not (Test-BlockRuleThere)) { Say '  Skipped: the block rule from step 1 is not there, so the port stays off.'; return }
        if (-not (Test-FirewallOnEverywhere)) { Say '  Skipped: Windows Firewall is off for a network type, so the block rule would not hold. Turn it on and run this again.'; return }
    }
    $cfg = Pick-RetroArchCfg
    if (-not $cfg) { return }
    if (-not (Approve "Back up $cfg and turn on RetroArch's network commands in it?" $cfg 'set network_cmd_enable, network_cmd_port, network_cmd_bind_address')) { return }
    while ((Get-RetroArchProcesses).Count -gt 0) {
        Read-Host '  RetroArch is open and would write over the change when it closes. Close it, then press Enter' | Out-Null
    }
    $text = [IO.File]::ReadAllText($cfg)
    $state = Read-State
    if ($null -eq $state -or $state.cfg -ne $cfg) {
        $before = @{}
        foreach ($k in $CfgKeys.Keys) { $before[$k] = Get-CfgValue $text $k }
        $state = [pscustomobject]@{ cfg = $cfg; before = $before }
        Save-State $state
    }
    $backup = "$cfg.gameslate-$(Get-Date -Format 'yyyyMMdd-HHmmss').bak"
    Copy-Item -LiteralPath $cfg -Destination $backup
    foreach ($k in $CfgKeys.Keys) { $text = Set-CfgValue $text $k $CfgKeys[$k] }
    if ((Get-RetroArchProcesses).Count -gt 0) { throw 'RetroArch opened again: nothing written. Close it and run this again.' }
    [IO.File]::WriteAllText($cfg, $text, $Utf8)
    Say "  Done. The old file is kept as $backup."
    Say '  (network_cmd_bind_address does nothing on RetroArch 1.22: the firewall rule is what keeps the port to this laptop.)'
}

function Step-Phone {
    Say ''
    Say 'Step 3 of 4: let your phone reach GameSlate on this laptop, on private (home) networks only.'
    foreach ($r in (Get-RulesReaching 'Allow' $NodeExe 0)) { Say "  An earlier rule lets this GameSlate in: '$($r.DisplayName)'." }
    foreach ($r in (Get-RulesReaching 'Block' $NodeExe 0)) { Say "  An earlier rule blocks this GameSlate: '$($r.DisplayName)' (Windows makes one when its own question is answered Cancel). Remove it in 'Windows Defender Firewall with Advanced Security' if your phone can't connect." }
    $profiles = @()
    try { $profiles = @(Get-NetConnectionProfile -ErrorAction Stop) } catch { $profiles = @() }
    if ($profiles.Count -eq 0) {
        Say "  Windows didn't say which network this laptop is on, so the setup can't tell whether it's Public. If your phone can't connect, check Settings > Network & internet > Wi-Fi (or Ethernet) > your network > Network profile type: Private."
    }
    foreach ($line in (Get-PublicNetworkNotes $profiles)) { Say $line }
    if (-not (Approve "Allow devices on your home network to reach GameSlate (TCP $GameSlatePort), and keep public networks out?" 'Windows Firewall' "allow inbound TCP $GameSlatePort for $NodeExe on Private")) { return }
    Start-Elevated 'AddPhone'
    Say '  Done.'
}

function Step-Disc {
    Say ''
    Say 'Step 4 of 4: the Castlevania: Symphony of the Night disc GameSlate reads (your own dump, .cue or .bin).'
    if (-not (Approve 'Choose the disc now?' 'GAMESLATE_NETCMD_DISC' 'set for your account')) { return }
    $path = $Disc
    if (-not $path) {
        Add-Type -AssemblyName System.Windows.Forms
        $dialog = New-Object System.Windows.Forms.OpenFileDialog
        $dialog.Filter = 'Disc image (*.cue;*.bin)|*.cue;*.bin'
        $dialog.Title = 'Your Castlevania: Symphony of the Night disc'
        if ($dialog.ShowDialog() -ne [System.Windows.Forms.DialogResult]::OK) { Say '  No disc chosen.'; return }
        $path = $dialog.FileName
    }
    if (-not (Test-Path -LiteralPath $path -PathType Leaf)) { Say "  There's no file at $path."; return }
    [Environment]::SetEnvironmentVariable('GAMESLATE_NETCMD_DISC', $path, 'User')
    Say '  Done.'
}

# ---- undo ----

function Undo-Cfg {
    $state = Read-State
    if ($null -eq $state) { Say 'RetroArch: this setup never changed a retroarch.cfg.'; return }
    $cfg = $state.cfg
    if (-not (Approve "Put RetroArch's network command settings in $cfg back as they were?" $cfg 'restore the three settings')) { return }
    while ((Get-RetroArchProcesses).Count -gt 0) { Read-Host '  Close RetroArch, then press Enter' | Out-Null }
    $text = [IO.File]::ReadAllText($cfg)
    foreach ($k in $CfgKeys.Keys) { $text = Set-CfgValue $text $k $state.before.$k }
    [IO.File]::WriteAllText($cfg, $text, $Utf8)
    Remove-Item -LiteralPath $StateFile
    Say '  Done.'
}

function Undo-Block {
    if (-not (Test-BlockRuleThere)) { return }
    $state = Read-State
    if ($null -ne $state -and (Get-CfgValue ([IO.File]::ReadAllText($state.cfg)) 'network_cmd_enable') -eq 'true') {
        Say 'Firewall: RetroArch''s command port is still on, so its block rules stay. Undo the RetroArch step first.'
        return
    }
    if (-not (Approve 'Remove the firewall rules that block RetroArch''s command port?' 'Windows Firewall' 'remove GameSlate''s RetroArch rules')) { return }
    Start-Elevated 'RemoveBlock'
    Say '  Done.'
}

function Undo-Phone {
    if ($null -eq (Get-NetFirewallRule -Name $PhoneAllowRule, $PhoneBlockRule -ErrorAction SilentlyContinue)) { return }
    if (-not (Approve 'Remove the firewall rules for your phone''s access to GameSlate?' 'Windows Firewall' 'remove GameSlate''s phone rules')) { return }
    Start-Elevated 'RemovePhone'
    Say '  Done.'
}

function Undo-Disc {
    if ($null -eq [Environment]::GetEnvironmentVariable('GAMESLATE_NETCMD_DISC', 'User')) { return }
    if (-not (Approve 'Forget the disc GameSlate reads?' 'GAMESLATE_NETCMD_DISC' 'clear for your account')) { return }
    [Environment]::SetEnvironmentVariable('GAMESLATE_NETCMD_DISC', $null, 'User')
    Say '  Done.'
}

if ($Undo) {
    Undo-Cfg
    Undo-Block
    Undo-Phone
    Undo-Disc
} else {
    Step-BlockRetroArch
    Step-RetroArchCfg
    Step-Phone
    Step-Disc
    Say ''
    Say 'Setup is over. Start GameSlate with GameSlate.cmd.'
}
# Run from Explorer ("Run with PowerShell"), the window would close before it could be read.
if (-not $WhatIfPreference) { Read-Host 'Press Enter to close' | Out-Null }
