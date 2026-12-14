<?php

require_once __DIR__ . '/../Auth.php';

class AuthController
{
    private const MAX_ATTEMPTS = 5;
    private const WINDOW_MINUTES = 15;

    /* Task 163: авто-блок IP в блок-лист после N неудачных попыток за окно.
     * По умолчанию выключена (настройка auto_block_logins = '1'). */
    private const AUTO_BLOCK_THRESHOLD = 10;

    public static function login(PDO $pdo): void
    {
        $raw = file_get_contents('php://input');
        $data = json_decode($raw, true) ?? [];

        $email = trim((string)($data['email'] ?? ''));
        $password = (string)($data['password'] ?? '');

        if ($email === '' || $password === '') {
            jsonResponse(['error' => 'Email и пароль обязательны'], 422);
        }

        $ip = self::clientIp();

        /* Task 163 (п.27): IP из блок-листа не допускается к входу вообще.
           Тот же список, что блокирует витрину (VisitGuard::guard) —
           владелец блокирует хеш IP из аналитики или журнала входов. */
        try {
            require_once __DIR__ . '/../VisitGuard.php';
            if (VisitGuard::isBlocked($pdo, VisitGuard::ipHash($ip))) {
                try {
                    $pdo->prepare(
                        'INSERT INTO login_attempts (ip, email, success, ua, browser, os, device, country, vid, created_at)
                         VALUES (?, ?, 0, ?, ?, ?, ?, ?, ?, ?)'
                    )->execute([
                        $ip, $email, self::ua(), ...(self::uaParts(self::ua())),
                        self::geo($pdo, $ip), self::vidCookie(), date('c'),
                    ]);
                } catch (Throwable $ignored) { }
                jsonResponse(['error' => 'Доступ с этого адреса заблокирован'], 403);
            }
        } catch (Throwable $ignored) {
            /* блок-лист не должен мешать входу при сбое БД */
        }

        // Rate limit: по IP и по email
        if (self::isRateLimited($pdo, $ip, $email)) {
            jsonResponse([
                'error' => 'Слишком много попыток входа. Попробуйте через ' . self::WINDOW_MINUTES . ' минут.',
                'retry_after' => self::WINDOW_MINUTES * 60,
            ], 429);
        }

        $stmt = $pdo->prepare(
            'SELECT id, email, password_hash, role, token_version, totp_enabled, totp_secret FROM users WHERE email = ?'
        );
        $stmt->execute([$email]);
        $user = $stmt->fetch();

        $ok = $user && password_verify($password, $user['password_hash']);

        /* Task 163 (п.26): если у пользователя включена двухфакторка,
           пароль — только первый шаг. Отвечаем 428 с totp_required,
           фронт показывает поле кода. */
        $needsTotp = $ok && (int)($user['totp_enabled'] ?? 0) === 1;
        if ($needsTotp) {
            $code = trim((string)($data['totp'] ?? ''));
            if ($code === '') {
                jsonResponse([
                    'error' => 'Введите код двухфакторной проверки',
                    'totp_required' => true,
                ], 428);
            }
            require_once __DIR__ . '/../Totp.php';
            if (!Totp::verify((string)($user['totp_secret'] ?? ''), $code)) {
                self::logAttempt($pdo, $ip, $email, false, $user['id'] ?? null);
                jsonResponse(['error' => 'Неверный код двухфакторной проверки'], 401);
            }
        }

        // Логируем попытку (и успех, и провал) — теперь с браузером/страной/кукой
        self::logAttempt($pdo, $ip, $email, $ok ? 1 : 0, $ok ? (int)$user['id'] : null);

        if (!$ok) {
            self::maybeAutoBlock($pdo, $ip);
            jsonResponse(['error' => 'Неверный email или пароль'], 401);
        }

        $role = $user['role'] ?? 'viewer';
        $token = Auth::issueToken((int)$user['id'], $user['email'], $role, (int)($user['token_version'] ?? 0));

        /* last_login_at — косметика: коллизия записи в SQLite не должна
         * ронять вход 500-й (busy_timeout не бесконечен под нагрузкой). */
        try {
            $pdo->prepare("UPDATE users SET last_login_at = datetime('now') WHERE id = ?")
                ->execute([$user['id']]);
        } catch (Throwable $e) { }

        /* Task 163: успешный вход — в журнал действий (кто, откуда,
           какое устройство) и связка с кукой постоянного посетителя
           lk_vid: по vid владелец видит вход админа в его «досье». */
        try {
            require_once __DIR__ . '/../AdminLog.php';
            $ua = self::ua();
            $parts = self::uaParts($ua);
            $vid = self::vidCookie();
            AdminLog::add(
                $pdo,
                $email,
                'auth.login',
                'IP ' . $ip . ($parts['browser'] !== '' ? ' · ' . $parts['browser'] : '')
                . ($parts['os'] !== '' ? ' · ' . $parts['os'] : '')
                . ($vid !== '' ? ' · посетитель ' . $vid : '')
            );
        } catch (Throwable $e) { }

        // Очищаем старые записи (старше суток) — чтобы таблица не росла.
        // Task 169: created_at — строка date('c') (+10:00), граница — тоже.
        try {
            $pdo->prepare('DELETE FROM login_attempts WHERE created_at < ?')
                ->execute([date('c', time() - 86400)]);
        } catch (Throwable $e) { }

        // Secure-флаг только на HTTPS (иначе на http-хостинге кука просто
        // не поставится и вход сломается). За прокси смотрим X-Forwarded-Proto.
        $isHttps = (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off')
            || strtolower((string)($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '')) === 'https';

        setcookie('admin_token', $token, [
            'expires'  => time() + 7 * 24 * 3600,
            'path'     => '/',
            'httponly' => true,
            'samesite' => 'Lax',
            'secure'   => $isHttps,
        ]);

        jsonResponse([
            'data' => [
                'user' => [
                    'id'    => (int)$user['id'],
                    'email' => $user['email'],
                    'role'  => $role,
                ],
                'token' => $token,
            ],
        ]);
    }

    /* ============================================================
       Task 163 (п.26): ДВУХФАКТОРКА (TOTP) — самообслуживание
       любого вошедшего пользователя (не только super_admin).
       ============================================================ */

    /** GET /api/auth/totp/status — включена ли 2FA у текущего пользователя. */
    public static function totpStatus(PDO $pdo): void
    {
        $payload = Auth::requireAuth();
        $stmt = $pdo->prepare('SELECT totp_enabled FROM users WHERE id = ?');
        $stmt->execute([(int)$payload['sub']]);
        $enabled = (int)$stmt->fetchColumn() === 1;
        jsonResponse(['data' => ['enabled' => $enabled]]);
    }

    /** POST /api/auth/totp/setup — сгенерировать секрет (пока не включено). */
    public static function totpSetup(PDO $pdo): void
    {
        $payload = Auth::requireAuth();
        $id = (int)$payload['sub'];

        $stmt = $pdo->prepare('SELECT email, totp_enabled, totp_secret FROM users WHERE id = ?');
        $stmt->execute([$id]);
        $user = $stmt->fetch();
        if ($user === false) jsonResponse(['error' => 'Пользователь не найден'], 404);
        if ((int)$user['totp_enabled'] === 1) {
            jsonResponse(['error' => 'Двухфакторная защита уже включена. Сначала выключите её.'], 422);
        }

        require_once __DIR__ . '/../Totp.php';
        $secret = ($user['totp_secret'] ?? '') !== ''
            ? (string)$user['totp_secret']   // повторный вызов не перетирает начатую настройку
            : Totp::generateSecret();
        if ($secret !== $user['totp_secret']) {
            $pdo->prepare('UPDATE users SET totp_secret = ? WHERE id = ?')->execute([$secret, $id]);
        }

        jsonResponse(['data' => [
            'secret' => $secret,
            'otpauth' => Totp::otpauthUri($secret, (string)$user['email']),
        ]]);
    }

    /** POST /api/auth/totp/enable {code} — включить после проверки кода. */
    public static function totpEnable(PDO $pdo): void
    {
        $payload = Auth::requireAuth();
        $id = (int)$payload['sub'];

        $body = json_decode((string)file_get_contents('php://input'), true) ?? [];
        $code = trim((string)($body['code'] ?? ''));

        $stmt = $pdo->prepare('SELECT email, totp_secret, totp_enabled FROM users WHERE id = ?');
        $stmt->execute([$id]);
        $user = $stmt->fetch();
        if ($user === false || (string)$user['totp_secret'] === '') {
            jsonResponse(['error' => 'Сначала сгенерируйте секрет (setup)'], 422);
        }
        if ((int)$user['totp_enabled'] === 1) {
            jsonResponse(['error' => 'Двухфакторная защита уже включена'], 422);
        }

        require_once __DIR__ . '/../Totp.php';
        if (!Totp::verify((string)$user['totp_secret'], $code)) {
            /* Task 165: честная диагностика — почти всегда это расхождение
             * часов (телефон с ручным временем) или секрет добавлен с опечаткой. */
            jsonResponse(['error' => 'Код неверный. Проверьте: время на телефоне — точное (включена автосинхронизация), а в приложение добавлен именно этот секрет (QR со страницы). Если секрет набирался вручную — удалите запись в приложении и отсканируйте QR заново'], 422);
        }

        $pdo->prepare('UPDATE users SET totp_enabled = 1 WHERE id = ?')->execute([$id]);

        require_once __DIR__ . '/../AdminLog.php';
        AdminLog::add($pdo, AdminLog::actor($payload), 'auth.totp_enable', 'Двухфакторная защита включена');
        jsonResponse(['data' => ['ok' => true]]);
    }

    /** POST /api/auth/totp/disable {password, code} — выключить. */
    public static function totpDisable(PDO $pdo): void
    {
        $payload = Auth::requireAuth();
        $id = (int)$payload['sub'];

        $body = json_decode((string)file_get_contents('php://input'), true) ?? [];
        $password = (string)($body['password'] ?? '');
        $code = trim((string)($body['code'] ?? ''));

        $stmt = $pdo->prepare('SELECT password_hash, totp_secret, totp_enabled FROM users WHERE id = ?');
        $stmt->execute([$id]);
        $user = $stmt->fetch();
        if ($user === false || (int)$user['totp_enabled'] !== 1) {
            jsonResponse(['error' => 'Двухфакторная защита не включена'], 422);
        }
        if ($password === '' || !password_verify($password, (string)$user['password_hash'])) {
            jsonResponse(['error' => 'Пароль неверный'], 401);
        }

        require_once __DIR__ . '/../Totp.php';
        if (!Totp::verify((string)$user['totp_secret'], $code)) {
            jsonResponse(['error' => 'Код неверный'], 422);
        }

        $pdo->prepare('UPDATE users SET totp_enabled = 0, totp_secret = NULL WHERE id = ?')->execute([$id]);

        require_once __DIR__ . '/../AdminLog.php';
        AdminLog::add($pdo, AdminLog::actor($payload), 'auth.totp_disable', 'Двухфакторная защита выключена');
        jsonResponse(['data' => ['ok' => true]]);
    }

    /**
     * POST /api/admin/security/totp/reset {user_id} — супер-админ сбрасывает
     * 2FA пользователя (Task 164: телефон потерян, сотрудник уволился).
     * Только super_admin; сброс любого, включая себя (себе проще «Выключить»
     * с паролем, но и прямой сброс безвреден: секрет просто стирается).
     */
    public static function totpAdminReset(PDO $pdo): void
    {
        $actor = Auth::requireSuperAdmin();

        $body = json_decode((string)file_get_contents('php://input'), true) ?? [];
        $userId = (int)($body['user_id'] ?? 0);
        if ($userId <= 0) {
            jsonResponse(['error' => 'Не указан пользователь'], 422);
        }

        $stmt = $pdo->prepare('SELECT id, email, totp_enabled FROM users WHERE id = ?');
        $stmt->execute([$userId]);
        $user = $stmt->fetch();
        if ($user === false) {
            jsonResponse(['error' => 'Пользователь не найден'], 404);
        }

        $pdo->prepare('UPDATE users SET totp_enabled = 0, totp_secret = NULL WHERE id = ?')
            ->execute([$userId]);

        require_once __DIR__ . '/../AdminLog.php';
        AdminLog::add(
            $pdo,
            AdminLog::actor($actor),
            'auth.totp_reset',
            'Сброшена 2FA пользователя ' . (string)$user['email']
        );

        jsonResponse(['data' => ['ok' => true, 'was_enabled' => (int)$user['totp_enabled'] === 1]]);
    }

    public static function me(): void
    {
        $payload = Auth::requireAuth();
        jsonResponse([
            'data' => [
                'id'    => $payload['sub'],
                'email' => $payload['email'],
                'role'  => $payload['role'] ?? 'viewer',
            ],
        ]);
    }

    public static function logout(): void
    {
        setcookie('admin_token', '', [
            'expires'  => time() - 3600,
            'path'     => '/',
            'httponly' => true,
            'samesite' => 'Lax',
        ]);
        jsonResponse(['data' => ['ok' => true]]);
    }

    /**
     * POST /api/auth/logout-all — «Выйти на всех устройствах» (Task 152).
     * Инкремент token_version текущего пользователя: все ранее выданные JWT
     * мгновенно становятся недействительными (сверка в Auth::requireAuth),
     * включая текущее устройство — клиент после ответа делает редирект на логин.
     */
    public static function logoutAll(PDO $pdo): void
    {
        $payload = Auth::requireAuth();

        $pdo->prepare('UPDATE users SET token_version = token_version + 1 WHERE id = ?')
            ->execute([$payload['sub']]);

        require_once __DIR__ . '/../AdminLog.php';
        AdminLog::add($pdo, AdminLog::actor($payload), 'auth.logout_all', 'Отзыв всех токенов');

        setcookie('admin_token', '', [
            'expires'  => time() - 3600,
            'path'     => '/',
            'httponly' => true,
            'samesite' => 'Lax',
        ]);

        jsonResponse(['data' => ['ok' => true]]);
    }

    /**
     * Первый запуск: сайт развёрнут из пакета, суперадмин создан с дефолтным
     * паролем. Страница входа показывает подсказку с кредами, пока пароль
     * не сменён (после смены подсказка исчезает автоматически).
     * GET /api/auth/first-run — публичный (вызывается ДО входа).
     */
    public static function firstRun(PDO $pdo): void
    {
        require_once __DIR__ . '/../Bootstrap.php';
        jsonResponse(['data' => ['first_run' => Bootstrap::isDefaultPassword($pdo)]]);
    }

    /* ============================================================
       ВНУТРЕННЕЕ
       ============================================================ */
    private static function clientIp(): string
    {
        // Если за Nginx/Cloudflare — реальный IP в заголовке
        foreach (['HTTP_CF_CONNECTING_IP', 'HTTP_X_REAL_IP', 'HTTP_X_FORWARDED_FOR', 'REMOTE_ADDR'] as $k) {
            if (!empty($_SERVER[$k])) {
                $ip = explode(',', (string)$_SERVER[$k])[0];
                $ip = trim($ip);
                if (filter_var($ip, FILTER_VALIDATE_IP)) return $ip;
            }
        }
        return '0.0.0.0';
    }

    private static function isRateLimited(PDO $pdo, string $ip, string $email): bool
    {
        // Task 169: границы окна — в том же формате, что created_at (date('c')).
        $windowCutoff = date('c', time() - self::WINDOW_MINUTES * 60);

        // По IP
        $stmt = $pdo->prepare(
            'SELECT COUNT(*) FROM login_attempts
             WHERE ip = ? AND success = 0 AND created_at > ?'
        );
        $stmt->execute([$ip, $windowCutoff]);
        if ((int)$stmt->fetchColumn() >= self::MAX_ATTEMPTS) return true;

        // По email
        $stmt = $pdo->prepare(
            'SELECT COUNT(*) FROM login_attempts
             WHERE email = ? AND success = 0 AND created_at > ?'
        );
        $stmt->execute([$email, $windowCutoff]);
        if ((int)$stmt->fetchColumn() >= self::MAX_ATTEMPTS) return true;

        return false;
    }

    /* ---------------- Task 163: обогащение журнала входов ---------------- */

    private static function ua(): string
    {
        return mb_substr(trim((string)($_SERVER['HTTP_USER_AGENT'] ?? '')), 0, 300);
    }

    /** @return array{browser:string, os:string, device:string} */
    private static function uaParts(string $ua): array
    {
        try {
            require_once __DIR__ . '/../UaParse.php';
            return UaParse::parse($ua);
        } catch (Throwable $e) {
            return ['browser' => '', 'os' => '', 'device' => ''];
        }
    }

    private static function geo(PDO $pdo, string $ip): string
    {
        try {
            require_once __DIR__ . '/../GeoIp.php';
            return GeoIp::country($pdo, $ip);
        } catch (Throwable $e) {
            return '';
        }
    }

    /** Кука постоянного посетителя витрины (lk_vid) — связка входа с «досье» */
    private static function vidCookie(): string
    {
        $vid = trim((string)($_COOKIE['lk_vid'] ?? ''));
        return preg_match('/^[A-Za-z0-9_-]{8,64}$/', $vid) === 1 ? $vid : '';
    }

    /** Запись попытки входа со всем обогащением; сбой БД вход не ломает */
    private static function logAttempt(PDO $pdo, string $ip, string $email, int $ok, ?int $userId): void
    {
        try {
            $ua = self::ua();
            $parts = self::uaParts($ua);
            $pdo->prepare(
                'INSERT INTO login_attempts (ip, email, success, ua, browser, os, device, country, vid, created_at)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
            )->execute([
                $ip, $email, $ok, $ua,
                $parts['browser'], $parts['os'], $parts['device'],
                self::geo($pdo, $ip), self::vidCookie(), date('c'),
            ]);
            // user_id здесь не нужен: email уже идентифицирует попытку
            unset($userId);
        } catch (Throwable $e) { }
    }

    /**
     * Task 163 (п.27): авто-блок IP после 10 неудачных входов за 15 минут —
     * только если владелец включил настройку auto_block_logins = '1'
     * (по умолчанию выключена: блок-лист режет и витрину, авто-режим
     * нужен осознанно).
     */
    private static function maybeAutoBlock(PDO $pdo, string $ip): void
    {
        try {
            $st = $pdo->prepare("SELECT value FROM settings WHERE key = 'auto_block_logins'");
            $st->execute();
            if ((string)$st->fetchColumn() !== '1') {
                return;
            }
            $stmt = $pdo->prepare(
                'SELECT COUNT(*) FROM login_attempts
                 WHERE ip = ? AND success = 0 AND created_at > ?'
            );
            $stmt->execute([$ip, date('c', time() - 900)]);
            if ((int)$stmt->fetchColumn() < self::AUTO_BLOCK_THRESHOLD) {
                return;
            }
            $ipHash = VisitGuard::ipHash($ip);
            $exists = $pdo->prepare('SELECT 1 FROM ip_blocks WHERE ip_hash = ?');
            $exists->execute([$ipHash]);
            if ($exists->fetchColumn()) {
                return;
            }
            $pdo->prepare(
                'INSERT INTO ip_blocks (ip_hash, ip_mask, reason, created_at) VALUES (?, ?, ?, ?)'
            )->execute([
                $ipHash,
                mb_substr($ip, 0, 64),
                'авто-блок: ' . self::AUTO_BLOCK_THRESHOLD . '+ неудачных входов за 15 мин',
                date('c'),
            ]);
        } catch (Throwable $e) { }
    }
}
