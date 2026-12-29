#!/bin/bash
# Task 179 E2E-обёртка: стенд .deploy-package :8097 + Playwright (task179-e2e.cjs).
# Приветствие «С новым годом» за волной цвета: только после окончания таймера,
# один раз на сессию вкладки; дебаг-кнопка в Настройках → Витрина.
set -u
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
PASS=0; FAIL=0
ok(){ PASS=$((PASS+1)); echo "  OK  $1"; }
bad(){ FAIL=$((FAIL+1)); echo "  FAIL $1"; }

[ -f "$ROOT/.deploy-package/index.html" ] || { echo "нет .deploy-package — сначала MODE=both bash scripts/build-static.sh"; exit 1; }
PHP="$(command -v php 2>/dev/null || true)"
[ -z "$PHP" ] && [ -x "$ROOT/../.ztools/php" ] && PHP="$(readlink -f "$ROOT/../.ztools/php")"
[ -n "$PHP" ] || { echo "php не найден"; exit 1; }

echo "── 0. Стенд :8097 ──"
PORT=8097; BASE="http://127.0.0.1:$PORT"
export PHP_CLI_SERVER_WORKERS=8
pkill -f "127.0.0.1:$PORT" 2>/dev/null; sleep 1
# Очистка rate_limits стенда: e2e делает много загрузок страниц подряд
# (каждая дёргает /api/settings/public), анонимный лимитер честно
# отвечает 429 и портит сценарий консоли. Это не баг фичи.
python3 - <<'PYEOF' 2>/dev/null || true
import sqlite3, glob
for db in glob.glob("/home/z/my-project/lakomka/.deploy-package/backend/storage/database.sqlite"):
    try:
        con = sqlite3.connect(db)
        con.execute("DELETE FROM rate_limits")
        con.commit(); con.close()
        print("rate_limits очищены:", db)
    except Exception as e:
        print("rate_limits skip:", e)
PYEOF
( cd "$ROOT/.deploy-package" && setsid "$PHP" -S 127.0.0.1:$PORT "$ROOT/scripts/deploy/dev-router.php" >/tmp/t179-stand.log 2>&1 & )
for i in $(seq 1 30); do curl -s "$BASE/api/health" 2>/dev/null | grep -q ok && break; sleep 0.3; done
curl -s "$BASE/api/health" | grep -q ok && ok "стенд :$PORT поднялся" || { bad "стенд не поднялся (см. /tmp/t179-stand.log)"; exit 1; }

echo "── 1. Playwright-сценарии (A–E) ──"
node scripts/task179-e2e.cjs "$BASE"
E2E=$?
[ "$E2E" = "0" ] && ok "task179-e2e.cjs зелёный" || bad "task179-e2e.cjs провален"

pkill -f "127.0.0.1:$PORT" 2>/dev/null
echo ""
echo "ИТОГО: PASS=$PASS FAIL=$FAIL"
[ "$FAIL" = "0" ]
