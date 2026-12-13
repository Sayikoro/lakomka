"use client";

/* QR-код для подключения приложения-аутентификатора (Task 165).
 *
 * Владелец не смог привязать 2FA: раньше секрет выдавался только
 * otpauth-ссылкой (на компьютере по ней ничего не открывается) и текстом —
 * 32 символа вручную, одна опечатка и коды никогда не совпадут.
 * Аутентификаторы (Google Authenticator, Яндекс.Ключ, 1Password)
 * подключают аккаунт сканированием QR — рисуем его из otpauth-URI.
 *
 * Реализация: вендоренная qrcode-generator 1.4.4 (MIT, Kazuhiko Arase) —
 * как PHPMailer в бэкенде, без внешних CDN, всё запекается в сборку.
 * Модули рисуем сами через getModuleCount/isDark — честный React-SVG без
 * dangerouslySetInnerHTML: чёткие пиксели (crispEdges), не плывёт при
 * масштабировании, виден в тёмной теме (белая подложка — тихая зона
 * 4 модуля по стандарту, без неё сканеры часто отказываются читать).
 * Матрица считается в try/catch (данные не влезли в QR — null), JSX
 * строится уже по готовой матрице.
 */

import type { ReactNode } from "react";
import qrcode from "qrcode-generator";

export function QrCode({
  value,
  size = 192,
  className = "",
}: {
  value: string;
  size?: number;
  className?: string;
}) {
  let matrix: boolean[][] | null = null;
  try {
    const qr = qrcode(0, "M"); // версия подбирается автоматически
    qr.addData(value);
    qr.make();
    const n = qr.getModuleCount();
    matrix = [];
    for (let row = 0; row < n; row++) {
      const line: boolean[] = [];
      for (let col = 0; col < n; col++) line.push(qr.isDark(row, col));
      matrix.push(line);
    }
  } catch {
    matrix = null;
  }
  if (matrix === null) {
    return null; // данных слишком много для QR — интерфейс покажет секрет текстом
  }
  const count = matrix.length;
  const quiet = 4;
  const cells: ReactNode[] = [];
  for (let row = 0; row < count; row++) {
    for (let col = 0; col < count; col++) {
      if (matrix[row][col]) {
        cells.push(<rect key={`${row}-${col}`} x={col} y={row} width={1} height={1} />);
      }
    }
  }
  return (
    <svg
      className={className}
      width={size}
      height={size}
      viewBox={`${-quiet} ${-quiet} ${count + quiet * 2} ${count + quiet * 2}`}
      shapeRendering="crispEdges"
      role="img"
      aria-label="QR-код для подключения приложения-аутентификатора"
      data-testid="totp-qr"
    >
      <rect x={-quiet} y={-quiet} width={count + quiet * 2} height={count + quiet * 2} fill="#ffffff" />
      <g fill="#000000">{cells}</g>
    </svg>
  );
}
