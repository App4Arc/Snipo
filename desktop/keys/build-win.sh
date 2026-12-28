#!/bin/bash
# The Windows helper, from Linux or Mac (needs mingw-w64)
set -e
cd "$(dirname "$0")"; mkdir -p ../bin
x86_64-w64-mingw32-gcc -std=gnu11 -O2 -Wall -Wextra -D_WIN32_WINNT=0x0A00 -DWINVER=0x0A00 -static -s -mconsole -o ../bin/snipo-keys.exe engine.c match.c win.c -lole32 -loleaut32 -loleacc -luuid -lpthread -Wl,--allow-multiple-definition
