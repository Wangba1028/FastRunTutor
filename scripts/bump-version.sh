#!/bin/sh
# 每次推上 GitHub 前執行：更新網站版本號（台灣時間），讓手機知道有沒有拿到最新版
set -e
cd "$(dirname "$0")/.."
V=$(TZ=Asia/Taipei date '+%Y-%m-%d %H:%M')
printf '{"version":"%s"}\n' "$V" > version.json
sed -i "s/^const APP_VERSION='[^']*';/const APP_VERSION='$V';/" js/app.js
Q=$(echo "$V" | tr -d ' :-')
sed -i -E "s#(css/style\.css|js/app\.js)(\?v=[0-9]+)?\"#\1?v=$Q\"#g" index.html
echo "版本：$V"
# 確認三個地方的版本一致，不一致就停下來（避免「網站已更新」一直跳）
grep -q "^const APP_VERSION='$V';" js/app.js || { echo "錯誤：js/app.js 版本沒更新"; exit 1; }
grep -q "js/app.js?v=$Q\"" index.html || { echo "錯誤：index.html 版本沒更新"; exit 1; }
