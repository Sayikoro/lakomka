#!/bin/bash
# Task 169 E2E-обёртка: хабаровское время, зелёная подсветка дошедших до
# заказа, живые таблицы аналитики. Сид task153 + legacy-строки, стенд :8105.
set -u
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

[ -f "$ROOT/.deploy-package/index.html" ] || { echo "нет .deploy-package — сначала MODE=both bash scripts/build-static.sh"; exit 1; }
PHP="$(command -v php 2>/dev/null || true)"
[ -z "$PHP" ] && [ -x "$ROOT/../.ztools/php" ] && PHP="$(readlink -f "$ROOT/../.ztools/php")"
[ -z "$PHP" ] && [ -x "$ROOT/.ztools/php" ] && PHP="$(readlink -f "$ROOT/.ztools/php")"
[ -n "$PHP" ] || { echo "php не найден"; exit 1; }

echo "── 0. Сид (task153 + legacy-строки до миграции) ──"
SEED_OUT="$("$PHP" scripts/task153-e2e-seed.php 2>&1)"
echo "$SEED_OUT" | grep -q "seeded" && echo "  OK  сид task153 выполнен" || { echo "  FAIL сид task153: $SEED_OUT"; exit 1; }
LEGACY_OUT="$("$PHP" scripts/task169-seed-legacy.php 2>&1)"
echo "$LEGACY_OUT" | grep -q "seeded legacy rows" && echo "  OK  legacy-строки вставлены" || { echo "  FAIL legacy-сид: $LEGACY_OUT"; exit 1; }

echo "── 1. Стенд :8105 ──"
PORT=8105; BASE="http://127.0.0.1:$PORT"
export PHP_CLI_SERVER_WORKERS=8
pkill -f "php -S 127.0.0.1:$PORT" 2>/dev/null; sleep 1
( cd "$ROOT/.deploy-package" && setsid "$PHP" -S 127.0.0.1:$PORT "$ROOT/scripts/deploy/dev-router.php" >/tmp/t169-stand.log 2>&1 & )
for i in $(seq 1 30); do curl -s "$BASE/api/health" 2>/dev/null | grep -q ok && break; sleep 0.3; done
curl -s "$BASE/api/health" | grep -q ok && echo "  OK  стенд :$PORT поднялся (миграция 016 применена)" || { echo "  FAIL стенд не поднялся (см. /tmp/t169-stand.log)"; exit 1; }

echo "── 2. Playwright ──"
timeout 420 node scripts/task169-e2e.cjs "$BASE"
E2E=$?
pkill -f "php -S 127.0.0.1:$PORT" 2>/dev/null; sleep 0.5
exit $E2E
