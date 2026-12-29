#!/bin/bash
# The Linux helpers (needs gcc, libxkbcommon-dev, libatspi2.0-dev, libx11-dev)
set -e
cd "$(dirname "$0")"; mkdir -p ../bin
W="-std=gnu11 -O2 -Wall -Wextra -D_FORTIFY_SOURCE=2 -fstack-protector-strong -fPIE -pie -Wl,-z,relro,-z,now"
gcc $W -o ../bin/snipo-keys engine.c match.c linux.c $(pkg-config --cflags --libs xkbcommon) -lpthread
gcc $W -o ../bin/snipo-look look.c $(pkg-config --cflags --libs atspi-2 gio-2.0 x11)
