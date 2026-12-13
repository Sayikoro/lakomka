<?php

/**
 * Task 163: TOTP (RFC 6238) — двухфакторная защита входа в админку.
 *
 * Реализация на чистом PHP: HMAC-SHA1, окно 30 секунд, код из 6 цифр.
 * Принимаем код соседних шагов (±2 = 90 секунд) — часы владельца могут
 * расходиться с сервером, а телефон с ручным временем уезжает на минуты;
 * это штатная практика (Google Authenticator допускает ±1, но множество
 * реализаций — ±2; Task 165: владелец не смог подключить 2FA, окно
 * расширено с 30 до 90 секунд).
 *
 * Секрет хранится в users.totp_secret в Base32 (как его показывает
 * приложение-аутентификатор), включается только после успешной
 * проверки кода (users.totp_enabled = 1).
 */
class Totp
{
    /** Алфавит Base32 (RFC 4648, без пэддинга в URI) */
    private const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

    /**
     * Случайный секрет в Base32 (160 бит энтропии = 32 символа).
     * Без визуально путаемых «0/O» и «1/I» алфавит Base32 и так чист.
     */
    public static function generateSecret(): string
    {
        $bytes = random_bytes(20);
        return self::b32encode($bytes);
    }

    /** otpauth:// URI для приложения-аутентификатора */
    public static function otpauthUri(string $secret, string $email, string $label = 'Лакомка'): string
    {
        return 'otpauth://totp/' . rawurlencode($label . ':' . $email)
            . '?secret=' . $secret
            . '&issuer=' . rawurlencode($label)
            . '&algorithm=SHA1&digits=6&period=30';
    }

    /**
     * Проверка кода: текущий шаг ±2 (90 секунд). Сравнение hash_equals —
     * защита от timing-атак.
     */
    public static function verify(string $secret, string $code, ?int $now = null): bool
    {
        $code = preg_replace('/\s+/', '', $code) ?? '';
        if (preg_match('/^\d{6}$/', $code) !== 1) {
            return false;
        }
        $decoded = self::b32decode($secret);
        if ($decoded === '') {
            return false;
        }
        $now = $now ?? time();
        $step = intdiv($now, 30);
        for ($drift = -2; $drift <= 2; $drift++) {
            $hotp = self::hotp($decoded, $step + $drift);
            if (hash_equals($hotp, $code)) {
                return true;
            }
        }
        return false;
    }

    /** Текущий код (для тестов) */
    public static function at(string $secret, int $now): string
    {
        $decoded = self::b32decode($secret);
        return self::hotp($decoded, intdiv($now, 30));
    }

    /* ------------------------- внутреннее ------------------------- */

    /** HOTP (RFC 4226) → строка из 6 цифр */
    private static function hotp(string $keyBytes, int $counter): string
    {
        // counter как 8 байт big-endian
        $binCounter = pack('N2', ($counter >> 32) & 0xFFFFFFFF, $counter & 0xFFFFFFFF);
        $hash = hash_hmac('sha1', $binCounter, $keyBytes, true);
        $offset = ord(substr($hash, -1)) & 0x0F;
        $value = (
            ((ord($hash[$offset]) & 0x7F) << 24)
            | ((ord($hash[$offset + 1]) & 0xFF) << 16)
            | ((ord($hash[$offset + 2]) & 0xFF) << 8)
            | (ord($hash[$offset + 3]) & 0xFF)
        );
        return str_pad((string)($value % 1000000), 6, '0', STR_PAD_LEFT);
    }

    private static function b32encode(string $bytes): string
    {
        $out = '';
        $bits = 0;
        $val = 0;
        for ($i = 0, $n = strlen($bytes); $i < $n; $i++) {
            $val = ($val << 8) | ord($bytes[$i]);
            $bits += 8;
            while ($bits >= 5) {
                $bits -= 5;
                $out .= self::B32[($val >> $bits) & 31];
            }
        }
        if ($bits > 0) {
            $out .= self::B32[($val << (5 - $bits)) & 31];
        }
        return $out;
    }

    private static function b32decode(string $b32): string
    {
        $b32 = strtoupper(preg_replace('/[^A-Za-z2-7]/', '', $b32) ?? '');
        if ($b32 === '') {
            return '';
        }
        $out = '';
        $bits = 0;
        $val = 0;
        for ($i = 0, $n = strlen($b32); $i < $n; $i++) {
            $pos = strpos(self::B32, $b32[$i]);
            if ($pos === false) {
                return '';
            }
            $val = ($val << 5) | $pos;
            $bits += 5;
            if ($bits >= 8) {
                $bits -= 8;
                $out .= chr(($val >> $bits) & 0xFF);
            }
        }
        return $out;
    }
}
