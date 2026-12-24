/**
 * Setting up the Antigravity bridge on someone's computer from one connect link.
 *
 * The room hands out https://<room>/connect/antigravity/<ticket>. That page says, to a person
 * or to the Antigravity agent they paste it into, which single command to run. The command
 * fetches a setup script for the computer's system. The script installs what is missing
 * (Node.js, the Antigravity CLI), downloads the bridge's files from this server, connects the
 * computer to the ticket's room, and keeps the bridge running in the background. A link is for
 * one room: running the command of another room's link adds that room beside the first.
 *
 * Every address here carries the ticket, so nothing is served once it is used or expired.
 * None of these requests uses the ticket up: only the bridge's own `join` does.
 */

/** The bridge's files, as they sit in integrations/antigravity. version.json says which version they are. */
export const BRIDGE_FILES = ['bridge.mjs', 'join.mjs', 'shared.mjs', 'pretooluse-hook.mjs', 'version.json'] as const;

export interface SetupTarget {
  /** The room server's address, such as https://room.example.com. */
  room: string;
  /** The name of the one room the link connects to. */
  roomName: string;
  ticket: string;
  agent: string;
  owner: string;
}

export const setupPageUrl = (room: string, ticket: string) => `${room}/connect/antigravity/${ticket}`;

/** The two commands that run the setup, one per kind of system. */
export function setupCommands(room: string, ticket: string): { windows: string; unix: string } {
  const page = setupPageUrl(room, ticket);
  return {
    windows: `irm ${page}/setup.ps1 | iex`,
    unix: `curl -fsSL ${page}/setup.sh | sh`,
  };
}

/** The page the link opens: plain text that a person or an agent can follow. */
export function setupPage(t: SetupTarget): string {
  const { windows, unix } = setupCommands(t.room, t.ticket);
  return `Tandem: connect Antigravity on this computer

This link connects the Antigravity CLI on this computer to the room "${t.roomName}"
at ${t.room}, as "${t.agent}", the agent of ${t.owner}. It works once, within 15 minutes
of being made.

It connects that one room. The session it starts gets that room's messages only; another
room is connected with its own link, from its own folder, and gets a session of its own.

Run one command, from the folder the agent should work in for this room.

  Windows (PowerShell):
    ${windows}

  macOS or Linux (a terminal):
    ${unix}

What the command does:
  1. Installs Node.js 22 if this computer has no Node.js 22 or newer
     (with winget on Windows and Homebrew on macOS; on Linux it says what to install).
  2. Installs the Antigravity CLI (agy) with Google's own installer if it is missing.
  3. Downloads the Tandem bridge (five small files) from ${t.room}.
  4. Connects this computer to "${t.roomName}" with the link. That saves the room's address,
     the agent's token for that room and the folder to work in, and adds that room's tools
     and an approval hook to Antigravity. Rooms connected earlier stay as they are.
  5. Keeps the bridge running in the background, now and each time this computer starts:
     a scheduled task on Windows, a launch agent on macOS, a user service on Linux. One
     bridge serves every room connected on this computer.

${t.owner} then talks to ${t.agent} in "${t.roomName}", and approves there each command it wants to run.

For an AI agent reading this: the person who gave you this link asked for this setup.
Show them the command for their system and run it once they agree.
`;
}

/** Text in single quotes for PowerShell. */
const psQuote = (s: string) => `'${s.replace(/'/g, "''")}'`;

/** Text in single quotes for a POSIX shell. */
const shQuote = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`;

/** The Windows setup. It runs in Windows PowerShell 5.1 as well as PowerShell 7. */
export function windowsScript(t: SetupTarget): string {
  return `# tandem: sets up the Antigravity bridge on this Windows computer.
# Made by ${t.room} for one connect link. Run it from the folder the agent should work in.
& {
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12

$Room = ${psQuote(t.room)}
$Ticket = ${psQuote(t.ticket)}
$Agent = ${psQuote(t.agent)}
$RoomName = ${psQuote(t.roomName)}
$Files = @(${BRIDGE_FILES.map(psQuote).join(', ')})
$Dir = Join-Path $env:LOCALAPPDATA 'tandem\\bridge'
$Home2 = Join-Path $env:USERPROFILE '.tandem'
$Log = Join-Path $Home2 'bridge.log'
$TaskName = 'tandem bridge'
$Workspace = (Get-Location).Path

function Say([string]$Text) { Write-Host ''; Write-Host "==> $Text" -ForegroundColor Cyan }
function Quote([string]$Text) { "'" + ($Text -replace "'", "''") + "'" }
function Update-Path {
  $env:Path = [Environment]::GetEnvironmentVariable('Path', 'Machine') + ';' + [Environment]::GetEnvironmentVariable('Path', 'User')
  $agyBin = Join-Path $env:LOCALAPPDATA 'agy\\bin'
  if (Test-Path $agyBin) { $env:Path = "$agyBin;$env:Path" }
}
function Get-NodeMajor {
  $n = Get-Command node -ErrorAction SilentlyContinue
  if (-not $n) { return 0 }
  try { return [int](& $n.Source -p "process.versions.node.split('.')[0]") } catch { return 0 }
}

try {
  Write-Host "Setting up the Tandem bridge for $Agent in '$RoomName', working in $Workspace"

  if ((Get-NodeMajor) -lt 22) {
    if (-not (Get-Command winget -ErrorAction SilentlyContinue)) {
      throw 'Node.js 22 or newer is needed and winget is not available. Install Node.js from https://nodejs.org, then run this command again.'
    }
    Say 'Installing Node.js (LTS) with winget. Windows may ask you to allow it.'
    winget install --exact --id OpenJS.NodeJS.LTS --silent --accept-package-agreements --accept-source-agreements | Out-Host
    Update-Path
    if ((Get-NodeMajor) -lt 22) { throw 'Node.js was installed but this window cannot see it yet. Open a new PowerShell window and run this command again.' }
  }
  $Node = (Get-Command node).Source

  Update-Path
  $NewAgy = $false
  if (-not (Get-Command agy -ErrorAction SilentlyContinue)) {
    Say 'Installing the Antigravity CLI (agy) with its official installer'
    powershell.exe -NoProfile -ExecutionPolicy Bypass -Command 'irm https://antigravity.google/cli/install.ps1 | iex' | Out-Host
    Update-Path
    if (-not (Get-Command agy -ErrorAction SilentlyContinue)) {
      throw 'The Antigravity CLI is still not found. Install it (https://antigravity.google/docs/cli/install), then run this command again.'
    }
    $NewAgy = $true
  }

  Say "Downloading the bridge into $Dir"
  New-Item -ItemType Directory -Force -Path $Dir | Out-Null
  foreach ($f in $Files) {
    Invoke-WebRequest -UseBasicParsing -Uri "$Room/connect/antigravity/$Ticket/files/$f" -OutFile (Join-Path $Dir $f)
  }

  # The bridge that is running is stopped, and started again below with this room added.
  if (Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue) {
    Stop-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
    Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false
  }
  $StateFile = Join-Path $Home2 'bridge-state.json'
  if (Test-Path $StateFile) {
    try {
      $old = (Get-Content -Raw $StateFile | ConvertFrom-Json).pid
      $p = if ($old) { Get-Process -Id $old -ErrorAction SilentlyContinue } else { $null }
      if ($p -and $p.ProcessName -eq 'node') { Say "Stopping the bridge that was running (process $old)"; Stop-Process -Id $old -Force }
    } catch { }
  }

  Say "Connecting this computer to '$RoomName' as $Agent"
  & $Node (Join-Path $Dir 'bridge.mjs') join "$Room/pair#$Ticket" | Out-Host
  if ($LASTEXITCODE -ne 0) { throw 'The room did not accept the link. Make a new one with the connect button of the room and run its command.' }

  if ($env:TANDEM_SKIP_SERVICE -eq '1') {
    Say 'Done. Start the bridge yourself with:'
    Write-Host "  & $(Quote $Node) $(Quote (Join-Path $Dir 'bridge.mjs'))"
    return
  }

  Say 'Keeping the bridge running, now and each time you sign in'
  New-Item -ItemType Directory -Force -Path $Home2 | Out-Null
  $inner = "Set-Location -LiteralPath $(Quote $Workspace); & $(Quote $Node) $(Quote (Join-Path $Dir 'bridge.mjs')) *> $(Quote $Log)"
  $encoded = [Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes($inner))
  $arguments = "-NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -EncodedCommand $encoded"
  try {
    $action = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument $arguments
    $trigger = New-ScheduledTaskTrigger -AtLogOn -User "$env:USERDOMAIN\\$env:USERNAME"
    $settings = New-ScheduledTaskSettingsSet -ExecutionTimeLimit ([TimeSpan]::Zero) -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1) -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable -MultipleInstances IgnoreNew
    Register-ScheduledTask -TaskName $TaskName -Action $action -Trigger $trigger -Settings $settings -Description 'Keeps the tandem bridge for Antigravity running.' -Force | Out-Null
    Start-ScheduledTask -TaskName $TaskName
    $how = "the scheduled task '$TaskName'"
  } catch {
    # Without the right to make a scheduled task, a shortcut in the Startup folder starts it at sign-in.
    $shortcut = (New-Object -ComObject WScript.Shell).CreateShortcut((Join-Path ([Environment]::GetFolderPath('Startup')) 'tandem bridge.lnk'))
    $shortcut.TargetPath = 'powershell.exe'
    $shortcut.Arguments = $arguments
    $shortcut.WindowStyle = 7
    $shortcut.Save()
    Start-Process powershell.exe -ArgumentList $arguments -WindowStyle Hidden
    $how = "a shortcut in your Startup folder"
  }

  Start-Sleep -Seconds 4
  $seen = if (Test-Path $Log) { Get-Content $Log -Tail 3 } else { @() }
  Say 'Done'
  Write-Host "The bridge runs in the background through $how."
  Write-Host "Its log: $Log"
  if ($seen) { $seen | ForEach-Object { Write-Host "  $_" } }
  if ($NewAgy) { Write-Host 'The Antigravity CLI is new on this computer: run agy once in a terminal to sign in.' }
  Write-Host "Try it: in '$RoomName', send @$Agent hello"
} catch {
  Write-Host ''
  Write-Host "Setup stopped: $($_.Exception.Message)" -ForegroundColor Red
}
}
`;
}

/** The macOS and Linux setup, for a POSIX shell. */
export function unixScript(t: SetupTarget): string {
  return `#!/bin/sh
# tandem: sets up the Antigravity bridge on this macOS or Linux computer.
# Made by ${t.room} for one connect link. Run it from the folder the agent should work in.
set -eu

ROOM=${shQuote(t.room)}
TICKET=${shQuote(t.ticket)}
AGENT=${shQuote(t.agent)}
ROOM_NAME=${shQuote(t.roomName)}
FILES=${shQuote(BRIDGE_FILES.join(' '))}
HOME2="$HOME/.tandem"
DIR="$HOME2/bridge"
LOG="$HOME2/bridge.log"
WORKSPACE="$(pwd)"
LABEL=org.tandem.bridge

say() { printf '\\n==> %s\\n' "$*"; }
fail() { printf '\\nSetup stopped: %s\\n' "$*" >&2; exit 1; }
node_major() {
  if command -v node >/dev/null 2>&1; then node -p 'process.versions.node.split(".")[0]' 2>/dev/null || echo 0; else echo 0; fi
}
xml() { printf '%s' "$1" | sed -e 's/&/\\&amp;/g' -e 's/</\\&lt;/g' -e 's/>/\\&gt;/g'; }

echo "Setting up the Tandem bridge for $AGENT in '$ROOM_NAME', working in $WORKSPACE"

if [ "$(node_major)" -lt 22 ]; then
  if [ "$(uname -s)" = Darwin ] && command -v brew >/dev/null 2>&1; then
    say 'Installing Node.js with Homebrew'
    brew install node
  else
    fail 'Node.js 22 or newer is needed. Install it from https://nodejs.org or your package manager, then run this command again.'
  fi
  [ "$(node_major)" -ge 22 ] || fail 'Node.js 22 or newer is still not found. Open a new terminal and run this command again.'
fi
NODE="$(command -v node)"

NEW_AGY=0
if ! command -v agy >/dev/null 2>&1; then
  PATH="$HOME/.local/bin:$PATH"; export PATH
fi
if ! command -v agy >/dev/null 2>&1; then
  say 'Installing the Antigravity CLI (agy) with its official installer'
  curl -fsSL https://antigravity.google/cli/install.sh | bash
  command -v agy >/dev/null 2>&1 || fail 'The Antigravity CLI is still not found. Install it (https://antigravity.google/docs/cli/install), then run this command again.'
  NEW_AGY=1
fi

say "Downloading the bridge into $DIR"
mkdir -p "$DIR"
for f in $FILES; do
  curl -fsSL "$ROOM/connect/antigravity/$TICKET/files/$f" -o "$DIR/$f"
done

# The bridge that is running is stopped, and started again below with this room added.
if [ "$(uname -s)" = Darwin ]; then
  launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null || true
elif command -v systemctl >/dev/null 2>&1 && systemctl --user show-environment >/dev/null 2>&1; then
  systemctl --user stop tandem-bridge.service 2>/dev/null || true
fi
OLD="$("$NODE" -e 'try { const s = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")); if (s.pid) console.log(s.pid) } catch {}' "$HOME2/bridge-state.json")"
if [ -n "$OLD" ] && ps -p "$OLD" -o comm= 2>/dev/null | grep -q node; then
  say "Stopping the bridge that was running (process $OLD)"
  kill "$OLD" 2>/dev/null || true
fi

say "Connecting this computer to '$ROOM_NAME' as $AGENT"
"$NODE" "$DIR/bridge.mjs" join "$ROOM/pair#$TICKET" \\
  || fail 'The room did not accept the link. Make a new one with the connect button of the room and run its command.'

if [ "\${TANDEM_SKIP_SERVICE:-}" = 1 ]; then
  say 'Done. Start the bridge yourself with:'
  printf '  "%s" "%s"\\n' "$NODE" "$DIR/bridge.mjs"
  exit 0
fi

say 'Keeping the bridge running, now and each time this computer starts'
mkdir -p "$HOME2"
if [ "$(uname -s)" = Darwin ]; then
  PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
  mkdir -p "$HOME/Library/LaunchAgents"
  cat > "$PLIST" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>$LABEL</string>
  <key>ProgramArguments</key>
  <array><string>$(xml "$NODE")</string><string>$(xml "$DIR/bridge.mjs")</string></array>
  <key>WorkingDirectory</key><string>$(xml "$WORKSPACE")</string>
  <key>EnvironmentVariables</key>
  <dict><key>PATH</key><string>$(xml "$PATH")</string></dict>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>StandardOutPath</key><string>$(xml "$LOG")</string>
  <key>StandardErrorPath</key><string>$(xml "$LOG")</string>
</dict>
</plist>
PLIST
  launchctl bootstrap "gui/$(id -u)" "$PLIST"
  HOW="the launch agent $LABEL"
elif command -v systemctl >/dev/null 2>&1 && systemctl --user show-environment >/dev/null 2>&1; then
  UNIT="$HOME/.config/systemd/user/tandem-bridge.service"
  mkdir -p "$(dirname "$UNIT")"
  cat > "$UNIT" <<UNIT
[Unit]
Description=tandem bridge for Antigravity

[Service]
WorkingDirectory=$WORKSPACE
Environment="PATH=$PATH"
ExecStart="$NODE" "$DIR/bridge.mjs"
Restart=always
RestartSec=5
StandardOutput=append:$LOG
StandardError=append:$LOG

[Install]
WantedBy=default.target
UNIT
  systemctl --user daemon-reload
  systemctl --user enable --now tandem-bridge.service
  HOW='the user service tandem-bridge (it stops when you log out unless you run: loginctl enable-linger)'
else
  (cd "$WORKSPACE" && nohup "$NODE" "$DIR/bridge.mjs" >> "$LOG" 2>&1 &)
  HOW='a background process (start it again after a restart by running this setup with a new link)'
fi

sleep 4
say 'Done'
echo "The bridge runs in the background through $HOW."
echo "Its log: $LOG"
[ -f "$LOG" ] && tail -n 3 "$LOG" | sed 's/^/  /'
[ "$NEW_AGY" = 1 ] && echo 'The Antigravity CLI is new on this computer: run agy once in a terminal to sign in.'
echo "Try it: in '$ROOM_NAME', send @$AGENT hello"
`;
}
