"use client";

/* ============================================================
 * Task 177: адаптеры контролов админки для двойного оформления.
 *
 * Требование владельца: «если кнопка стеклянная — то везде должны
 * быть стеклянные интерфейсы». В оформлении «Стекло» КАЖДЫЙ контрол
 * админки рисуется компонентами liquid-glass (кнопки, поля, селекты,
 * чекбоксы, табы — по докам библиотеки: «Glass on the controls»);
 * в «Классике» адаптеры рисуют прежние нативные контролы без
 * изменений разметки и поведения на местах вызова.
 *
 * Правила библиотеки соблюдены: файлы liquid-glass не правятся,
 * кастомизация — только пропами и классами; панели — своя разметка
 * (docs/layout.md), стеклом становятся именно контролы.
 *
 * API адаптеров повторяет нативный (value/onChange с событием,
 * className), поэтому замена в разделах механическая:
 *   <button className="...">…</button>  → <AButton variant="…">…</AButton>
 *   <input  className={inputCls}/>      → <AInput/>
 *   <select>…<option/></select>         → <ASelect>…<option/></ASelect>
 *   <input type="checkbox"/>            → <ACheckbox/>
 * ============================================================ */

import type {
  ButtonHTMLAttributes,
  InputHTMLAttributes,
  ReactNode,
  SelectHTMLAttributes,
  TextareaHTMLAttributes,
} from "react";
import { Children, cloneElement, isValidElement } from "react";
import { GlassButton } from "@/components/liquid-glass/glass-button";
import { GlassInput } from "@/components/liquid-glass/glass-input";
import { GlassSelect } from "@/components/liquid-glass/glass-select";
import { GlassTabs } from "@/components/liquid-glass/glass-tabs";
import { Checkbox } from "@/components/liquid-glass/controls/Checkbox";
import { useAdminUi } from "./AdminUiTheme";
import { inputCls } from "./settings-shared";

/* Брендовый цвет админки для «включённых» состояний контролов
 * (чекбокс, свитч): hex, не CSS-переменная — так требует
 * библиотека (цвет читается движком). */
const BRAND = "#0274BE";

/* ============================================================
 * AButton — кнопка.
 *
 * variant: primary (действие формы), secondary (рядовая),
 *          danger (удаление/отключение), ghost (иконка/тихое).
 * size:    sm — в строках таблиц и панелях инструментов (32 px),
 *          md — обычная форма (40 px), lg — рядом с GlassSelect,
 *          который всегда 48 px (правило «one height per row»).
 * asChild: стекло кладётся на единственный дочерний элемент
 *          (ссылка/Link) — в «Классике» ребёнок рисуется как был.
 * ============================================================ */

export type AButtonVariant = "primary" | "secondary" | "danger" | "ghost";
export type AButtonSize = "sm" | "md" | "lg";

type AButtonProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, "className"> & {
  variant?: AButtonVariant;
  size?: AButtonSize;
  className?: string;
  asChild?: boolean;
};

/* Классика — прежние наборы классов (цвета/рамки/шрифты не менялись).
 * disabled:cursor-not-allowed — общий поведенческий паритет со стеклом
 * (GlassButton несёт его всегда; Task 155 следит за курсором). */
const BTN_CLASSIC: Record<AButtonVariant, Record<AButtonSize, string>> = {
  primary: {
    sm: "rounded-lg bg-[var(--color-primary)] px-2.5 py-1.5 text-sm font-medium text-white hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50",
    md: "rounded-lg bg-[var(--color-primary)] px-3 py-2 text-sm font-medium text-white hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50",
    lg: "rounded-[var(--radius-btn)] bg-[var(--color-primary)] px-4 py-2.5 text-sm font-medium text-white hover:bg-[var(--color-primary-hover)] disabled:cursor-not-allowed disabled:opacity-50",
  },
  secondary: {
    sm: "rounded-lg border border-[var(--color-border)] px-2.5 py-1.5 text-sm text-[var(--color-heading)] transition-colors hover:border-[var(--color-primary)] disabled:cursor-not-allowed disabled:opacity-50",
    md: "rounded-lg border border-[var(--color-border)] px-3 py-2 text-sm text-[var(--color-heading)] transition-colors hover:border-[var(--color-primary)] disabled:cursor-not-allowed disabled:opacity-50",
    lg: "rounded-lg border border-[var(--color-border)] px-4 py-2.5 text-sm text-[var(--color-heading)] transition-colors hover:border-[var(--color-primary)] disabled:cursor-not-allowed disabled:opacity-50",
  },
  danger: {
    sm: "rounded-lg border border-red-200 px-2.5 py-1.5 text-sm text-red-600 hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-50",
    md: "rounded-lg border border-red-200 px-3 py-2 text-sm text-red-600 hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-50",
    lg: "rounded-lg border border-red-200 px-4 py-2.5 text-sm text-red-600 hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-50",
  },
  ghost: {
    sm: "rounded-lg p-1.5 text-[var(--color-heading)] transition-colors hover:bg-[var(--color-bg-soft)] disabled:cursor-not-allowed disabled:opacity-50",
    md: "rounded-lg p-2 text-[var(--color-heading)] transition-colors hover:bg-[var(--color-bg-soft)] disabled:cursor-not-allowed disabled:opacity-50",
    lg: "rounded-lg p-2.5 text-[var(--color-heading)] transition-colors hover:bg-[var(--color-bg-soft)] disabled:cursor-not-allowed disabled:opacity-50",
  },
};

/* Стекло: цветное действие — тонированное стекло с классом фона
 * (docs/button.md: «tinted glass takes the button's own background
 * class»), рядовое — прозрачное стекло, гнущее подложку. */
const BTN_GLASS: Record<AButtonVariant, { material: "clear" | "tinted"; className?: string }> = {
  primary: { material: "tinted", className: "bg-[var(--color-primary)] text-white" },
  danger: { material: "tinted", className: "bg-red-600 text-white" },
  secondary: { material: "clear" },
  ghost: { material: "clear", className: undefined },
};

export function AButton({
  variant = "secondary",
  size = "md",
  className,
  asChild,
  children,
  ...rest
}: AButtonProps) {
  const { uiTheme } = useAdminUi();

  if (asChild) {
    /* Стекло на собственном элементе (Link/a); классика — как было.
     * В стекле у ребёнка снимаются px-/py-/p-/h- классы: размеры
     * даёт сам GlassButton (docs/layout.md — «one size per row,
     * никогда не задавать высоту руками»), иначе слияние классов
     * (cloneElement в GlassButton) даёт недетерминированного
     * победителя по порядку CSS. Остальное (цвета, gap, rounded,
     * w-full, text-*) остаётся на ребёнке — фон ребёнка и есть
     * цвет тонированного стекла (например, активный пункт меню). */
    if (uiTheme === "glass") {
      const child = children as React.ReactElement<{ className?: string }>;
      const stripped = child.props.className?.replace(
        /(^|\s)[pht][rlxytb]?-[\w./\[\]#%-]+/g,
        "$1",
      );
      const g = BTN_GLASS[variant];
      return (
        <GlassButton asChild size={size} material={g.material} className={className}>
          {cloneElement(child, {
            className: stripped ?? "",
          })}
        </GlassButton>
      );
    }
    return <>{children}</>;
  }

  if (uiTheme === "glass") {
    const g = BTN_GLASS[variant];
    return (
      <GlassButton
        material={g.material}
        size={size}
        className={g.className ? `${g.className}${className ? ` ${className}` : ""}` : className}
        {...(rest as React.ComponentProps<typeof GlassButton>)}
      >
        {children}
      </GlassButton>
    );
  }

  return (
    <button className={`${BTN_CLASSIC[variant][size]}${className ? ` ${className}` : ""}`} {...rest}>
      {children}
    </button>
  );
}

/* ============================================================
 * AInput — текстовое поле (text/search/email/password/number/url/
 * tel/date). Файлы, цвет, диапазоны стеклом не становятся
 * (библиотека их не делает) — рисуются нативными с прежним классом.
 *
 * className — на стекло/поле (ширина, поля, позиционирование);
 * inputClassName — доп. классы на внутренний <input> (только
 * стекло; в классике подмешиваются туда же).
 * compact — поле в строке таблицы/панели (32 px); tall — в одном
 * ряду с GlassSelect/GlassSearch (48 px, «one height per row»).
 * ============================================================ */

const FILE_LIKE = new Set(["file", "color", "range", "checkbox", "radio", "submit", "reset", "button", "image"]);

/* onChange остаётся нативным по форме (e.target.value), но при
 * стеклянном рендере вызывается адаптером с минимальным событием
 * {target:{value}} — вызовы вида
 * onChange={(e) => setField("x", e.target.value)} не переписываются. */
type AInputChange = (e: { target: { value: string } }) => void;

type AInputProps = Omit<InputHTMLAttributes<HTMLInputElement>, "className" | "size" | "onChange"> & {
  className?: string;
  inputClassName?: string;
  compact?: boolean;
  tall?: boolean;
  onChange?: AInputChange;
};

export function AInput({ className, inputClassName, compact, tall, value, defaultValue, onChange, ...rest }: AInputProps) {
  const { uiTheme } = useAdminUi();
  const type = (rest as { type?: string }).type;

  /* Файловые и прочие не-текстовые поля — нативные в обоих оформлениях */
  if (type && FILE_LIKE.has(type)) {
    return <input className={`${inputCls}${className ? ` ${className}` : ""}`} value={value} defaultValue={defaultValue} onChange={onChange} {...rest} />;
  }

  if (uiTheme === "glass") {
    /* Управляемое поле по паттерну UI SDK: value + onValueChange.
     * Нативный onChange внутрь GlassInput пробрасывать НЕЛЬЗЯ —
     * он срабатывает вместе с внутренним контроллером и значение
     * задваивается (проверено на форме входа). Мостим в нативную
     * форму события, чтобы вызовы вида
     * onChange={(e) => setField("x", e.target.value)} не переписывать. */
    return (
      <GlassInput
        size={tall ? "lg" : compact ? "sm" : "md"}
        clearable={false}
        className={className}
        inputClassName={inputClassName}
        value={value === undefined ? undefined : String(value)}
        defaultValue={defaultValue === undefined ? undefined : String(defaultValue)}
        onValueChange={(next) => onChange?.({ target: { value: next } })}
        {...(rest as React.ComponentProps<typeof GlassInput>)}
      />
    );
  }
  return (
    <input
      className={`${inputCls}${inputClassName ? ` ${inputClassName}` : ""}${className ? ` ${className}` : ""}`}
      value={value}
      defaultValue={defaultValue}
      onChange={onChange}
      {...rest}
    />
  );
}

/* ============================================================
 * ATextarea — многострочное поле. Библиотека поля-стекла на
 * несколько строк не делает (docs/input.md: «Not for long text
 * over several lines: a textarea»), поэтому разметка прежняя в
 * обоих оформлениях; стеклянный тон полю даёт CSS-скин
 * html[data-admin-ui="glass"] (globals.css).
 * ============================================================ */

export type ATextareaProps = TextareaHTMLAttributes<HTMLTextAreaElement>;

export function ATextarea({ className, rows, ...rest }: ATextareaProps) {
  return (
    <textarea
      rows={rows ?? 3}
      className={`${inputCls}${className ? ` ${className}` : ""}`}
      {...rest}
    />
  );
}

/* ============================================================
 * ASelect — выпадающий список. Стекло: GlassSelect — список
 * растягивается из кнопки «жидкой шеей» (docs/select.md).
 * Дети <option> транслируются в options; пустое значение ""
 * (вариант «Все …») мапится в null выбранного значения стекла и
 * обратно, onChange сохраняет нативную форму события, так что
 * вызовы вида onChange={(e) => setField("x", e.target.value)}
 * не переписываются.
 * ============================================================ */

type ASelectProps = Omit<SelectHTMLAttributes<HTMLSelectElement>, "onChange" | "className" | "children"> & {
  className?: string;
  children?: ReactNode;
  onChange?: (e: { target: { value: string } }) => void;
};

interface AgOption {
  value: string;
  label: ReactNode;
  disabled?: boolean;
}

function optionsFromChildren(children: ReactNode): { options: AgOption[]; placeholder?: string } {
  const options: AgOption[] = [];
  let placeholder: string | undefined;
  Children.forEach(children, (child) => {
    if (isValidElement(child) && child.type === "option") {
      const p = child.props as { value?: string | number; disabled?: boolean; children?: ReactNode; label?: string };
      /* Строковые значения: GlassSelect сравнивает value опций со своим
       * value строго по ===, числовые value={0} в option не подсветились бы. */
      const value = p.value !== undefined ? String(p.value) : typeof p.children === "string" ? p.children : "";
      const label = p.label ?? p.children ?? "";
      if (value === "") placeholder = typeof label === "string" ? label : String(label);
      options.push({ value, label, disabled: p.disabled });
    }
  });
  return { options, placeholder };
}

export function ASelect({ className, children, value, defaultValue, onChange, disabled, name, ...rest }: ASelectProps) {
  const { uiTheme } = useAdminUi();
  const { options, placeholder } = optionsFromChildren(children);
  const multiple = (rest as { multiple?: boolean }).multiple;
  const strValue = value === null || value === undefined ? undefined : String(value);
  const strDefault = defaultValue === undefined || defaultValue === null ? undefined : String(defaultValue);
  const ariaLabel = (rest as { "aria-label"?: string })["aria-label"];

  if (uiTheme === "glass" && !multiple && options.length > 0) {
    return (
      <div className={className}>
        <GlassSelect
          className={`w-full ag-select${ariaLabel ? " ag-select-aria" : ""}`}
          /* aria-label адаптера не потерять: GlassSelect не принимает
           * посторонних пропов — подпись отдаём его собственному label
           * и прячем визуально (CSS .ag-select-aria), для скринридеров
           * он остаётся связанным с кнопкой списка. */
          label={ariaLabel ?? ""}
          options={options}
          value={strValue === undefined ? undefined : strValue === "" ? null : strValue}
          defaultValue={strDefault === undefined ? undefined : strDefault === "" ? null : strDefault}
          onValueChange={(next) => onChange?.({ target: { value: next ?? "" } })}
          placeholder={placeholder ?? "Выберите…"}
          disabled={disabled}
          name={name}
        />
      </div>
    );
  }

  return (
    <select
      className={`${inputCls}${className ? ` ${className}` : ""}`}
      value={value}
      defaultValue={defaultValue}
      onChange={(e) => onChange?.({ target: { value: e.target.value } })}
      disabled={disabled}
      name={name}
      {...rest}
    >
      {children}
    </select>
  );
}

/* ============================================================
 * ACheckbox — флажок. Стекло: Checkbox из controls библиотеки
 * («Always glass: the mark draws itself beneath a clear cap»);
 * цвет включённого — бренд админки; тема берётся из контекста
 * (контрол сам видит только [data-theme]/.dark — их в админке
 * нет, есть data-admin-theme на <html>).
 * onChange сохраняет нативную форму события ({target:{checked}}).
 * ============================================================ */

type ACheckboxProps = Omit<InputHTMLAttributes<HTMLInputElement>, "onChange" | "className" | "type"> & {
  className?: string;
  onChange?: (e: { target: { checked: boolean } }) => void;
};

export function ACheckbox({ className, checked, onChange, disabled, name }: ACheckboxProps) {
  const { uiTheme, dark } = useAdminUi();

  if (uiTheme === "glass") {
    return (
      <span className={`inline-flex items-center ${className ?? ""}`}>
        <Checkbox
          label=""
          checked={checked ?? false}
          onChange={(next) => onChange?.({ target: { checked: next } })}
          disabled={disabled}
          name={name}
          theme={dark ? "dark" : "light"}
          color={BRAND}
        />
      </span>
    );
  }
  return (
    <input
      type="checkbox"
      className={className}
      checked={checked}
      onChange={(e) => onChange?.({ target: { checked: e.target.checked } })}
      disabled={disabled}
      name={name}
    />
  );
}

/* ============================================================
 * ATabs — вкладки-таблетки. Стекло: GlassTabs — выбор едет
 * увеличительной линзой (docs/tabs.md). Классика — прежние
 * таблетки-кнопки.
 * ============================================================ */

export interface ATabOption {
  value: string;
  label: string;
}

type ATabsProps = {
  tabs: ATabOption[];
  value: string;
  onChange: (value: string) => void;
  "aria-label": string;
  size?: "sm" | "md";
  className?: string;
};

const TABS_CLASSIC_BASE =
  "rounded-full px-5 py-2 text-sm font-medium transition";

export function ATabs({ tabs, value, onChange, "aria-label": ariaLabel, size = "md", className }: ATabsProps) {
  const { uiTheme } = useAdminUi();

  if (uiTheme === "glass") {
    return (
      <div className={className}>
        <GlassTabs
          aria-label={ariaLabel}
          size={size}
          value={value}
          onValueChange={(v) => onChange(v as string)}
          options={tabs.map((t) => ({ value: t.value, label: t.label }))}
        />
      </div>
    );
  }
  return (
    <div className={`flex flex-wrap gap-2 ${className ?? ""}`} role="tablist" aria-label={ariaLabel}>
      {tabs.map((t) => {
        const active = t.value === value;
        return (
          <button
            key={t.value}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(t.value)}
            className={
              TABS_CLASSIC_BASE +
              " " +
              (active
                ? "bg-[var(--color-primary)] text-white shadow"
                : "border border-[var(--color-border)] bg-[var(--color-card)] text-[var(--color-heading)] hover:border-[var(--color-primary)] hover:text-[var(--color-primary)]")
            }
          >
            {t.label}
          </button>
        );
      })}
    </div>
  );
}
