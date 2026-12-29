#!/bin/bash
# Task 179 тесты: приветствие «С новым годом» за волной цвета (Sweep из
# Liquid Glass UI) — показывается при первой загрузке главной в новой
# сессии, но ТОЛЬКО после окончания таймера (1–14 января); дебаг — кнопка
# «Проверить эффект „С новым годом“» в Настройках → Витрина.
# 1) tsc / eslint;
# 2) newyear.ts: праздничное окно + год приветствия;
# 3) NewYearSweep.tsx: строго по документации Sweep (at/from/colors/work/
#    change, flushSync, fallback «turn the page yourself»), sessionStorage,
#    preview-режим, событие полночи;
# 4) NewYearCounter.tsx: диспатч ny-countdown-zero в момент перехода через ноль;
# 5) главная: компонент смонтирован;
# 6) админка: кнопка проверки с тестовым идентификатором;
# 7) globals.css: стили карточки/вуали/анимаций + reduced-motion.
set -u
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
PASS=0; FAIL=0
ok(){ PASS=$((PASS+1)); echo "  OK  $1"; }
bad(){ FAIL=$((FAIL+1)); echo "  FAIL $1"; }

echo "── 1. TypeScript / ESLint ──"
if npx tsc --noEmit >/tmp/t179-tsc.log 2>&1; then ok "tsc --noEmit чист"; else bad "tsc: $(tail -3 /tmp/t179-tsc.log)"; fi
if npx eslint src/components/home/NewYearSweep.tsx src/components/home/NewYearCounter.tsx \
  "src/app/(shop)/page.tsx" src/components/admin/ShopSettingsForm.tsx src/lib/newyear.ts \
  >/tmp/t179-eslint.log 2>&1; then
  ok "eslint изменённых файлов чист"; else bad "eslint: $(tail -3 /tmp/t179-eslint.log)"; fi

echo "── 2. newyear.ts: окно праздника и год приветствия ──"
L="$ROOT/src/lib/newyear.ts"
grep -q 'NY_GREETING_END_DAY = 14' "$L" && ok "окно 1–14 января (старый Новый год)" || bad "нет NY_GREETING_END_DAY"
grep -q 'now.getMonth() === 0 && now.getDate() <= NY_GREETING_END_DAY' "$L" \
  && ok "праздник только ПОСЛЕ полуночи 1 января (таймер досчитал до конца)" || bad "условие окна неверное"
grep -q 'return now.getFullYear()' "$L" && grep -q 'newyearMidnight(now).getFullYear()' "$L" \
  && ok "год приветствия: январь — наступивший, до НГ — год окончания таймера" || bad "newyearGreetingYear неверен"

echo "── 3. NewYearSweep.tsx: Sweep по документации ──"
S="$ROOT/src/components/home/NewYearSweep.tsx"
grep -q 'sweepPage(' "$S" && ok "sweepPage вызывается" || bad "нет sweepPage"
grep -q 'from: "top"' "$S" && ok "волна приходит сверху (from: top)" || bad "нет from: top"
grep -q 'colors: NY_SWEEP_COLORS' "$S" && grep -q '#0274BE' "$S" \
  && ok "волна в тонах сайта (фирменный #0274BE)" || bad "цвета волны не фирменные"
grep -q 'flushSync(() => setPhase("shown"))' "$S" \
  && ok "change внутри view transition — flushSync (доки Sweep)" || bad "нет flushSync в change"
grep -q 'if (!played) setPhase("shown")' "$S" \
  && ok "fallback «turn the page yourself» при false (reduced-motion/без WebGL2)" || bad "нет fallback"
grep -q 'sessionStorage.setItem(sessionFlag()' "$S" && grep -q 'sessionStorage.getItem(sessionFlag()) === "1"' "$S" \
  && ok "показ один раз на сессию вкладки (sessionStorage)" || bad "нет sessionStorage-флага"
grep -q 'ny_sweep=preview' "$S" \
  && ok "дебаг-режим ?ny_sweep=preview не пишет флаг" || bad "нет preview-режима"
grep -q 'ny-countdown-zero' "$S" \
  && ok "волна играет и при live-переходе через полночь (ny-countdown-zero)" || bad "нет слушателя полночи"
grep -q 'isNewyearGreetingTime()' "$S" \
  && ok "обычный показ только в праздничном окне" || bad "окно не проверяется"
grep -q 'data-testid="ny-sweep-greeting"' "$S" \
  && ok "карточка с тестовым идентификатором" || bad "нет testid карточки"

echo "── 4. NewYearCounter.tsx: момент «досчитал до конца» ──"
C="$ROOT/src/components/home/NewYearCounter.tsx"
grep -q 'ny-countdown-zero' "$C" && grep -q 'wasCounting && isZero' "$C" \
  && ok "таймер диспатчит событие в момент обнуления всех частей" || bad "нет события полночи в таймере"
grep -q 'prevPartsRef' "$C" && ok "сравнение с прошлой секундой через ref (без StrictMode-дублей)" || bad "нет ref прошлых значений"

echo "── 5. Главная: компонент смонтирован ──"
P="$ROOT/src/app/(shop)/page.tsx"
grep -q 'import { NewYearSweep } from "@/components/home/NewYearSweep"' "$P" \
  && ok "NewYearSweep импортирован на главной" || bad "нет импорта"
grep -q '<NewYearSweep />' "$P" && ok "NewYearSweep смонтирован рядом со счётчиком" || bad "нет монтирования"

echo "── 6. Админка: кнопка проверки эффекта ──"
A="$ROOT/src/components/admin/ShopSettingsForm.tsx"
grep -q 'data-testid="ny-sweep-preview"' "$A" \
  && ok "кнопка «Проверить эффект „С новым годом“» с тестовым идентификатором" || bad "нет ny-sweep-preview"
grep -q 'window.open("/?ny_sweep=preview", "_blank", "noopener")' "$A" \
  && ok "кнопка открывает главную с preview-параметром" || bad "нет window.open preview"

echo "── 7. globals.css: стили приветствия ──"
G="$ROOT/src/app/globals.css"
for cls in ".ny-sweep-root" ".ny-sweep-card" ".ny-sweep-title" "ny-sweep-card-in" "ny-sweep-card-out"; do
  grep -q "$cls" "$G" && ok "стиль $cls" || bad "нет стиля $cls"
done
grep -q 'prefers-reduced-motion: reduce' "$G" && grep -q 'ny-sweep-flake' "$G" \
  && ok "анимации отключаются при reduced-motion" || bad "нет reduced-motion"

echo ""
echo "ИТОГО: PASS=$PASS FAIL=$FAIL"
[ "$FAIL" = "0" ]
