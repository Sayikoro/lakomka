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
import { GlassButtonGroup, GlassButtonGroupItem, GlassButtonGroupSeparator, type GlassButtonGroupItemProps } from "@/components/liquid-glass/glass-button-group";
import { Switch } from "@/components/liquid-glass/controls/Switch";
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

/* ============================================================
 * ASwitch — переключатель вкл/выкл (Task 178, docs/switch).
 *
 * Стекло: Switch из controls библиотеки — «knob swells into a clear
 * lens while it crosses the track» (WebGL2, prужинка, overscroll);
 * цвет трека во включённом состоянии — бренд админки (hex, не
 * CSS-переменная — требование библиотеки), тема — из контекста.
 * Подпись и описание рисуются адаптером стилями админки (подпись
 * библиотеки красится dark:-вариантом, который в админке не
 * срабатывает — тёмная тема админки это data-admin-theme, не .dark).
 *
 * Мост совместимости (только стекло): прозрачный нативный input
 * поверх контрола с data-testid. e2e-скрипты (task121/task175)
 * кликают по [data-testid="notify-admin-toggle"] — JS-клик и
 * Playwright-клик попадают в input, change синхронизируется со
 * стеклянным контролом через useSyncedState (пружинка доезжает).
 * tabIndex=-1 и aria-hidden: для клавиатуры и скринридера контролом
 * остаётся стеклянная кнопка role="switch" (её имя даёт обёртка).
 *
 * Классика — прежний чекбокс с accent-цветом и той же разметкой
 * подписи; на местах вызова ничего не переписывается.
 * ============================================================ */

export type ASwitchProps = {
  checked?: boolean;
  onChange?: (e: { target: { checked: boolean } }) => void;
  label?: string;
  description?: string;
  disabled?: boolean;
  name?: string;
  /** Высота трека: 22/28/36 px (docs/switch: size). */
  size?: "sm" | "md" | "lg";
  /** data-testid нативного input-моста (для e2e). */
  testid?: string;
  /** data-testid обёртки-подписи (для e2e). */
  labelTestId?: string;
  className?: string;
};

export function ASwitch({
  checked = false,
  onChange,
  label = "",
  description,
  disabled,
  name,
  size = "md",
  testid,
  labelTestId,
  className,
}: ASwitchProps) {
  const { uiTheme, dark } = useAdminUi();
  const emit = (next: boolean) => onChange?.({ target: { checked: next } });

  if (uiTheme === "glass") {
    return (
      <span
        data-testid={labelTestId}
        className={`relative inline-flex w-full items-center gap-3 ${className ?? ""}`}
      >
        <Switch
          label=""
          checked={checked}
          onChange={emit}
          disabled={disabled}
          name={name}
          size={size}
          theme={dark ? "dark" : "light"}
          color={BRAND}
        />
        <span className="flex flex-col justify-center text-sm">
          <span className="font-medium text-[var(--color-heading)]">{label}</span>
          {description && (
            <span className="block text-xs text-[var(--color-muted)]">{description}</span>
          )}
        </span>
        {/* Мост e2e: клик по input -> change -> пружинка стекла доезжает
            до нового состояния (useSyncedState). См. блок-комментарий выше. */}
        <input
          type="checkbox"
          checked={checked}
          onChange={(e) => emit(e.target.checked)}
          disabled={disabled}
          name={name}
          data-testid={testid}
          aria-hidden="true"
          tabIndex={-1}
          className="absolute inset-0 cursor-pointer opacity-0"
        />
      </span>
    );
  }

  return (
    <label
      data-testid={labelTestId}
      className={`flex cursor-pointer items-start gap-3 text-sm ${className ?? ""}`}
    >
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => emit(e.target.checked)}
        disabled={disabled}
        name={name}
        data-testid={testid}
        className="mt-1 accent-[var(--color-primary)]"
      />
      <span>
        <span className="font-medium text-[var(--color-heading)]">{label}</span>
        {description && (
          <span className="block text-xs text-[var(--color-muted)]">{description}</span>
        )}
      </span>
    </label>
  );
}

/* ============================================================
 * AButtonGroup / AButtonGroupSeparator — группы связанных действий
 * в одном теле стекла (Task 178, docs/button-group: «related actions
 * share one body of glass»).
 *
 * Дети-кнопки пишутся как обычные AButton — в «Стекле» адаптер
 * превращает их в GlassButtonGroupItem (прозрачные пункты одного
 * стеклянного тела: «The items are plain buttons with no glass of
 * their own»), AButtonGroupSeparator — в GlassButtonGroupSeparator;
 * onClick/disabled/title/aria-label и data-testid доезжают на место.
 * AButton с asChild внутрь группы класть нельзя (стекло в стекле,
 * docs/button-group) — такие дети рисуются как есть.
 *
 * Классика — прежний ряд кнопок-таблеток с черточками-разделителями
 * между кластерами: разметка и поведение на местах вызова не меняются.
 * ============================================================ */

type AButtonGroupProps = {
  children?: ReactNode;
  className?: string;
  /** Высота пунктов: sm 32 / md 40 / lg 48 px (рядом с GlassSelect,
   * который всегда 48 — «one height per row», docs/layout.md). */
  size?: AButtonSize;
  "aria-label"?: string;
};

export function AButtonGroup({ children, className, size = "md", "aria-label": ariaLabel }: AButtonGroupProps) {
  const { uiTheme } = useAdminUi();

  if (uiTheme === "glass") {
    return (
      <GlassButtonGroup size={size} className={className} aria-label={ariaLabel}>
        {Children.map(children, (child) => {
          if (isValidElement(child) && child.type === AButtonGroupSeparator) {
            return <GlassButtonGroupSeparator />;
          }
          if (isValidElement<AButtonProps>(child) && child.type === AButton && !child.props.asChild) {
            /* пункты группы — прозрачные: цвет даёт само тело стекла;
             * вариант/размер/проводник съедаются, остальное доезжает */
            const rest = { ...child.props } as Partial<AButtonProps>;
            delete rest.variant;
            delete rest.size;
            delete rest.asChild;
            return <GlassButtonGroupItem {...(rest as Omit<GlassButtonGroupItemProps, "children" | "className">)} />;
          }
          return child;
        })}
      </GlassButtonGroup>
    );
  }

  return (
    <div
      role="group"
      aria-label={ariaLabel}
      className={`inline-flex flex-wrap items-center gap-2 ${className ?? ""}`}
    >
      {children}
    </div>
  );
}

export function AButtonGroupSeparator({ className }: { className?: string }) {
  const { uiTheme } = useAdminUi();

  if (uiTheme === "glass") {
    return <GlassButtonGroupSeparator className={className} />;
  }
  /* прежняя черточка между кластерами классики */
  return <span className={`mx-1 h-5 w-px bg-[var(--color-border)] ${className ?? ""}`} />;
}
