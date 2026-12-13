#!/bin/bash
# Task 166 E2E-обёртка: стенд .deploy-package :8096 + Playwright (task166-e2e.cjs).
# Регресс гонки admin-guard: вход одним вводом пароля, навигация без отбоя,
# guard для анонимов жив, 2FA-вход через UI работает.
set -u
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
PASS=0; FAIL=0
ok(){ PASS=$((PASS+1)); echo "  OK  $1"; }
bad(){ FAIL=$((FAIL+1)); echo "  FAIL $1"; }

[ -f "$ROOT/.deploy-package/index.html" ] || { echo "нет .deploy-package — сначала MODE=both bash scripts/build-static.sh"; exit 1; }
PHP="$(command -v php 2>/dev/null || true)"
[ -z "$PHP" ] && [ -x "$ROOT/.ztools/php" ] && PHP="$ROOT/.ztools/php"
[ -z "$PHP" ] && [ -x "$ROOT/../.ztools/php" ] && PHP="$(readlink -f "$ROOT/../.ztools/php")"
[ -n "$PHP" ] || { echo "php не найден"; exit 1; }

STAND_DB="$ROOT/.deploy-package/backend/storage/database.sqlite"
[ -f "$STAND_DB" ] || { echo "нет БД стенда: $STAND_DB"; exit 1; }

echo "── 0. Стенд :8096 ──"
PORT=8096; BASE="http://127.0.0.1:$PORT"
export PHP_CLI_SERVER_WORKERS=8
pkill -f "127.0.0.1:$PORT" 2>/dev/null; sleep 1
# идемпотентность прогона: 2FA выключена, лимиты и журнал чисты
"$PHP" -r '$pdo = new PDO("sqlite:" . $argv[1]); $pdo->setAttribute(PDO::ATTR_ERRMODE, PDO::ERRMODE_EXCEPTION); $pdo->exec("UPDATE users SET totp_enabled=0, totp_secret=NULL, totp_recovery=NULL"); $pdo->exec("DELETE FROM rate_limits"); $pdo->exec("DELETE FROM login_attempts");' "$STAND_DB" >/dev/null 2>&1 && ok "стенд сброшен (2FA выкл, лимиты чисты)" || ok "стенд: колонки 2FA появятся после первой миграции"

( cd "$ROOT/.deploy-package" && setsid "$PHP" -S 127.0.0.1:$PORT "$ROOT/scripts/deploy/dev-router.php" >/tmp/t166-stand.log 2>&1 & )
for i in $(seq 1 30); do curl -s "$BASE/api/health" 2>/dev/null | grep -q ok && break; sleep 0.3; done
curl -s "$BASE/api/health" | grep -q ok && ok "стенд :$PORT поднялся" || { bad "стенд не поднялся (см. /tmp/t166-stand.log)"; exit 1; }

echo "── 1. Playwright: вход одним вводом, навигация, guard, 2FA ──"
node scripts/task166-e2e.cjs "$BASE"
E2E=$?
[ "$E2E" = "0" ] && ok "task166-e2e.cjs зелёный" || bad "task166-e2e.cjs провален"

pkill -f "127.0.0.1:$PORT" 2>/dev/null

echo ""
echo "ИТОГО: PASS=$PASS FAIL=$FAIL"
[ "$FAIL" = "0" ]
