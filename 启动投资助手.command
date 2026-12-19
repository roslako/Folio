#!/bin/zsh
cd -P -- "${0:A:h}" || exit 1
export PATH="/Library/Frameworks/Python.framework/Versions/3.11/bin:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin"
exec python3 -B personal.py
