"use client";

/* ============================================================
   Task 179: приветствие «С новым годом» за волной цвета — Sweep
   из Liquid Glass UI (https://liquidglass.onemorethink.dev/docs/sweep;
   файл библиотеки скопирован дословно в components/liquid-glass/
   glass-sweep.ts, MIT). Строго по документации: sweepPage({ at, from,
   colors, work, change }) — где волна приходит «from» стороны экрана,
   четыре цвета идут от глубокого к бледному (back of the wake → front),
   change выполняется ВНУТРИ view transition под flushSync, и если
   sweepPage вернул false (reduced motion, нет WebGL2/View Transitions,
   скрытая вкладка) — «turn the page yourself»: карточка просто
   показывается, как предписывают примеры документации.

   Когда таймер «До Нового года» досчитал до конца (наступила полночь
   1 января — isNewyearGreetingTime), ПЕРВАЯ загрузка главной в новой
   сессии вкладки показывает волну в тонах сайта: она собирается у
   верхнего края, пересекает экран, изгибая и размывая страницу, и за
   ней открывается стеклянная карточка «С новым {год} годом».
   Карточка задерживается на несколько секунд и уходит тем же
   движением, каким приходила (Task 180), оставляя главную как была.

   Правило показа — «каждый раз, как страницу первый раз загружают,
   но только после окончания таймера»:
   · только после полуночи 1 января, в окне 1–14 января
     (NY_GREETING_END_DAY — старый Новый год);
   · один раз на сессию вкладки (sessionStorage) — новый визит
     показывает приветствие снова;
   · если посетитель досидел на странице до самой полночи, таймер
     (NewYearCounter) диспатчит «ny-countdown-zero», и волна играет
     прямо в момент наступления года — тот же флаг сессии не даёт
     ей повториться при следующих загрузках вкладки.

   Дебаг: /?ny_sweep=preview — принудительный показ: без календарного
   окна и без записи флага (кнопка «Проверить эффект „С новым годом“»
   в админке: Настройки → Витрина → счётчик «До Нового года»).

   Task 181: на карточке — явная кнопка закрытия (тот же уход-зеркало,
   что и автоскрытие); подпись внизу — юридическое наименование
   «ООО Компания «Лакомка»» (как в футере и политике конфиденциальности).
   ============================================================ */

import { useEffect, useState } from "react";
import { flushSync, createPortal } from "react-dom";
import { sweepPage } from "@/components/liquid-glass/glass-sweep";
import {
  isNewyearGreetingTime,
  newyearGreetingText,
  newyearGreetingYear,
} from "@/lib/newyear";

/* Волна в тонах сайта: от глубокого синего к фирменному #0274BE,
   голубому гирлянды #4CC9F0 и почти белому следу (#E3F2FF).
   Порядок документации Sweep: deep, vivid, light, pale. */
const NY_SWEEP_COLORS = ["#054A80", "#0274BE", "#4CC9F0", "#E3F2FF"];

/* Сколько карточка держится на экране (мс) и как долго уходит после.
   Hold отсчитывается от постановки в DOM (change в начале view
   transition): волна собирается и пересекает экран ещё ~3,2 с
   (SWEEP.gather 1500 + run 1700), поэтому 7000 мс дают ~4,5 с
   чтения карточки ПОСЛЕ того, как волна ушла.
   Уход = самое длинное из анимаций «leaving» в globals.css
   (вуаль ny-sweep-fade 0.9s) — иначе корень снимется с DOM раньше,
   чем таяние закончится. */
const GREETING_HOLD_MS = 7000;
const GREETING_FADE_MS = 900;

type Phase = "idle" | "shown" | "leaving";

function sessionFlag(): string {
  return `ny_greeting_shown_${newyearGreetingYear()}`;
}

export function NewYearSweep() {
  const [phase, setPhase] = useState<Phase>("idle");
  const [text, setText] = useState("С новым годом");

  /* Волна играет один раз за монтирование (StrictMode dev-дубликат
     эффекта защищён playedRef: cleanup первого запуска отменяет его
     таймер, второй проходит тот же путь чисто). */
  useEffect(() => {
    const playedRef = { done: false };

    const play = () => {
      if (playedRef.done) return;
      playedRef.done = true;

      setText(newyearGreetingText());

      const preview =
        new URLSearchParams(window.location.search).get("ny_sweep") ===
        "preview";

      /* Флаг сессии: обычный показ — один раз на вкладку; preview
         ничего не пишет (проверять можно сколько угодно). */
      if (!preview) {
        try {
          sessionStorage.setItem(sessionFlag(), "1");
        } catch {
          /* приватный режим — покажем на каждой загрузке */
        }
      }

      /* Документация Sweep: у волны с краю экрана нет контрола, поэтому
         точку притяжения страницы (`at`) даём сами — середина верхней
         кромки; `work` готов сразу, вся красота — в `change`. */
      const played = sweepPage({
        at: { x: Math.round(window.innerWidth / 2), y: 0 },
        from: "top",
        colors: NY_SWEEP_COLORS,
        tune: { soft: 1.1, dusk: 0.04 },
        work: Promise.resolve(),
        change: () => flushSync(() => setPhase("shown")),
      });
      /* false — «turn the page yourself»: без WebGL2, View Transitions
         или при reduced-motion карточка показывается без волны. */
      if (!played) setPhase("shown");
    };

    /* Дебаг из админки: короткая пауза, чтобы hero успел отрисоваться */
    if (
      new URLSearchParams(window.location.search).get("ny_sweep") ===
      "preview"
    ) {
      const t = window.setTimeout(play, 500);
      return () => window.clearTimeout(t);
    }

    /* До полуночи 1 января волны нет; но если таймер досчитает до
       конца прямо на глазах (посетитель остался на странице), —
       волна сыграет в момент наступления года. */
    if (!isNewyearGreetingTime()) {
      const onCountdownZero = () => {
        if (isNewyearGreetingTime()) play();
      };
      window.addEventListener("ny-countdown-zero", onCountdownZero);
      return () =>
        window.removeEventListener("ny-countdown-zero", onCountdownZero);
    }

    /* Праздничное окно: первая загрузка в сессии — показываем */
    try {
      if (sessionStorage.getItem(sessionFlag()) === "1") return;
    } catch {
      /* приватный режим — покажем */
    }
    /* Пауза, чтобы страница дорисовалась (hero, картинки) и волна
       сняла уже живую картину, а не белый лист */
    const t = window.setTimeout(play, 1100);
    return () => window.clearTimeout(t);
  }, []);

  /* Карточка: задержалась — уходит; ушла — снята с DOM */
  useEffect(() => {
    if (phase === "shown") {
      const t = window.setTimeout(() => setPhase("leaving"), GREETING_HOLD_MS);
      return () => window.clearTimeout(t);
    }
    if (phase === "leaving") {
      const t = window.setTimeout(() => setPhase("idle"), GREETING_FADE_MS);
      return () => window.clearTimeout(t);
    }
  }, [phase]);

  if (phase === "idle") return null;

  /* Портал в body (Task 180): всплывашка смонтирована внутри контента
     главной и без портала заперта в stacking-контексте секции — шапка
     (z-40) и cookie-баннер (z-90) отрисовывались ПОВЕРХ вуали, и
     «непрозрачное» перекрытие не работало. Портал поднимает z-index
     9999 в корневой контекст — вуаль закрывает весь экран. */
  return createPortal(
    <div
      className={`ny-sweep-root${phase === "leaving" ? " ny-sweep-leaving" : ""}`}
      data-testid="ny-sweep-greeting"
      role="dialog"
      aria-label={text}
      onClick={() => setPhase("leaving")}
    >
      <div className="ny-sweep-card">
        {/* Task 181: явная кнопка закрытия — тот же плавный уход-зеркало,
            что и у автоскрытия/клика по вуали; stopPropagation, чтобы
            клик по кнопке не всплывал в клик по оверлею (эффект тот же,
            но семантика чище) */}
        <button
          type="button"
          className="ny-sweep-close"
          aria-label="Закрыть"
          data-testid="ny-sweep-close"
          onClick={(e) => {
            e.stopPropagation();
            setPhase("leaving");
          }}
        >
          <svg viewBox="0 0 24 24" aria-hidden focusable="false">
            <path d="M6 6l12 12M18 6L6 18" />
          </svg>
        </button>
        <span className="ny-sweep-flake" aria-hidden>
          ❄
        </span>
        <p className="ny-sweep-title">{text}</p>
        <p className="ny-sweep-brand">ООО Компания «Лакомка»</p>
      </div>
    </div>,
    document.body
  );
}
