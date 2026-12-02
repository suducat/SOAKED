#!/bin/bash
cd "$(dirname "$0")" || exit 1
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
if ! command -v node >/dev/null || ! command -v npm >/dev/null; then
  echo "房主电脑请先安装 Node.js 22.12 或更新的 LTS 版本：https://nodejs.org/"
  read -r -p "按回车关闭窗口 "
  exit 1
fi
if [ ! -f node_modules/miniflare/package.json ]; then
  npm ci || { read -r -p "安装失败，按回车关闭窗口 "; exit 1; }
fi
npm run lan || read -r -p "启动失败，按回车关闭窗口 "
