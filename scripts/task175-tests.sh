#!/bin/bash
# Task 175 тесты: вкладка «Витрина» в Настройках — все визуальные эффекты и
# прочее «для фронта» вынесены в отдельную категорию (просил владелец).
# 1) tsc/eslint/php -l; 2) SettingsTabs: вкладка «Витрина» + lifted-стейт;
# 3) ShopSettingsForm: все витринные секции и ТОЛЬКО витринные ключи в save;
# 4) SettingsForm («Основные»): без витринных секций, маркеры Task 168 на месте;
# 5) settings-shared: общие помощники обеих форм;
# 6) функционально на dev-API :8000 — частичное сохранение одной вкладки не
#    задевает ключи другой.
set -u
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
PASS=0; FAIL=0
ok(){ PASS=$((PASS+1)); echo "  OK  $1"; }
bad(){ FAIL=$((FAIL+1)); echo "  FAIL $1"; }
PHP="$(command -v php 2>/dev/null || true)"
[ -z "$PHP" ] && [ -x "$ROOT/../.ztools/php" ] && PHP="$(readlink -f "$ROOT/../.ztools/php")"
[ -n "$PHP" ] || { echo "php не найден"; exit 1; }

echo "── 1. TypeScript / ESLint / PHP ──"
if npx tsc --noEmit >/tmp/t175-tsc.log 2>&1; then ok "tsc --noEmit чист"; else bad "tsc: $(tail -3 /tmp/t175-tsc.log)"; fi
if npx eslint src/components/admin/settings-shared.tsx src/components/admin/ShopSettingsForm.tsx \
  src/components/admin/SettingsForm.tsx src/components/admin/SettingsTabs.tsx \
  src/app/admin/settings/page.tsx >/tmp/t175-eslint.log 2>&1; then
  ok "eslint изменённых файлов чист"; else bad "eslint: $(tail -3 /tmp/t175-eslint.log)"; fi
"$PHP" -l backend/src/Controllers/AdminSettingsController.php >/dev/null 2>&1 \
  && ok "php -l AdminSettingsController" || bad "php -l провален"

echo "── 2. SettingsTabs: вкладка «Витрина» ──"
T="$ROOT/src/components/admin/SettingsTabs.tsx"
grep -q 'import { ShopSettingsForm } from "./ShopSettingsForm"' "$T" \
  && ok "SettingsTabs подключает ShopSettingsForm" || bad "ShopSettingsForm не подключён"
grep -q 'data-testid="tab-shop"' "$T" \
  && ok "кнопка вкладки «Витрина» с тестовым идентификатором" || bad "нет tab-shop"
grep -q 'onClick={() => setTab("shop")}' "$T" && grep -q '"main" | "shop"' "$T" \
  && ok "вкладка «Витрина» вторая после «Основных» (категория отдельная)" || bad "вкладки нет в типе/кнопках"
grep -q '"main", "shop", "update", "health", "security", "maintenance", "mail"' "$T" \
  && ok "?tab=shop поддержан в deep-link" || bad "shop не в valid-списке"
grep -q 'onSaved={mergeSaved}' "$T" && grep -q 'setData((d) => ({ ...d, ...patch }))' "$T" \
  && ok "сохранённые значения поднимаются наверх (вкладки не потеряют их)" || bad "нет lifted-стейта"
grep -q '<ShopSettingsForm initial={data} onSaved={mergeSaved} />' "$T" \
  && ok "ShopSettingsForm получает актуальные данные" || bad "ShopSettingsForm без onSaved"

echo "── 3. ShopSettingsForm: ВСЁ для фронта и только свои ключи ──"
S="$ROOT/src/components/admin/ShopSettingsForm.tsx"
for marker in "Появление попапов" "Снегопад" "PDF по подаркам" "Перелистываемый hero" "Карточка товара в каталоге" "Счётчик «До Нового года»" "Быстрый просмотр товара" "Конфеты от фабрик"; do
  grep -qF "$marker" "$S" && ok "секция на вкладке: «$marker»" || bad "нет секции: $marker"
done
grep -q 'data-testid="popup-effect-section"' "$S" \
  && grep -q 'POPUP_FX_OPTIONS.map' "$S" && grep -q 'name="popup_effect"' "$S" \
  && ok "радио эффектов (один включён) переехало сюда" || bad "радио эффектов потерялось"
grep -q 'data-testid="save-shop"' "$S" \
  && ok "кнопка «Сохранить витрину» с тестовым идентификатором" || bad "нет save-shop"
grep -q 'popup_effect: parsePopupFx(form.popup_effect)' "$S" \
  && ok "save шлёт popup_effect через строгий парсер" || bad "popup_effect не в payload"
grep -q 'hero_slides: JSON.stringify(slides.filter((s) => s.url))' "$S" \
  && ok "слайды hero уходят в save вкладки" || bad "hero_slides не в payload"
# Ключи других вкладок НЕ должны сохраняться/упоминаться формой витрины
MISSING=0
for k in "smtp_host" "smtp_pass" "admin_email" "ym_id" "metrika_code" "tg_bot_token" "notify_admin_email" "mail_driver"; do
  grep -q "$k" "$S" && { echo "    витрина трогает чужой ключ: $k"; MISSING=1; }
done
[ "$MISSING" = "0" ] && ok "витрина не трогает ключи «Основных» (почта/SMTP/аналитика)" || bad "save витрины содержит чужие ключи"
grep -q 'useDirtyGuard(dirty)' "$S" && grep -q 'shopBaseline' "$S" \
  && ok "dirty-guard считает только витринные поля" || bad "нет dirty-guard на витрине"

echo "── 4. SettingsForm («Основные»): без витрины, маркеры Task 168 ──"
M="$ROOT/src/components/admin/SettingsForm.tsx"
for marker in "Контакты и почта" "SMTP" "Аналитика и уведомления" "Обслуживание" "metrica_embed_url" "notify_admin_email"; do
  grep -qF "$marker" "$M" && ok "«Основные» сохранили: $marker" || bad "потерялось: $marker"
done
MISSING=0
for k in "hero_slider_enabled" "snow_enabled" "popup_effect" "Снегопад" "Появление попапов" "PDF по подаркам" "brands_gallery" "quick_view_enabled" "product_card_template"; do
  grep -q "$k" "$M" && { echo "    «Основные» всё ещё содержат витринное: $k"; MISSING=1; }
done
[ "$MISSING" = "0" ] && ok "витринных секций/ключей в «Основных» больше нет" || bad "витрина не вынесена до конца"
grep -q 'useDirtyGuard(dirty)' "$M" \
  && ok "SettingsForm под защитой (маркер Task 168)" || bad "dirty-guard пропал"
grep -q 'setFormBaseline(JSON.stringify(savedForm))' "$M" \
  && ok "SettingsForm: baseline после сохранения (маркер Task 168)" || bad "baseline пропал"
grep -q 'data-testid="save-main"' "$M" \
  && ok "кнопка сохранения «Основных» с тестовым идентификатором" || bad "нет save-main"

echo "── 5. settings-shared: общие помощники ──"
H="$ROOT/src/components/admin/settings-shared.tsx"
grep -q 'export async function fileToResizedJpeg' "$H" \
  && grep -q 'export function useSettingsImageUpload' "$H" \
  && grep -q 'export function PdfCoverRow' "$H" \
  && grep -q 'export const inputCls' "$H" && grep -q 'export const labelCls' "$H" \
  && ok "компрессия, загрузчик, PdfCoverRow и классы полей вынесены в shared" \
  || bad "shared неполный"
# Task 177: inputCls из форм ушёл в адаптеры glass-kit (нативные остались
# только у файловых/радио контролов); shared-помощники по-прежнему общие.
grep -q 'import { PdfCoverRow, labelCls, useSettingsImageUpload } from "./settings-shared"' "$S" \
  && ok "витрина использует shared" || bad "витрина дублирует помощники"
grep -q 'import { labelCls } from "./settings-shared"' "$M" \
  && ok "«Основные» используют shared" || bad "«Основные» дублируют помощники"
grep -q 'DEFAULT_FLAKE_DATA' "$S" \
  && ok "превью снежинки на вкладке «Витрина»" || bad "снежинка потерялась"

echo "── 6. Функционально на dev-API:8000 — вкладки не задевают друг друга ──"
API="http://127.0.0.1:8000"
if ! curl -s "$API/api/health" 2>/dev/null | grep -q ok; then
  export PHP_CLI_SERVER_WORKERS=8
  ( cd "$ROOT/backend" && setsid "$PHP" -S 127.0.0.1:8000 -t public >/tmp/t175-api.log 2>&1 & )
  for i in $(seq 1 30); do curl -s "$API/api/health" 2>/dev/null | grep -q ok && break; sleep 0.3; done
fi
curl -s "$API/api/health" | grep -q ok && ok "dev-API :8000 поднялся" || { bad "API не поднялся"; echo "ИТОГО: PASS=$PASS FAIL=$FAIL"; exit 1; }
CJ=/tmp/t175-cookies.txt
CODE="$(curl -s -o /dev/null -w '%{http_code}' -c "$CJ" -X POST "$API/api/auth/login" -H 'Content-Type: application/json' -d '{"email":"admin@lakomka.local","password":"Lakomka2026!"}')"
[ "$CODE" = "200" ] && ok "логин админа" || bad "логин админа ($CODE)"

# запоминаем текущие значения, чтобы вернуть всё как было
GET="$(curl -s -b "$CJ" "$API/api/admin/settings")"
OLD_SMTP="$(echo "$GET" | python3 -c "import json,sys; print(json.load(sys.stdin)['data'].get('smtp_host',''))")"
OLD_EMAIL="$(echo "$GET" | python3 -c "import json,sys; print(json.load(sys.stdin)['data'].get('admin_email',''))")"
OLD_HERO="$(echo "$GET" | python3 -c "import json,sys; print(json.load(sys.stdin)['data'].get('hero_image',''))")"
OLD_FX="$(echo "$GET" | python3 -c "import json,sys; print(json.load(sys.stdin)['data'].get('popup_effect',''))")"
OLD_SNOW="$(echo "$GET" | python3 -c "import json,sys; d=json.load(sys.stdin)['data']; print(d.get('snow_enabled',''))")"

# «витринное» сохранение: только снегопад выключаем
curl -s -o /dev/null -b "$CJ" -X POST "$API/api/admin/settings" -H 'Content-Type: application/json' -d '{"snow_enabled":"0"}'
GET="$(curl -s -b "$CJ" "$API/api/admin/settings")"
echo "$GET" | python3 -c "
import json,sys
d=json.load(sys.stdin)['data']
assert d['snow_enabled']=='0', d['snow_enabled']
assert d['smtp_host']=='$OLD_SMTP', 'smtp задет!'
assert d['admin_email']=='$OLD_EMAIL', 'email задет!'
assert d['hero_image']=='$OLD_HERO', 'hero задет!'
assert d['popup_effect']=='$OLD_FX', 'popup_effect задет!'
" && ok "витринный save (только snow) не задел почту/SMTP/hero/эффект" || bad "частичное сохранение витрины задело чужие ключи"

# «основное» сохранение: только SMTP-хост
curl -s -o /dev/null -b "$CJ" -X POST "$API/api/admin/settings" -H 'Content-Type: application/json' -d '{"smtp_host":"smtp.task175.test"}'
GET="$(curl -s -b "$CJ" "$API/api/admin/settings")"
echo "$GET" | python3 -c "
import json,sys
d=json.load(sys.stdin)['data']
assert d['smtp_host']=='smtp.task175.test', d['smtp_host']
assert d['snow_enabled']=='0', 'snow перезаписался!'
assert d['hero_image']=='$OLD_HERO', 'hero задет!'
assert d['popup_effect']=='$OLD_FX', 'popup_effect задет!'
" && ok "основной save (только smtp_host) не задел витрину" || bad "частичное сохранение «Основных» задело витрину"

# восстановление исходных значений
R="$(python3 -c "import json; print(json.dumps({'smtp_host': '''$OLD_SMTP''', 'snow_enabled': '''$OLD_SNOW'''}))")"
curl -s -o /dev/null -b "$CJ" -X POST "$API/api/admin/settings" -H 'Content-Type: application/json' -d "$R"
GET="$(curl -s -b "$CJ" "$API/api/admin/settings")"
echo "$GET" | python3 -c "
import json,sys
d=json.load(sys.stdin)['data']
assert d['smtp_host']=='$OLD_SMTP' and d['snow_enabled']=='$OLD_SNOW'
" && ok "исходные значения восстановлены (dev-БД чиста)" || bad "откат не удался"
"$PHP" -r '$p=new PDO("sqlite:backend/storage/database.sqlite"); $p->exec("DELETE FROM rate_limits");' 2>/dev/null

echo ""
echo "ИТОГО: PASS=$PASS FAIL=$FAIL"
[ "$FAIL" = "0" ]
