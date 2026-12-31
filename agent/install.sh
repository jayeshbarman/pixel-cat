#!/bin/sh
# Installs the Pixel Cat agent (the cat's thinking part) as a systemd user
# service with D-Bus activation: it runs in the background from login and is
# started on demand if it isn't running. Safe to run again after updates.
# Undo with agent/uninstall.sh.
set -eu

HERE=$(cd "$(dirname "$0")" && pwd)
NAME=io.github.jayesh.PixelCatAgent
UNIT=pixel-cat-agent.service
UNIT_DIR="${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user"
DBUS_DIR="${XDG_DATA_HOME:-$HOME/.local/share}/dbus-1/services"

NODE=$(command -v node || true)
if [ -z "$NODE" ] || ! "$NODE" -e 'process.exit(+process.versions.node.split(".")[0] >= 20 ? 0 : 1)'; then
  echo "Node.js 20 or newer is needed (https://nodejs.org)." >&2
  exit 1
fi
if ! command -v gjs >/dev/null; then
  echo "Note: gjs was not found, so the keyring can't be used. Put" >&2
  echo "ANTHROPIC_API_KEY=... in ~/.config/pixel-cat/agent.env instead." >&2
fi

echo "Installing the agent's packages (including Claude Code's engine, ~280 MB)..."
(cd "$HERE" && npm ci --no-audit --no-fund --loglevel=error)

mkdir -p "$UNIT_DIR" "$DBUS_DIR"
cat > "$UNIT_DIR/$UNIT" <<EOF
[Unit]
Description=Pixel Cat agent (the cat's thinking part)
Documentation=file://$HERE/../README.md

[Service]
Type=dbus
BusName=$NAME
ExecStart="$NODE" "$HERE/main.js"
EnvironmentFile=-%h/.config/pixel-cat/agent.env
Restart=on-failure
RestartSec=5
NoNewPrivileges=yes

[Install]
WantedBy=default.target
EOF

cat > "$DBUS_DIR/$NAME.service" <<EOF
[D-BUS Service]
Name=$NAME
Exec="$NODE" "$HERE/main.js"
SystemdService=$UNIT
EOF

systemctl --user daemon-reload
gdbus call --session --dest org.freedesktop.DBus --object-path /org/freedesktop/DBus \
  --method org.freedesktop.DBus.ReloadConfig >/dev/null 2>&1 || true
systemctl --user enable "$UNIT" >/dev/null 2>&1
systemctl --user restart "$UNIT"

echo "The agent is running: systemctl --user status pixel-cat-agent"
echo "Next, choose what it thinks with:"
echo "  cd \"$HERE\" && npm run brain"
