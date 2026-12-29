#!/bin/bash
# Starts a real X server or Wayland desktop without a screen, and types there: sudo tests/linux.sh x11|wayland
# Needs /dev/uinput, xserver-xorg-core, -video-dummy, -input-libinput, openbox, xclip, sway, seatd, wl-clipboard, libgtk-3-dev, at-spi2-core
cd "$(dirname "$0")/.."; T=$(mktemp -d); export XDG_RUNTIME_DIR=$T; chmod 700 "$T"; modprobe uinput
if [ "$1" = x11 ]; then
  cat > "$T/x.conf" <<X
Section "Device"
  Identifier "d"
  Driver "dummy"
  VideoRam 64000
EndSection
Section "Monitor"
  Identifier "m"
  HorizSync 5-1000
  VertRefresh 5-200
  Modeline "1280x800" 83.5 1280 1352 1480 1680 800 803 809 831
EndSection
Section "Screen"
  Identifier "s"
  Device "d"
  Monitor "m"
  DefaultDepth 24
  SubSection "Display"
    Depth 24
    Modes "1280x800"
    Virtual 1280 800
  EndSubSection
EndSection
X
  Xorg :9 -config "$T/x.conf" -logfile "$T/x.log" -novtswitch -sharevts -nolisten tcp vt7 >/dev/null 2>&1 & X=$!; sleep 3
  export DISPLAY=:9 XDG_SESSION_TYPE=x11; unset WAYLAND_DISPLAY
  dbus-run-session -- bash -c "openbox & sleep 1; ${2:-node tests/keys.mjs}"; R=$?
  [ $R = 0 ] || grep -iE "keyboard|EE" "$T/x.log" | tail -30
  kill $X
else # sway refuses to run as root, so the person who called sudo runs it, with seatd to hand out the devices
  printf 'output HEADLESS-1 resolution 1280x800\nseat * hide_cursor 0\ndefault_border none\nfor_window [app_id=".*hrome.*"] fullscreen enable, focus\n' > "$T/sway"
  U=${SUDO_USER:?start it with sudo}; chown -R "$U" "$T" bin; usermod -aG input,video "$U"; chmod 666 /dev/uinput
  SEATD_VTBOUND=0 seatd -u "$U" >"$T/seatd.log" 2>&1 & S=$!; sleep 1
  sudo -u "$U" env "PATH=$PATH" "HOME=$T" "XDG_CONFIG_HOME=$T" "XDG_CACHE_HOME=$T" "XDG_RUNTIME_DIR=$T" "SHOW=$SHOW" XDG_SESSION_TYPE=wayland WLR_BACKENDS=headless,libinput WLR_LIBINPUT_NO_DEVICES=1 WLR_RENDERER=pixman LIBSEAT_BACKEND=seatd \
    dbus-run-session -- bash -c "sway --unsupported-gpu -c '$T/sway' >'$T/sway.log' 2>&1 & P=\$!; sleep 3; export WAYLAND_DISPLAY=\$(basename \$(ls -d '$T'/wayland-? | head -1)); ${2:-node tests/keys.mjs}; R=\$?; [ \$R = 0 ] || tail -40 '$T/sway.log' '$T/seatd.log'; kill \$P; exit \$R"; R=$?
  kill $S
fi
exit $R
