#!/bin/bash
# Task 161 E2E-обёртка: сид task153 (админ в пакетной БД),
# стенд .deploy-package :8099 + Playwright (task161-e2e.cjs).
set -u
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

[ -f "$ROOT/.deploy-package/index.html" ] || { echo "нет .deploy-package — сначала MODE=both bash scripts/build-static.sh"; exit 1; }
PHP="$(command -v php 2>/dev/null || true)"
[ -z "$PHP" ] && [ -x "$ROOT/../.ztools/php" ] && PHP="$(readlink -f "$ROOT/../.ztools/php")"
[ -n "$PHP" ] || { echo "php не найден"; exit 1; }

echo "── 0. Сид (task153-e2e-seed: админ + заказы + товары с остатком) ──"
SEED_OUT="$("$PHP" scripts/task153-e2e-seed.php 2>&1)"
echo "$SEED_OUT" | grep -q "seeded" && echo "  OK  сид выполнен" || { echo "  FAIL сид: $SEED_OUT"; exit 1; }

echo "── 1. Стенд :8099 ──"
PORT=8099; BASE="http://127.0.0.1:$PORT"
export PHP_CLI_SERVER_WORKERS=8
pkill -f "php -S 127.0.0.1:$PORT" 2>/dev/null; sleep 1
( cd "$ROOT/.deploy-package" && setsid "$PHP" -S 127.0.0.1:$PORT "$ROOT/scripts/deploy/dev-router.php" >/tmp/t161-stand.log 2>&1 & )
for i in $(seq 1 30); do curl -s "$BASE/api/health" 2>/dev/null | grep -q ok && break; sleep 0.3; done
curl -s "$BASE/api/health" | grep -q ok && echo "  OK  стенд :$PORT поднялся" || { echo "  FAIL стенд не поднялся (см. /tmp/t161-stand.log)"; exit 1; }

echo "── 2. Playwright: скрытие категории тумблером и его витринные следы ──"
timeout 360 node scripts/task161-e2e.cjs "$BASE"
E2E=$?
pkill -f "php -S 127.0.0.1:$PORT" 2>/dev/null; sleep 0.5

echo "── 3. Пост-проверка: все категории снова видимы в пакетной БД ──"
RESTORE=$("$PHP" -r '
require $argv[1]."/.deploy-package/backend/src/Database.php";
$pdo = Database::get();
$n = (int)$pdo->query("SELECT COUNT(*) FROM categories WHERE is_hidden = 1")->fetchColumn();
if ($n > 0) $pdo->exec("UPDATE categories SET is_hidden = 0");
echo "hidden_left:", $n, "\n";
' "$ROOT" 2>&1)
echo "$RESTORE" | grep -q "hidden_left:0" && echo "  OK  скрытых категорий в пакете не осталось" || { echo "$RESTORE"; echo "  WARN был скрыт: $RESTORE — сброшено"; }

[ "$E2E" = "0" ] && echo "  OK  task161-e2e.cjs зелёный" || { echo "  FAIL task161-e2e.cjs провален"; exit 1; }
