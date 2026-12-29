#!/bin/bash
# Task 182 тесты: карточка «С новым годом» уходит тем же эффектом Sweep:
# 1) волна прихода и ухода — один вызов sweepTurn (те же at/from/colors/tune);
# 2) все выходы (авто-hold, кнопка закрытия, клик по вуали) идут через dismiss:
#    change снимает карточку с DOM внутри view transition (flushSync → idle);
# 3) fallback «turn the page yourself»: без волны — CSS-зеркало Task 180;
# 4) защита от повторного запуска ухода (exitingRef);
# 5) dom-snapshot: градиентный текст (background-clip: text) рисуется своим
#    фоном — иначе заголовок исчезал бы в снимке уходящей волны;
# 6) регрессии Task 181 / 180 / 179 не сломаны.
set -u
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
PASS=0; FAIL=0
ok(){ PASS=$((PASS+1)); echo "  OK  $1"; }
bad(){ FAIL=$((FAIL+1)); echo "  FAIL $1"; }

echo "── 1. TypeScript / ESLint ──"
if npx tsc --noEmit >/tmp/t182-tsc.log 2>&1; then ok "tsc --noEmit чист"; else bad "tsc: $(tail -3 /tmp/t182-tsc.log)"; fi
if npx eslint src/components/home/NewYearSweep.tsx src/components/liquid-glass/dom-snapshot.ts >/tmp/t182-eslint.log 2>&1; then
  ok "eslint NewYearSweep + dom-snapshot чист"; else bad "eslint: $(tail -3 /tmp/t182-eslint.log)"; fi

echo "── 2. Одна волна на приход и уход (NewYearSweep.tsx) ──"
S="$ROOT/src/components/home/NewYearSweep.tsx"
grep -q 'function sweepTurn(change: () => unknown): boolean' "$S" \
  && ok "общая обёртка sweepTurn — волна прихода и ухода одна" || bad "нет sweepTurn"
grep -q 'sweepTurn(() => flushSync(() => setPhase("shown")))' "$S" \
  && ok "показ: карточка ставится в DOM внутри view transition" || bad "показ не через sweepTurn"
grep -q 'sweepTurn(() => flushSync(() => setPhase("idle")))' "$S" \
  && ok "уход: карточка снимается с DOM внутри view transition (гребень уносит)" || bad "уход не через sweepTurn"
grep -q 'from: "top"' "$S" && grep -q 'colors: NY_SWEEP_COLORS' "$S" \
  && ok "уходящая волна с теми же параметрами (from: top, фирменные цвета)" || bad "параметры волны изменились"

echo "── 3. Все выходы через dismiss + fallback ──"
grep -q 'const dismiss = useCallback' "$S" \
  && ok "dismiss — стабильный колбэк" || bad "dismiss не useCallback"
grep -q 'window.setTimeout(() => dismiss(), GREETING_HOLD_MS)' "$S" \
  && ok "автоскрытие по hold-таймеру уходит волной" || bad "hold-таймер не через dismiss"
grep -q 'onClick={dismiss}' "$S" \
  && ok "клик по вуали уходит волной" || bad "вуаль не через dismiss"
grep -q 'dismiss();' "$S" \
  && ok "кнопка закрытия уходит волной" || bad "кнопка не через dismiss"
grep -q 'if (exitingRef.current) return;' "$S" \
  && ok "повторный триггер ухода во время волны подавлен (exitingRef)" || bad "нет защиты от повторного ухода"
grep -q 'if (!played) setPhase("leaving")' "$S" \
  && ok "fallback «turn the page yourself»: без волны — CSS-зеркало (Task 180)" || bad "нет fallback"
grep -q 'const GREETING_FADE_MS = 900' "$S" \
  && ok "GREETING_FADE_MS = 900 (запасное таяние не обрывается)" || bad "GREETING_FADE_MS ≠ 900"
grep -q 'Task 182' "$S" \
  && ok "комментарий Task 182 в компоненте" || bad "нет комментария Task 182"

echo "── 4. dom-snapshot: градиентный текст в снимке волны ──"
D="$ROOT/src/components/liquid-glass/dom-snapshot.ts"
grep -q "Task 182 (локальное дополнение)" "$D" \
  && ok "дополнение помечено как локальное (Task 182)" || bad "патч не помечен"
grep -q "backgroundClip.split(',')\[0\]" "$D" \
  && ok "background-clip: text распознаётся (первый слой)" || bad "нет распознавания clip: text"
grep -q 'fillGradient(paperCtx, gradient, w, h)' "$D" \
  && ok "буквам достаётся их градиент (fillGradient по box элемента)" || bad "нет градиентной заливки текста"
grep -q 'pattern.setTransform(new DOMMatrix' "$D" \
  && ok "паттерн перенесён на место элемента (без сдвига букв)" || bad "паттерн без переноса"

echo "── 5. CSS-зеркало запасного пути цело (globals.css) ──"
G="$ROOT/src/app/globals.css"
grep -q '.ny-sweep-leaving' "$G" && grep -q 'ny-sweep-card-out' "$G" \
  && ok "классы ny-sweep-leaving/ny-sweep-card-out остались (запасной путь)" || bad "CSS ухода пропал"

echo "── 6. Регрессии Task 181 / Task 180 / Task 179 ──"
bash scripts/task181-tests.sh >/tmp/t182-t181.log 2>&1 \
  && ok "task181-tests зелёный ($(grep -o 'PASS=[0-9]*' /tmp/t182-t181.log | tail -1))" \
  || bad "task181-tests: $(grep FAIL /tmp/t182-t181.log | head -3)"
bash scripts/task180-tests.sh >/tmp/t182-t180.log 2>&1 \
  && ok "task180-tests зелёный ($(grep -o 'PASS=[0-9]*' /tmp/t182-t180.log | tail -1))" \
  || bad "task180-tests: $(grep FAIL /tmp/t182-t180.log | head -3)"
bash scripts/task179-tests.sh >/tmp/t182-t179.log 2>&1 \
  && ok "task179-tests зелёный ($(grep -o 'PASS=[0-9]*' /tmp/t182-t179.log | tail -1))" \
  || bad "task179-tests: $(grep FAIL /tmp/t182-t179.log | head -3)"

echo ""
echo "ИТОГО: PASS=$PASS FAIL=$FAIL"
[ "$FAIL" = "0" ]
