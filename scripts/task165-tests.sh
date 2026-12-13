#!/bin/bash
# Task 165: QR-код для подключения 2FA + окно проверки ±2 шага.
#
# Состав:
#  1. php -l, tsc, eslint (изменённые файлы).
#  2. Маркеры фич: QrCode-компонент (totp-qr, crispEdges, тихая зона),
#     QR в setup-этапе AccountSecurity, кнопка копирования секрета,
#     секрет группами по 4, окно ±2 в Totp.php, диагностичная ошибка
#     enable, зависимость qrcode-generator, e2e-проверка QR.
#  3. Юнит: scripts/task163-unit.php (векторы RFC 6238 + окно ±2).
#  4. Вектор RFC 6238 с 64-битным счётчиком (T=20000000000) — переполнение.
#  5. Node: qrcode-generator кодирует реальный otpauth-URI (кириллица
#     в percent-encoding) — 57 модулей, детерминирован, и рисует QR и для
#     короткого URI.
#  6. e2e отдельно: scripts/task165-e2e.sh (нужен .deploy-package).
set -u
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
PHP="$(command -v php 2>/dev/null || true)"
[ -z "$PHP" ] && [ -x "$ROOT/../.ztools/php" ] && PHP="$(readlink -f "$ROOT/../.ztools/php")"
[ -n "$PHP" ] || { echo "php не найден"; exit 1; }
PASS=0; FAIL=0
ok(){ PASS=$((PASS+1)); echo "  OK  $1"; }
bad(){ FAIL=$((FAIL+1)); echo "  FAIL $1"; }

echo "── 1. Синтаксис, типы, линт ──"
for f in backend/src/Totp.php backend/src/Controllers/AuthController.php; do
  "$PHP" -l "$ROOT/$f" > /dev/null 2>&1 && ok "php -l $(basename "$f")" || bad "php -l $(basename "$f")"
done
if ./node_modules/.bin/tsc --noEmit > /tmp/tsc165.log 2>&1; then
  ok "tsc --noEmit без ошибок"
else
  bad "tsc --noEmit: $(head -3 /tmp/tsc165.log)"
fi
LINT_FILES="src/components/admin/QrCode.tsx src/components/admin/AccountSecurity.tsx src/components/admin/SecurityAdminTab.tsx"
if ./node_modules/.bin/eslint $LINT_FILES > /tmp/eslint165.log 2>&1; then
  ok "eslint файлов Task 165 без замечаний"
else
  bad "eslint: $(head -4 /tmp/eslint165.log)"
fi

echo "── 2. Маркеры фич ──"
M(){
  grep -q "$2" "$1" && ok "$3" || bad "$3"
}
M package.json '"qrcode-generator"' "package.json: зависимость qrcode-generator (MIT, вендорится сборкой)"
M src/components/admin/QrCode.tsx 'from "qrcode-generator"' "QrCode: библиотека подключена"
M src/components/admin/QrCode.tsx 'data-testid="totp-qr"' "QrCode: тестовый маркер QR"
M src/components/admin/QrCode.tsx 'crispEdges' "QrCode: чёткие пиксели (crispEdges)"
M src/components/admin/QrCode.tsx 'const quiet = 4' "QrCode: тихая зона 4 модуля (стандарт QR)"
M src/components/admin/AccountSecurity.tsx 'from "./QrCode"' "AccountSecurity: QR в setup-этапе"
M src/components/admin/AccountSecurity.tsx 'Отсканируйте QR-код' "AccountSecurity: инструкция сканировать QR"
M src/components/admin/AccountSecurity.tsx 'data-testid="totp-copy"' "AccountSecurity: кнопка копирования секрета"
M src/components/admin/AccountSecurity.tsx 'secret.replace(/(.{4})/g' "AccountSecurity: секрет группами по 4"
M src/components/admin/AccountSecurity.tsx 'navigator.clipboard.writeText(secret)' "AccountSecurity: копируется чистый секрет без пробелов"
M backend/src/Totp.php 'drift = -2; $drift <= 2' "Totp: окно проверки ±2 шага (90 секунд)"
M backend/src/Totp.php '90 секунд' "Totp: докблок описывает окно ±2"
M backend/src/Controllers/AuthController.php 'отсканируйте QR заново' "AuthController: диагностичная ошибка enable"
M scripts/task164-e2e.cjs 'totp-qr' "e2e task164: проверка QR-кода в setup"

echo "── 3. Юнит (регресс Task 163 с окном ±2) ──"
if "$PHP" scripts/task163-unit.php > /tmp/t165-unit.log 2>&1; then
  ok "task163-unit.php (RFC 6238, окно ±2, UaParse, Jobs, GeoIp, миграции)"
  grep -q "окно ±2: код через шаг принимается" /tmp/t165-unit.log && ok "юнит: окно ±2 (60 с) принимается" || bad "юнит: проверки ±2 не выполнялись"
else
  bad "task163-unit.php упал: $(tail -3 /tmp/t165-unit.log)"
fi

echo "── 4. RFC 6238: вектор с 64-битным счётчиком ──"
CODE64=$("$PHP" -r 'require "'"$ROOT"'/backend/src/Totp.php"; echo Totp::at("GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ", 20000000000);')
[ "$CODE64" = "353130" ] && ok "Totp::at T=20000000000 → 353130 (вектор RFC, 64-бит counter)" || bad "64-битный счётчик: «$CODE64» вместо 353130"

echo "── 5. Node: qrcode-generator кодирует otpauth-URI ──"
NODE_OUT=$(node -e '
const q = require("qrcode-generator");
const uri = "otpauth://totp/%D0%9B%D0%B0%D0%BA%D0%BE%D0%BC%D0%BA%D0%B0%3Aowner%40lakomka.ru?secret=JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP&issuer=%D0%9B%D0%B0%D0%BA%D0%BE%D0%BC%D0%BA%D0%B0&algorithm=SHA1&digits=6&period=30";
const qr = q(0, "M"); qr.addData(uri); qr.make();
const c1 = qr.getModuleCount();
const qr2 = q(0, "M"); qr2.addData(uri); qr2.make();
let same = c1 === qr2.getModuleCount();
for (let r = 0; r < c1 && same; r++) for (let c = 0; c < c1 && same; c++) if (qr.isDark(r,c) !== qr2.isDark(r,c)) same = false;
const short = q(0, "M"); short.addData("otpauth://totp/a?secret=JBSWY3DPEHPK3PXP"); short.make();
console.log([c1, same, short.getModuleCount()].join(" "));
')
N_MODS=$(echo "$NODE_OUT" | awk '{print $1}')
N_SAME=$(echo "$NODE_OUT" | awk '{print $2}')
N_SHORT=$(echo "$NODE_OUT" | awk '{print $3}')
[ "$N_MODS" -ge 45 ] && [ "$N_MODS" -le 61 ] && ok "QR реального otpauth-URI: $N_MODS модулей (версия 8-11, читается сканером)" || bad "QR uri: странный размер $N_MODS"
[ "$N_SAME" = "true" ] && ok "QR детерминирован (два прогона — одинаковый матрица)" || bad "QR недетерминирован"
[ "$N_SHORT" -ge 21 ] && [ "$N_SHORT" -le 45 ] && ok "QR короткого URI: $N_SHORT модулей" || bad "QR short: $N_SHORT"

echo "── 6. Итог ──"
echo "PASS=$PASS FAIL=$FAIL"
[ "$FAIL" = "0" ] || exit 1
echo "e2e: bash scripts/task165-e2e.sh (нужен .deploy-package после MODE=both)"
exit 0
