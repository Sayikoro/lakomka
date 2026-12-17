#!/bin/bash
# Task 174 тесты: эффект появления попапов («Жвачка» по умолчанию, радио-выбор
# ОДНОГО эффекта из 12 — none/gum/zoom/fade/slideup/flip/swing/elastic/jelly/
# roll/drop/candy) + ссылка «ShabanOFF Design» → https://shabanoff.me/.
# 1) tsc/eslint/php -l; 2) маркеры компонентов; 3) CSS-полного набора;
# 4) белый список PHP == POPUP_FX_KEYS (TS); 5) функционально на dev-API :8000
# (дефолт gum без ключа в БД, 422 на мусор, set/get, откат и чистка ключа).
set -u
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
PASS=0; FAIL=0
ok(){ PASS=$((PASS+1)); echo "  OK  $1"; }
bad(){ FAIL=$((FAIL+1)); echo "  FAIL $1"; }
PHP="$(command -v php 2>/dev/null || true)"
[ -z "$PHP" ] && [ -x "$ROOT/../.ztools/php" ] && PHP="$(readlink -f "$ROOT/../.ztools/php")"
[ -n "$PHP" ] || { echo "php не найден"; exit 1; }

FX_KEYS="none gum zoom fade slideup flip swing elastic jelly roll drop candy"

echo "── 1. TypeScript / ESLint / PHP ──"
if npx tsc --noEmit >/tmp/t174-tsc.log 2>&1; then ok "tsc --noEmit чист"; else bad "tsc: $(tail -3 /tmp/t174-tsc.log)"; fi
if npx eslint src/lib/popup-fx.ts src/lib/settings.ts src/components/ui/PopupFx.tsx \
  src/components/ui/Modal.tsx src/components/pdf/PdfViewerModal.tsx \
  src/components/layout/Footer.tsx src/app/layout.tsx "src/app/(shop)/layout.tsx" \
  src/app/admin/settings/page.tsx src/components/admin/ShopSettingsForm.tsx \
  src/components/admin/settings-shared.tsx >/tmp/t174-eslint.log 2>&1; then
  ok "eslint изменённых файлов чист"; else bad "eslint: $(tail -3 /tmp/t174-eslint.log)"; fi
if "$PHP" -l backend/src/Controllers/AdminSettingsController.php >/dev/null 2>&1; then
  ok "php -l AdminSettingsController"; else bad "php -l провален"; fi

echo "── 2. popup-fx.ts: ключи и дефолт ──"
SRC_FX="$ROOT/src/lib/popup-fx.ts"
TS_KEYS="$(sed -n '/export const POPUP_FX_KEYS/,/as const/p' "$SRC_FX" | grep -o '"[a-z]*"' | tr -d '"' | tr '\n' ' ')"
[ "$(echo "$TS_KEYS" | xargs)" = "$(echo $FX_KEYS | xargs)" ] \
  && ok "POPUP_FX_KEYS: ровно 12 ключей в нужном порядке" \
  || bad "POPUP_FX_KEYS не совпали: [$TS_KEYS]"
grep -q 'export const DEFAULT_POPUP_FX: PopupFx = "gum"' "$SRC_FX" \
  && ok "DEFAULT_POPUP_FX = gum (жвачка по умолчанию)" \
  || bad "дефолт не gum"
grep -q 'return POPUP_FX_KEYS.includes' "$SRC_FX" && grep -q 'DEFAULT_POPUP_FX;$' "$SRC_FX" \
  && ok "parsePopupFx: неизвестное значение → дефолт (витрина не деградирует)" \
  || bad "parsePopupFx без строгого фолбэка"
grep -q 'POPUP_FX_OPTIONS' "$SRC_FX" && [ "$(grep -c 'key: "' "$SRC_FX")" = "12" ] \
  && ok "POPUP_FX_OPTIONS: 12 карточек радио-списка с подписями" \
  || bad "POPUP_FX_OPTIONS не 12"

echo "── 3. Витрина: класс на <html>, панели попапов ──"
grep -q 'popupFxClass(parsePopupFx(cfg.popup_effect))' "$ROOT/src/app/layout.tsx" \
  && ok "root layout: fx-pop-<эффект> запекается на <html> server-side" \
  || bad "root layout без класса эффекта"
grep -q '<PopupFx effect={cfg.popup_effect} />' "$ROOT/src/app/(shop)/layout.tsx" \
  && ok "layout витрины: PopupFx обновляет класс живьём без пересборки" \
  || bad "(shop)/layout без PopupFx"
grep -q 'lk-pop-panel' "$ROOT/src/components/ui/Modal.tsx" && \
  grep -q 'lk-pop-backdrop' "$ROOT/src/components/ui/Modal.tsx" \
  && ok "ui/Modal: панель + фон помечены (эффект получает любой попап на Modal)" \
  || bad "ui/Modal без lk-pop-классов"
grep -q 'lk-pop-panel' "$ROOT/src/components/pdf/PdfViewerModal.tsx" \
  && ok "PdfViewerModal: PDF-вьювер тоже получает эффект" \
  || bad "PdfViewerModal без lk-pop-panel"

echo "── 4. Футер: ссылка ShabanOFF Design ──"
F="$ROOT/src/components/layout/Footer.tsx"
grep -q 'href="https://shabanoff.me/"' "$F" \
  && grep -q 'target="_blank"' "$F" \
  && grep -q 'rel="noopener noreferrer"' "$F" \
  && grep -q 'global_footer_credits_name' "$F" \
  && ok "имя студии — ссылка на https://shabanoff.me/ (в новой вкладке)" \
  || bad "ссылка shabanoff.me не на месте"

echo "── 5. Админка: радио-выбор ОДНОГО эффекта ──"
# Task 175: секция переехала из SettingsForm во вкладку «Витрина» (ShopSettingsForm)
SF="$ROOT/src/components/admin/ShopSettingsForm.tsx"
grep -q 'POPUP_FX_OPTIONS.map' "$SF" \
  && grep -q 'type="radio"' "$SF" && grep -q 'name="popup_effect"' "$SF" \
  && ok "радио-список (включён ТОЛЬКО один эффект — по конструкции)" \
  || bad "в админке не радио"
grep -q 'data-testid="popup-effect-section"' "$SF" \
  && ok "секция «Появление попапов» с тестовым идентификатором" \
  || bad "нет data-testid секции"
grep -q 'Показать пример' "$SF" && grep -q 'live={false}' "$SF" \
  && ok "кнопка «Показать пример» — превью эффекта из формы ДО сохранения" \
  || bad "нет превью примера"
grep -q 'popup_effect: parsePopupFx(form.popup_effect)' "$SF" \
  && ok "сохранение шлёт popup_effect через строгий парсер" \
  || bad "payload без popup_effect"
grep -q 'popup_effect: "gum"' "$ROOT/src/app/admin/settings/page.tsx" \
  && ok "админ-дефолт формы = gum" || bad "админ-дефолт не gum"

echo "── 6. CSS: анимации всех 11 эффектов + none ──"
CSS="$ROOT/src/app/globals.css"
MISS=0
for k in $FX_KEYS; do
  [ "$k" = "none" ] && continue
  grep -q "@keyframes lk-pop-$k" "$CSS" || { echo "    нет @keyframes lk-pop-$k"; MISS=1; }
  grep -q "html.fx-pop-$k .lk-pop-panel" "$CSS" || { echo "    нет правила html.fx-pop-$k"; MISS=1; }
done
[ "$MISS" = "0" ] && ok "11 анимаций (gum…candy) с правилами для панели" || bad "CSS не полный"
grep -q 'html.fx-pop-none' "$CSS" \
  && bad "fx-pop-none не должен иметь анимации" \
  || ok "none: без CSS-правила — окно появляется мгновенно"
grep -q ':not(.fx-pop-none) .lk-pop-backdrop' "$CSS" \
  && ok "фон попапа мягко проявляется (кроме none)" || bad "нет анимации фона"
grep -q 'prefers-reduced-motion' "$CSS" \
  && ok "уважается системная настройка «меньше движения»" \
  || bad "нет prefers-reduced-motion"

echo "── 7. Бэкенд: белый список и публичная выдача ──"
C="$ROOT/backend/src/Controllers/AdminSettingsController.php"
PHP_KEYS="$(sed -n '/private const POPUP_FX = \[/,/];/p' "$C" | grep -o "'[a-z]*'" | tr -d "'" | tr '\n' ' ')"
[ "$(echo "$PHP_KEYS" | xargs)" = "$(echo $FX_KEYS | xargs)" ] \
  && ok "PHP POPUP_FX == POPUP_FX_KEYS (12 ключей, синхронно с фронтом)" \
  || bad "белый список PHP не совпал: [$PHP_KEYS]"
grep -q "'popup_effect'," "$C" \
  && grep -q "'brands_gallery','popup_effect'" "$C" \
  && ok "popup_effect в ADMIN_KEYS/PUBLIC_KEYS и в публичном SELECT витрины" \
  || bad "popup_effect не в ключах/SELECT"
grep -q "jsonResponse(\['error' => 'popup_effect" "$C" \
  && ok "update(): неизвестный эффект → 422" \
  || bad "нет валидации 422"
grep -q "self::POPUP_FX_DEFAULT" "$C" \
  && ok "нет ключа в БД → витрина получает дефолт «gum»" \
  || bad "нет дефолта на выдаче"

echo "── 8. Функционально на dev-API :8000 ──"
API="http://127.0.0.1:8000"
if ! curl -s "$API/api/health" 2>/dev/null | grep -q ok; then
  export PHP_CLI_SERVER_WORKERS=8
  ( cd "$ROOT/backend" && setsid "$PHP" -S 127.0.0.1:8000 -t public >/tmp/t174-api.log 2>&1 & )
  for i in $(seq 1 30); do curl -s "$API/api/health" 2>/dev/null | grep -q ok && break; sleep 0.3; done
fi
curl -s "$API/api/health" | grep -q ok && ok "dev-API :8000 поднялся" || { bad "API не поднялся"; echo "ИТОГО: PASS=$PASS FAIL=$FAIL"; exit 1; }
PUB="$(curl -s "$API/api/settings/public")"
echo "$PUB" | python3 -c "import json,sys; d=json.load(sys.stdin)['data']; assert d['popup_effect']=='gum', d['popup_effect']" \
  && ok "GET /settings/public: popup_effect=gum (ключа нет в БД → дефолт)" \
  || bad "публичная выдача без дефолта gum"
CJ=/tmp/t174-cookies.txt
CODE="$(curl -s -o /dev/null -w '%{http_code}' -c "$CJ" -X POST "$API/api/auth/login" -H 'Content-Type: application/json' -d '{"email":"admin@lakomka.local","password":"Lakomka2026!"}')"
[ "$CODE" = "200" ] && ok "логин админа" || bad "логин админа ($CODE)"
CODE="$(curl -s -o /dev/null -w '%{http_code}' -b "$CJ" -X POST "$API/api/admin/settings" -H 'Content-Type: application/json' -d '{"popup_effect":"chocolate"}')"
[ "$CODE" = "422" ] && ok "POST мусора («chocolate») → 422" || bad "ожидали 422, получили $CODE"
CODE="$(curl -s -o /dev/null -w '%{http_code}' -b "$CJ" -X POST "$API/api/admin/settings" -H 'Content-Type: application/json' -d '{"popup_effect":"jelly"}')"
[ "$CODE" = "200" ] && ok "POST «jelly» сохранён" || bad "jelly не сохранился ($CODE)"
curl -s "$API/api/settings/public" | python3 -c "import json,sys; assert json.load(sys.stdin)['data']['popup_effect']=='jelly'" \
  && ok "витрина видит jelly после сохранения" || bad "витрина не видит jelly"
curl -s -o /dev/null -b "$CJ" -X POST "$API/api/admin/settings" -H 'Content-Type: application/json' -d '{"popup_effect":"gum"}'
"$PHP" -r '$p=new PDO("sqlite:backend/storage/database.sqlite"); $p->exec("DELETE FROM settings WHERE key='"'"'popup_effect'"'"'");' \
  && ok "ключ popup_effect удалён из dev-БД (откат к чистому состоянию)" \
  || bad "не смог вычистить dev-БД"
"$PHP" -r '$p=new PDO("sqlite:backend/storage/database.sqlite"); $p->exec("DELETE FROM rate_limits");' 2>/dev/null
curl -s "$API/api/settings/public" | python3 -c "import json,sys; assert json.load(sys.stdin)['data']['popup_effect']=='gum'" \
  && ok "после отката витрина снова на дефолте gum" || bad "откат не вернул gum"

echo ""
echo "ИТОГО: PASS=$PASS FAIL=$FAIL"
[ "$FAIL" = "0" ]
