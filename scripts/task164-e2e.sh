#!/bin/bash
# Task 164 E2E-обёртка: сид task153 (админ в пакетной БД),
# стенд .deploy-package :8101 + Playwright (task164-e2e.cjs).
set -u
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

[ -f "$ROOT/.deploy-package/index.html" ] || { echo "нет .deploy-package — сначала MODE=both bash scripts/build-static.sh"; exit 1; }
PHP="$(command -v php 2>/dev/null || true)"
[ -z "$PHP" ] && [ -x "$ROOT/../.ztools/php" ] && PHP="$(readlink -f "$ROOT/../.ztools/php")"
[ -n "$PHP" ] || { echo "php не найден"; exit 1; }

echo "── 0. Сид (task153-e2e-seed: админ + заказы + товары) ──"
SEED_OUT="$("$PHP" scripts/task153-e2e-seed.php 2>&1)"
echo "$SEED_OUT" | grep -q "seeded" && echo "  OK  сид выполнен" || { echo "  FAIL сид: $SEED_OUT"; exit 1; }

# Сброс 2FA сид-админа от прошлых прогонов + чистка следов t164
"$PHP" -r '
require $argv[1]."/.deploy-package/backend/src/Database.php";
$pdo = Database::get();
$pdo->exec("UPDATE users SET totp_enabled = 0, totp_secret = NULL WHERE email LIKE \"t153e-%\"");
$pdo->exec("DELETE FROM login_attempts WHERE email LIKE \"t164%\" OR vid LIKE \"t164%\"");
$pdo->exec("DELETE FROM admin_log WHERE action LIKE \"auth.totp%\" OR actor LIKE \"t153e%\"");
echo "reset2fa\n";
' "$ROOT" > /dev/null && echo "  OK  2FA сид-админа сброшена" || echo "  WARN  сброс 2FA не прошёл (не критично)"

echo "── 1. Стенд :8101 ──"
PORT=8101; BASE="http://127.0.0.1:$PORT"
export PHP_CLI_SERVER_WORKERS=8
pkill -f "php -S 127.0.0.1:$PORT" 2>/dev/null; sleep 1
( cd "$ROOT/.deploy-package" && setsid "$PHP" -S 127.0.0.1:$PORT "$ROOT/scripts/deploy/dev-router.php" >/tmp/t164-stand.log 2>&1 & )
for i in $(seq 1 30); do curl -s "$BASE/api/health" 2>/dev/null | grep -q ok && break; sleep 0.3; done
curl -s "$BASE/api/health" | grep -q ok && echo "  OK  стенд :$PORT поднялся" || { echo "  FAIL стенд не поднялся (см. /tmp/t164-stand.log)"; exit 1; }

echo "── 2. Playwright: вкладка «Безопасность», 2FA через UI, сброс, переносы ──"
timeout 420 node scripts/task164-e2e.cjs "$BASE"
E2E=$?
pkill -f "php -S 127.0.0.1:$PORT" 2>/dev/null; sleep 0.5

echo "── 3. Пост-проверка: 2FA сид-админа сброшена, следы t164 вычищены ──"
"$PHP" -r '
require $argv[1]."/.deploy-package/backend/src/Database.php";
$pdo = Database::get();
$pdo->exec("UPDATE users SET totp_enabled = 0, totp_secret = NULL WHERE email LIKE \"t153e-%\"");
$pdo->exec("DELETE FROM login_attempts WHERE email LIKE \"t164%\" OR vid LIKE \"t164%\"");
$pdo->exec("DELETE FROM admin_log WHERE action LIKE \"auth.totp%\" AND actor LIKE \"t153e%\"");
echo "cleaned\n";
' "$ROOT" > /dev/null && echo "  OK  пакетная БД чиста" || echo "  WARN  чистка не прошла"

exit $E2E
