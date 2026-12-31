#!/bin/sh
# The MoMo-only text filter, on sample messages
set -eu; cd "$(dirname "$0")/.."; mkdir -p build/t; javac -encoding UTF-8 -d build/t android/java/com/adwenworks/sikawatch/MomoFilter.java tests/FilterTest.java; java -cp build/t com.adwenworks.sikawatch.FilterTest
