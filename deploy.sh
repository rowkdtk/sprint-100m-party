#!/usr/bin/env bash
# deploy.sh — 수정한 내용을 GitHub(main)에 올리고 실제 사이트(gh-pages)까지 한 번에 반영
# 사용법:  ./deploy.sh "커밋 메시지"
#   (메시지를 안 쓰면 날짜/시간으로 자동 커밋)
# 안티그래비티에서 수정한 뒤 이 파일만 실행하면 됩니다. (macOS/리눅스 기준)
set -e

BRANCH="$(git rev-parse --abbrev-ref HEAD)"
MSG="${1:-update $(date '+%Y-%m-%d %H:%M')}"

git add -A

if git diff --cached --quiet; then
  echo "변경된 파일이 없어요. (이미 저장된 상태)"
else
  git commit -m "$MSG"
fi

echo "→ 1/2  main 브랜치에 올리는 중..."
git push origin "$BRANCH:main"

echo "→ 2/2  사이트(gh-pages)에 반영하는 중..."
git push origin "$BRANCH:gh-pages"

echo "✅ 완료! 1~2분 뒤 https://rowkdtk.github.io/sprint-100m-party/ 에 반영돼요."
