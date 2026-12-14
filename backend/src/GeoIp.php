<?php

/**
 * Task 163: страна по IP для журнала входов (п.30).
 *
 * Источник — бесплатный ip-api.com (без ключа, лимит 45 req/мин —
 * для логинов хватит с запасом). Ответ кешируется в таблице ip_geo
 * на 7 суток: повторные входы с того же IP внешних запросов не делают.
 * Любая ошибка (нет сети, таймаут) — честная пустая строка «—» в журнале,
 * вход от этого НЕ ломается: гео — косметика, не замок.
 */
class GeoIp
{
    /** Срок жизни записи кеша, суток */
    private const TTL_DAYS = 7;

    /** Страна (код RU/KZ/CN…) по IP: из кеша или запросом. Никогда не бросает. */
    public static function country(PDO $pdo, string $ip): string
    {
        if ($ip === '' || filter_var($ip, FILTER_VALIDATE_IP) === false) {
            return '';
        }
        // Локальные адреса — страна не существует, запрос не делаем
        if (!filter_var($ip, FILTER_VALIDATE_IP, FILTER_FLAG_NO_PRIV_RANGE | FILTER_FLAG_NO_RES_RANGE)) {
            return 'LAN';
        }

        try {
            /* Task 169: checked_at — строка date('c'); граница TTL в том же
               формате (сравнение с datetime('now') никогда не срабатывало —
               кеш не протухал). */
            $stmt = $pdo->prepare(
                'SELECT country FROM ip_geo WHERE ip = ? AND checked_at > ?'
            );
            $stmt->execute([$ip, date('c', time() - self::TTL_DAYS * 86400)]);
            $cached = $stmt->fetchColumn();
            if ($cached !== false && $cached !== null) {
                return (string)$cached;
            }
        } catch (Throwable $e) {
            return '';
        }

        $country = self::fetch($ip);

        try {
            // INSERT OR REPLACE: протухший кеш обновляем, а не дублируем
            $pdo->prepare(
                "INSERT INTO ip_geo (ip, country, checked_at) VALUES (?, ?, ?)
                 ON CONFLICT(ip) DO UPDATE SET country = excluded.country, checked_at = excluded.checked_at"
            )->execute([$ip, $country, date('c')]);
        } catch (Throwable $e) {
            /* кеш не критичен */
        }
        return $country;
    }

    /** Запрос к ip-api.com: 2 секунды таймаут, любая ошибка → '' */
    private static function fetch(string $ip): string
    {
        if (!function_exists('curl_init')) {
            return '';
        }
        try {
            $ch = curl_init('http://ip-api.com/json/' . rawurlencode($ip) . '?fields=status,countryCode');
            if ($ch === false) {
                return '';
            }
            curl_setopt_array($ch, [
                CURLOPT_RETURNTRANSFER => true,
                CURLOPT_TIMEOUT => 2,
                CURLOPT_CONNECTTIMEOUT => 2,
            ]);
            $raw = curl_exec($ch);
            $code = (int)curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
            curl_close($ch);
            if (!is_string($raw) || $code !== 200) {
                return '';
            }
            $json = json_decode($raw, true);
            if (is_array($json) && ($json['status'] ?? '') === 'success') {
                $cc = trim((string)($json['countryCode'] ?? ''));
                return mb_substr($cc, 0, 8);
            }
            return '';
        } catch (Throwable $e) {
            return '';
        }
    }
}
