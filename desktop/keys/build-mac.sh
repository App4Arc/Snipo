#!/bin/bash
# The Mac helper; needs only Apple's Command Line Tools
set -e
cd "$(dirname "$0")"; mkdir -p ../bin
clang -std=gnu11 -fobjc-arc -O2 -DPROBE -Wall -Wextra -mmacosx-version-min=13.0 -arch arm64 -o ../bin/snipo-keys engine.c match.c mac.m -framework AppKit -framework ApplicationServices -framework Carbon
