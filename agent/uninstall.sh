#!/bin/sh
# Stops and removes the Pixel Cat agent service. The cat itself keeps
# working; it just can't talk. Your API key stays in the keyring — remove it
# with: cd agent && npm run set-key -- --clear
set -u

NAME=io.github.jayesh.PixelCatAgent
UNIT=pixel-cat-agent.service
UNIT_DIR="${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user"
DBUS_DIR="${XDG_DATA_HOME:-$HOME/.local/share}/dbus-1/services"

systemctl --user disable --now "$UNIT" 2>/dev/null || true
rm -f "$UNIT_DIR/$UNIT" "$DBUS_DIR/$NAME.service"
systemctl --user daemon-reload
gdbus call --session --dest org.freedesktop.DBus --object-path /org/freedesktop/DBus \
  --method org.freedesktop.DBus.ReloadConfig >/dev/null 2>&1 || true
echo "The agent is uninstalled."
