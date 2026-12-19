#!/bin/zsh
/usr/bin/curl --silent --fail --max-time 4 --noproxy '*' -H 'X-Folio: local' -H 'Content-Type: application/json' --data '{}' 'http://127.0.0.1:18764/api/stop' >/dev/null && echo '已停止投资助手和相关通知。' || echo '未找到正在运行的投资助手。'
