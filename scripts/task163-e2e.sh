#!/bin/bash
# Task 163 E2E-обёртка: сид task153 (админ в пакетной БД),
# стенд .deploy-package :8100 + Playwright (task163-e2e.cjs).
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

echo "── 1. Стенд :8100 ──"
PORT=8100; BASE="http://127.0.0.1:$PORT"
export PHP_CLI_SERVER_WORKERS=8
pkill -f "php -S 127.0.0.1:$PORT" 2>/dev/null; sleep 1
( cd "$ROOT/.deploy-package" && setsid "$PHP" -S 127.0.0.1:$PORT "$ROOT/scripts/deploy/dev-router.php" >/tmp/t163-stand.log 2>&1 & )
for i in $(seq 1 30); do curl -s "$BASE/api/health" 2>/dev/null | grep -q ok && break; sleep 0.3; done
curl -s "$BASE/api/health" | grep -q ok && echo "  OK  стенд :$PORT поднялся (миграции 012–015 накатятся первым запросом)" || { echo "  FAIL стенд не поднялся (см. /tmp/t163-stand.log)"; exit 1; }

echo "── 2. Playwright: баннеры, 2FA-вход, чек-лист, черновики, поиск, воронка, мобильный ──"
timeout 420 node scripts/task163-e2e.cjs "$BASE"
E2E=$?
pkill -f "php -S 127.0.0.1:$PORT" 2>/dev/null; sleep 0.5

echo "── 3. Пост-проверка: тестовые записи вычищены из пакетной БД ──"
"$PHP" -r '
require $argv[1]."/.deploy-package/backend/src/Database.php";
$pdo = Database::get();
$pdo->exec("DELETE FROM visit_events WHERE session_id IN (SELECT id FROM visit_sessions WHERE vid LIKE \"t163e-%\")");
$pdo->exec("DELETE FROM visit_sessions WHERE vid LIKE \"t163e-%\"");
$pdo->exec("DELETE FROM visitors WHERE vid LIKE \"t163e-%\"");
$pdo->exec("DELETE FROM product_images WHERE product_id IN (SELECT id FROM products WHERE name LIKE \"t163e%\")");
$pdo->exec("DELETE FROM bundle_items WHERE product_id IN (SELECT id FROM products WHERE name LIKE \"t163e%\")");
$pdo->exec("DELETE FROM products WHERE name LIKE \"t163e%\"");
$pdo->exec("DELETE FROM banners WHERE title LIKE \"t163e%\"");
$pdo->exec("DELETE FROM jobs");
$pdo->exec("DELETE FROM rate_limits");
echo "cleaned";
' "$ROOT" > /dev/null 2>&1 && echo "  OK  t163e-записи вычищены" || echo "  WARN очистка не прошла"

[ "$E2E" = "0" ] && echo "  OK  task163-e2e.cjs зелёный" || { echo "  FAIL task163-e2e.cjs провален"; exit 1; }
