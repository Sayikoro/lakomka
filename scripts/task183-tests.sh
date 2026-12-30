#!/bin/bash
# Task 183 тесты: «Продажи подарков завершены» (Настройки → Витрина).
# 1) бэкенд: ключ sales_disabled в AdminSettingsController (KEYS/PUBLIC_KEYS/
#    publicShow/update: нормализация булеана + 0|1);
# 2) фронт: settings.ts (тип/дефолт/парс), стор sales-gate (один fetch),
#    блоб SalesBlob (текст из реестра, role=status), три носителя кнопки
#    «В корзину» (ProductCardNew / ProductCard / AddToCart);
# 3) админка: тип + дефолт + payload + блок-галочка toggle-sales-closed;
# 4) реестр текстов: ключ sales_closed_blob;
# 5) CSS: .sales-off-btn (гаснут), .sales-blob + @keyframes + reduced-motion;
# 6) регрессии Task 179 / 180 / 181 / 182 не сломаны.
set -u
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
PASS=0; FAIL=0
ok(){ PASS=$((PASS+1)); echo "  OK  $1"; }
bad(){ FAIL=$((FAIL+1)); echo "  FAIL $1"; }

echo "── 1. TypeScript / ESLint ──"
if npx tsc --noEmit >/tmp/t183-tsc.log 2>&1; then ok "tsc --noEmit чист"; else bad "tsc: $(tail -3 /tmp/t183-tsc.log)"; fi
if npx eslint src/store/sales-gate.ts src/components/ui/SalesBlob.tsx src/components/ui/AddToCart.tsx src/components/ui/ProductCard.tsx src/components/ui/ProductCardNew.tsx src/lib/settings.ts src/lib/page-texts.ts src/app/admin/settings/page.tsx src/components/admin/ShopSettingsForm.tsx >/tmp/t183-eslint.log 2>&1; then
  ok "eslint всех изменённых файлов чист"; else bad "eslint: $(tail -5 /tmp/t183-eslint.log)"; fi

echo "── 2. Бэкенд: ключ sales_disabled ──"
B="$ROOT/backend/src/Controllers/AdminSettingsController.php"
grep -q "'sales_disabled'," "$B" \
  && ok "ключ в KEYS (админ-GET/сохранение)" || bad "нет ключа в KEYS"
grep -q "Task 183: флаг «продажи подарков завершены» — витрине нужен" "$B" \
  && ok "ключ в PUBLIC_KEYS (публичный API)" || bad "нет ключа в PUBLIC_KEYS"
grep -q "'quick_view_enabled','sales_disabled','brands_gallery'" "$B" \
  && ok "ключ в SQL publicShow" || bad "нет ключа в SQL publicShow"
grep -q "'sales_disabled'        => \$salesDisabled," "$B" \
  && ok "ключ в ответе /api/settings/public" || bad "нет ключа в ответе publicShow"
grep -q "\$salesDisabled = (\$map\['sales_disabled'\] ?? '0') === '1'" "$B" \
  && ok "дефолт: продажи работают (нет ключа в БД)" || bad "неверный дефолт publicShow"
grep -q "'quick_view_enabled', 'sales_disabled'\] as \$bk" "$B" \
  && ok "нормализация булеана в update" || bad "нет sales_disabled в нормализации update"
grep -q "sales_disabled: 0 | 1" "$B" \
  && ok "валидация 422: sales_disabled: 0 | 1" || bad "нет валидации sales_disabled"

echo "── 3. Фронт: настройки и стор ──"
S="$ROOT/src/lib/settings.ts"
grep -q "sales_disabled: boolean;" "$S" \
  && ok "settings.ts: тип ShopFrontSettings.sales_disabled" || bad "нет поля в ShopFrontSettings"
grep -q "sales_disabled: false," "$S" \
  && ok "settings.ts: дефолт — продажи работают" || bad "нет дефолта в settings.ts"
grep -q "sales_disabled: d.sales_disabled === true," "$S" \
  && ok "settings.ts: парс — только явный true из API" || bad "нет парса sales_disabled"

G="$ROOT/src/store/sales-gate.ts"
grep -q "let started = false;" "$G" \
  && ok "sales-gate: один fetch на загрузку страницы" || bad "нет защиты от повторного fetch"
grep -q 'settings/public`, { cache: "no-store" }' "$G" \
  && ok "sales-gate: живая сверка с /api/settings/public (no-store)" || bad "нет fetch в sales-gate"
grep -q "disabled: json?.data?.sales_disabled === true," "$G" \
  && ok "sales-gate: строго явный true" || bad "неверный разбор флага в sales-gate"

echo "── 4. Блоб SalesBlob ──"
BL="$ROOT/src/components/ui/SalesBlob.tsx"
grep -q 't("sales_closed_blob")' "$BL" \
  && ok "текст блоба из реестра текстов (sales_closed_blob)" || bad "текст блоба не из реестра"
grep -q 'role="status"' "$BL" \
  && ok "блоб озвучивается для скринридеров (role=status)" || bad "нет role=status"
grep -q "BLOB_LIFETIME_MS" "$BL" && grep -q "requestAnimationFrame" "$BL" \
  && ok "блоб тает по таймеру, повторный клик перезапускает анимацию" || bad "нет таймера/перезапуска анимации"

echo "── 5. Носители кнопки «В корзину» ──"
for F in src/components/ui/ProductCardNew.tsx src/components/ui/ProductCard.tsx src/components/ui/AddToCart.tsx; do
  P="$ROOT/$F"
  grep -q 'useSalesGate((s) => s.disabled)' "$P" \
    && ok "$F: подписка на флаг сезона" || bad "$F: нет подписки useSalesGate"
  grep -q "salesGateInit();" "$P" \
    && ok "$F: запуск сверки с API" || bad "$F: нет salesGateInit"
  grep -q "sales-off-btn" "$P" \
    && ok "$F: погасшая кнопка (класс sales-off-btn)" || bad "$F: нет класса гашения"
  grep -q 'aria-disabled={salesOff || undefined}' "$P" \
    && ok "$F: aria-disabled для доступности" || bad "$F: нет aria-disabled"
  grep -q "blobPop();" "$P" && grep -q "SalesBubble show={" "$P" \
    && ok "$F: клик всплывает блобом вместо добавления" || bad "$F: нет блоба на клике"
  grep -q 't("sales_closed_blob")' "$P" \
    && ok "$F: тултип погасшей кнопки — текст блоба" || bad "$F: нет тултипа sales_closed_blob"
done
grep -q 'if (salesOff) {' "$ROOT/src/components/ui/AddToCart.tsx" \
  && ok "AddToCart: при закрытом сезоне add() не вызывается" || bad "AddToCart: add вызывается при закрытом сезоне"

echo "── 6. Админка: галочка «Продажи подарков завершены» ──"
A="$ROOT/src/app/admin/settings/page.tsx"
grep -q "sales_disabled: string;" "$A" \
  && ok "тип AdminSettings.sales_disabled" || bad "нет поля в AdminSettings"
grep -q 'sales_disabled: "0",' "$A" \
  && ok "дефолт админки «0» — продажи работают" || bad "нет дефолта в AdminSettings"
F="$ROOT/src/components/admin/ShopSettingsForm.tsx"
grep -q 'sales_disabled: form.sales_disabled === "1" ? "1" : "0",' "$F" \
  && ok "payload сохранения витринной вкладки" || bad "нет sales_disabled в payload"
grep -q 'data-testid="toggle-sales-closed"' "$F" \
  && ok "блок-галочка toggle-sales-closed" || bad "нет блока toggle-sales-closed"
grep -q 'checked={form.sales_disabled === "1"}' "$F" \
  && ok "чекбокс связан с ключом sales_disabled" || bad "чекбокс не связан с ключом"
grep -q "sales_disabled: f.sales_disabled," "$F" \
  && ok "ключ в shopSnapshot (защита несохранённых правок)" || bad "нет ключа в shopSnapshot"

echo "── 7. Реестр текстов ──"
grep -q '{ key: "sales_closed_blob", label: "Блоб у кнопок «В корзину» (сезон закрыт)", def: "Продажи подарков закончились"' "$ROOT/src/lib/page-texts.ts" \
  && ok "текст блоба редактируется в «Текст на страницах»" || bad "нет sales_closed_blob в реестре"

echo "── 8. CSS ──"
C="$ROOT/src/app/globals.css"
grep -q "button.sales-off-btn:not(:disabled) {" "$C" && grep -q "filter: grayscale(1);" "$C" \
  && ok "погасшая кнопка: grayscale + приглушение + not-allowed (перебивает Task 155)" || bad "нет стилей .sales-off-btn"
grep -q "cursor: not-allowed;" "$C" \
  && ok "курсор «нельзя» у погасшей кнопки" || bad "нет cursor: not-allowed"
grep -q "pointer-events: none;" "$C" \
  && ok "блоб не мешает кликам (pointer-events: none)" || bad "блоб перехватывает клики"
grep -q "animation: sales-blob-pop" "$C" && grep -q "@keyframes sales-blob-pop" "$C" \
  && ok "анимация блоба: надулся из кнопки и растаял" || bad "нет анимации sales-blob-pop"
grep -q "transform-origin: bottom right;" "$C" \
  && ok "блоб растёт от кнопки (влево, не вылезает за карточку)" || bad "неверный transform-origin"
awk '/prefers-reduced-motion: reduce/{f=1} f && /\.sales-blob/{found=1} END{exit !found}' "$C" \
  && ok "reduced-motion: блоб без «надувания» (быстрый фейд)" || bad "нет reduced-motion варианта блоба"

echo "── 9. Регрессии Task 179 / 180 / 181 / 182 ──"
for T in task179-tests task180-tests task181-tests task182-tests; do
  if bash "scripts/$T.sh" >/tmp/t183-reg-$T.log 2>&1; then
    ok "регрессия $T: $(grep -c '  OK  ' /tmp/t183-reg-$T.log) проверок пройдено"
  else
    bad "регрессия $T сломана: $(grep -m2 'FAIL' /tmp/t183-reg-$T.log | tr '\n' ' ')"
  fi
done

echo ""
echo "ИТОГО: PASS=$PASS FAIL=$FAIL"
[ "$FAIL" -eq 0 ]
