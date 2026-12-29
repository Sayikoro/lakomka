#!/bin/bash
# Task 180 тесты: доработка приветствия «С новым годом» (Task 179):
# 1) прозрачность убрана — вуаль и карточка непрозрачны (hero не просвечивает);
# 2) уход всплывашки зеркалит приход — те же длительности/кривые,
#    карточка возвращается тем же путём, каким приходила;
# 3) GREETING_FADE_MS = самой длинной анимации ухода (вуаль 0.9s);
# 4) регрессия Task 179 (task179-tests.sh) не сломана.
set -u
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
PASS=0; FAIL=0
ok(){ PASS=$((PASS+1)); echo "  OK  $1"; }
bad(){ FAIL=$((FAIL+1)); echo "  FAIL $1"; }

echo "── 1. TypeScript / ESLint ──"
if npx tsc --noEmit >/tmp/t180-tsc.log 2>&1; then ok "tsc --noEmit чист"; else bad "tsc: $(tail -3 /tmp/t180-tsc.log)"; fi
if npx eslint src/components/home/NewYearSweep.tsx >/tmp/t180-eslint.log 2>&1; then
  ok "eslint NewYearSweep чист"; else bad "eslint: $(tail -3 /tmp/t180-eslint.log)"; fi

echo "── 2. Прозрачность убрана (globals.css) ──"
G="$ROOT/src/app/globals.css"
# Вуаль: в блоке .ny-sweep-root нет полупрозрачного белого слоя 0.38
sed -n '/^\.ny-sweep-root {/,/^}/p' "$G" > /tmp/t180-root.css
grep -q 'rgba(255, 255, 255, 0.38)' /tmp/t180-root.css && bad "вуаль всё ещё полупрозрачна (0.38)" \
  || ok "в вуали нет полупрозрачного белого слоя"
# Вуаль: непрозрачная подложка (hex-градиент без альфы) + свечение бренда
grep -q 'linear-gradient(180deg, #ffffff, #e9f4ff)' /tmp/t180-root.css \
  && ok "вуаль — непрозрачный градиент #ffffff→#e9f4ff" || bad "нет непрозрачной подложки вуали"
grep -q 'rgba(2, 116, 190, 0.14)' /tmp/t180-root.css \
  && ok "синее свечение бренда на подложке сохранено" || bad "нет свечения бренда"
# Карточка: в блоке .ny-sweep-card нет backdrop-filter, а ФОН — без альфы
# (rgba в border/box-shadow — это рамка и блик, не прозрачность фона)
sed -n '/^\.ny-sweep-card {/,/^}/p' "$G" > /tmp/t180-card.css
grep -q 'backdrop-filter' /tmp/t180-card.css && bad "карточка всё ещё на backdrop-стекле" \
  || ok "backdrop-filter у карточки убран"
awk '/background: linear-gradient/,/;/' /tmp/t180-card.css > /tmp/t180-cardbg.css
grep -qE 'rgba\(' /tmp/t180-cardbg.css && bad "фон карточки с rgba-альфой" \
  || ok "фон карточки без альфы"
grep -q '#f7fbff' /tmp/t180-cardbg.css && grep -q '#e3f2ff' /tmp/t180-cardbg.css \
  && ok "карточка — плотный градиент (#ffffff/#f7fbff/#e3f2ff)" || bad "градиент карточки неверный"

echo "── 3. Уход зеркалит приход (globals.css) ──"
# Вуаль на уходе: те же 0.9s ease-out, что у прихода (ny-sweep-veil)
grep -q 'animation: ny-sweep-fade 0.9s ease-out both' "$G" \
  && ok "вуаль уходит с теми же 0.9s ease-out, что наливалась" || bad "тайминг ухода вуали ≠ приходу"
# Карточка на уходе: та же кривая и длительность, что у card-in
grep -q 'animation: ny-sweep-card-out 0.85s cubic-bezier(0.22, 1, 0.36, 1) both' "$G" \
  && ok "карточка уходит с кривой/длительностью card-in (0.85s cubic-bezier)" \
  || bad "тайминг ухода карточки ≠ приходу"
# card-out — точное зеркало card-in (translateY(26px) scale(0.94), без «вверх»)
sed -n '/@keyframes ny-sweep-card-out/,/^}/p' "$G" > /tmp/t180-out.css
grep -q 'translateY(26px) scale(0.94)' /tmp/t180-out.css \
  && ok "card-out — зеркало card-in: вниз 26px, масштаб 0.94" || bad "card-out не зеркало card-in"
grep -q 'translateY(-14px)' /tmp/t180-out.css && bad "старый уход «вверх» остался" \
  || ok "старый уход «вверх и сжалась» убран"
# Приход не тронут: card-in — те же величины, что в Task 179
sed -n '/@keyframes ny-sweep-card-in/,/^}/p' "$G" > /tmp/t180-in.css
grep -q 'translateY(26px) scale(0.94)' /tmp/t180-in.css \
  && ok "card-in не тронут (эталон для зеркала)" || bad "card-in изменился — зеркало разъехалось"
# reduced-motion по-прежнему глушит и уход
grep -q '.ny-sweep-leaving .ny-sweep-card' "$G" \
  && ok "reduced-motion глушит и анимацию ухода" || bad "уход выпал из reduced-motion"

echo "── 4. Тайминги компонента (NewYearSweep.tsx) ──"
S="$ROOT/src/components/home/NewYearSweep.tsx"
grep -q 'const GREETING_FADE_MS = 900' "$S" \
  && ok "GREETING_FADE_MS = 900 (самая длинная анимация ухода — вуаль 0.9s)" \
  || bad "GREETING_FADE_MS ≠ 900 — корень снимется с DOM до конца таяния"
grep -q 'createPortal(' "$S" && grep -q 'document.body' "$S" \
  && ok "всплывашка через портал в body (шапка z-40 и cookie z-90 не пробивают вуаль)" \
  || bad "нет портала в body — fixed-вуаль заперта в stacking-контексте секции"

echo "── 5. Регрессия Task 179 ──"
if bash scripts/task179-tests.sh >/tmp/t180-t179.log 2>&1; then
  ok "task179-tests.sh зелёный ($(grep -o 'PASS=[0-9]*' /tmp/t180-t179.log | tail -1))"
else
  bad "task179-tests.sh сломан: $(grep 'FAIL' /tmp/t180-t179.log | head -3)"
fi

echo ""
echo "ИТОГО: PASS=$PASS FAIL=$FAIL"
[ "$FAIL" = "0" ]
