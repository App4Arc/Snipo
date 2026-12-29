#!/bin/bash
# Linux: the installed app starts, its helper gets the keyboard, a stranger can't use that helper, and all of it stops
r=0; ok() { if eval "$2"; then echo "ok   $1"; else echo "FAIL $1"; r=1; fi; }
snipo --ozone-platform=x11 >/tmp/snipo.log 2>&1 & sleep 9
ok 'the app runs' 'pgrep -f /opt/Snipo/snipo >/dev/null'
ok 'the keyboard helper runs' 'pgrep -f resources/snipo-keys >/dev/null'
ok 'it has its own keyboard' 'grep -q "Phys=snipo" /proc/bus/input/devices'
ok 'the second helper runs' 'pgrep -f resources/snipo-look >/dev/null'
ok 'starts with the computer' 'grep -q "Exec=.*snipo" ~/.config/autostart/snipo.desktop'
/opt/Snipo/resources/snipo-keys </dev/null >/dev/null 2>&1; ok 'nobody else may use the helper' "[ $? = 2 ]"
pkill -o -f /opt/Snipo/snipo; sleep 3
ok 'the helper stops with the app' '! pgrep -f resources/snipo-keys >/dev/null'
[ $r = 0 ] || tail -20 /tmp/snipo.log; exit $r
