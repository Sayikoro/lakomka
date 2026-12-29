#!/bin/bash
# Task 181 тесты: доработка приветствия «С новым годом»:
# 1) на карточке — явная кнопка закрытия (тот же уход-зеркало прихода);
# 2) подпись внизу — юридическое наименование «ООО Компания «Лакомка»»
#    (как в футере/политике), без caps;
# 3) регрессии Task 180 и Task 179 не сломаны.
set -u
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
PASS=0; FAIL=0
ok(){ PASS=$((PASS+1)); echo "  OK  $1"; }
bad(){ FAIL=$((FAIL+1)); echo "  FAIL $1"; }

echo "── 1. TypeScript / ESLint ──"
if npx tsc --noEmit >/tmp/t181-tsc.log 2>&1; then ok "tsc --noEmit чист"; else bad "tsc: $(tail -3 /tmp/t181-tsc.log)"; fi
if npx eslint src/components/home/NewYearSweep.tsx >/tmp/t181-eslint.log 2>&1; then
  ok "eslint NewYearSweep чист"; else bad "eslint: $(tail -3 /tmp/t181-eslint.log)"; fi

echo "── 2. Кнопка закрытия (NewYearSweep.tsx) ──"
S="$ROOT/src/components/home/NewYearSweep.tsx"
grep -q 'data-testid="ny-sweep-close"' "$S" && ok "кнопка с тестовым идентификатором ny-sweep-close" || bad "нет testid кнопки"
grep -q 'aria-label="Закрыть"' "$S" && ok "aria-label «Закрыть» (доступность)" || bad "нет aria-label"
grep -q 'e.stopPropagation()' "$S" && ok "клик по кнопке не всплывает в клик по оверлею" || bad "нет stopPropagation"
grep -q 'className="ny-sweep-close"' "$S" && ok "кнопка — настоящая <button type=\"button\">" || bad "не button"
# Кнопка закрывает тем же уходом, что и автоскрытие
grep -q 'setPhase("leaving")' "$S" && ok "кнопка запускает тот же уход-зеркало (leaving)" || bad "нет ухода по кнопке"

echo "── 3. Подпись — юрлицо (NewYearSweep.tsx) ──"
grep -q '>ООО Компания «Лакомка»</p>' "$S" \
  && ok "подпись «ООО Компания «Лакомка»» (как в футере и политике)" || bad "текст юрлица не найден"

echo "── 4. Стили кнопки и подписи (globals.css) ──"
G="$ROOT/src/app/globals.css"
sed -n '/^\.ny-sweep-close {/,/^}/p' "$G" > /tmp/t181-close.css
grep -q 'border-radius: 50%' /tmp/t181-close.css && grep -q 'cursor: pointer' /tmp/t181-close.css \
  && ok "кнопка круглая, кликабельная" || bad "стили .ny-sweep-close неполные"
grep -q 'top: 16px' /tmp/t181-close.css && grep -q 'right: 16px' /tmp/t181-close.css \
  && ok "кнопка в углу карточки" || bad "кнопка не в углу"
grep -q 'text-transform: uppercase' "$G" && sed -n '/^\.ny-sweep-brand {/,/^}/p' "$G" | grep -q 'text-transform: uppercase' \
  && bad "подпись всё ещё caps" || ok "юрлицо без caps"
sed -n '/^\.ny-sweep-brand {/,/^}/p' "$G" | grep -q 'letter-spacing: 0.06em' \
  && ok "трекинг подписи ужат под длинную строку" || bad "трекинг подписи не ajusted"
grep -q '.ny-sweep-close:focus-visible' "$G" \
  && ok "видимый фокус для клавиатуры" || bad "нет focus-visible"

echo "── 5. Регрессии Task 180 / Task 179 ──"
if bash scripts/task180-tests.sh >/tmp/t181-t180.log 2>&1; then
  ok "task180-tests зелёный ($(grep -o 'PASS=[0-9]*' /tmp/t181-t180.log | tail -1))"
else
  bad "task180-tests сломан: $(grep FAIL /tmp/t181-t180.log | head -3)"
fi
if bash scripts/task179-tests.sh >/tmp/t181-t179.log 2>&1; then
  ok "task179-tests зелёный ($(grep -o 'PASS=[0-9]*' /tmp/t181-t179.log | tail -1))"
else
  bad "task179-tests сломан: $(grep FAIL /tmp/t181-t179.log | head -3)"
fi

echo ""
echo "ИТОГО: PASS=$PASS FAIL=$FAIL"
[ "$FAIL" = "0" ]
