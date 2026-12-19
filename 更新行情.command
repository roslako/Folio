#!/bin/zsh
cd -P -- "${0:A:h}" || exit 1
export PATH="/Library/Frameworks/Python.framework/Versions/3.11/bin:/opt/homebrew/bin:/usr/local/bin:$PATH"
if python3 update_market.py; then
  echo '更新成功。打开的旧标签页请按 Command + R 刷新。'
  /usr/bin/open "$PWD/dist/index.html"
else
  echo '本次未能完成更新。请确认数据日期后再使用。'
  exit 1
fi
