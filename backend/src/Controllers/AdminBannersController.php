<?php

require_once __DIR__ . '/../Auth.php';
require_once __DIR__ . '/../AdminLog.php';

/**
 * Task 163 (п.25): баннеры/акции на главной.
 *
 * Владелец ведёт промо-блоки без разработчика: картинка, ссылка,
 * период показа (starts_at/ends_at), порядок, вкл/выкл.
 * Витрина получает активные «сейчас» через публичный GET /api/banners.
 * Картинки берутся из существующего файлового хранилища (/uploads) —
 * отдельная загрузка не нужна.
 */
class AdminBannersController
{
    public const PLACES = ['home_top'];
    private const DATE_RE = '/^\d{4}-\d{2}-\d{2}$/';

    /** GET /api/admin/banners — все баннеры (редактор+). */
    public static function list(PDO $pdo): void
    {
        Auth::requireEditor();

        $rows = $pdo->query(
            'SELECT id, title, image_url, link_url, place, sort_order, active,
                    starts_at, ends_at, created_at
             FROM banners ORDER BY place, sort_order, id DESC'
        )->fetchAll();

        foreach ($rows as &$r) {
            $r['id'] = (int)$r['id'];
            $r['active'] = (int)$r['active'];
            $r['sort_order'] = (int)$r['sort_order'];
        }
        unset($r);

        jsonResponse(['data' => ['items' => $rows]]);
    }

    /** POST /api/admin/banners — создать. Тело: {image_url, title?, link_url?, place?, starts_at?, ends_at?} */
    public static function create(PDO $pdo): void
    {
        $actor = Auth::requireEditor();
        $body = self::body();

        $imageUrl = self::str($body['image_url'] ?? '', 300);
        if ($imageUrl === '' || !str_starts_with($imageUrl, '/uploads/')) {
            jsonResponse(['error' => 'Картинка баннера — файл из /uploads (выберите в галерее)'], 422);
        }

        $fields = [
            'title'    => self::str($body['title'] ?? '', 120),
            'image_url' => $imageUrl,
            'link_url' => self::str($body['link_url'] ?? '', 300),
            'place'    => self::place($body['place'] ?? ''),
            'starts_at' => self::dateOrNull($body['starts_at'] ?? null),
            'ends_at'  => self::dateOrNull($body['ends_at'] ?? null),
        ];

        // Новый баннер — в конец списка места
        $st = $pdo->prepare("SELECT COALESCE(MAX(sort_order), 0) + 1 FROM banners WHERE place = ?");
        $st->execute([$fields['place']]);
        $sortOrder = (int)$st->fetchColumn();

        $stmt = $pdo->prepare(
            "INSERT INTO banners (title, image_url, link_url, place, sort_order, starts_at, ends_at)
             VALUES (?, ?, ?, ?, ?, ?, ?)"
        );
        $stmt->execute([
            $fields['title'], $fields['image_url'], $fields['link_url'],
            $fields['place'], $sortOrder, $fields['starts_at'], $fields['ends_at'],
        ]);

        $id = (int)$pdo->lastInsertId();
        AdminLog::add($pdo, AdminLog::actor($actor), 'banners.create', 'баннер #' . $id . ' — ' . $fields['title']);
        jsonResponse(['data' => self::find($pdo, $id)], 201);
    }

    /** POST /api/admin/banners/{id} — обновить (частично). */
    public static function update(PDO $pdo, int $id): void
    {
        $actor = Auth::requireEditor();
        if (self::find($pdo, $id) === null) {
            jsonResponse(['error' => 'Баннер не найден'], 404);
        }

        $body = self::body();
        $fields = [];
        $params = [];

        if (array_key_exists('title', $body)) {
            $fields[] = 'title = ?';
            $params[] = self::str($body['title'], 120);
        }
        if (array_key_exists('image_url', $body)) {
            $img = self::str($body['image_url'], 300);
            if ($img === '' || !str_starts_with($img, '/uploads/')) {
                jsonResponse(['error' => 'Картинка баннера — файл из /uploads'], 422);
            }
            $fields[] = 'image_url = ?';
            $params[] = $img;
        }
        if (array_key_exists('link_url', $body)) {
            $fields[] = 'link_url = ?';
            $params[] = self::str($body['link_url'], 300);
        }
        if (array_key_exists('active', $body)) {
            $fields[] = 'active = ?';
            $params[] = ((int)$body['active']) === 1 ? 1 : 0;
        }
        if (array_key_exists('sort_order', $body)) {
            $fields[] = 'sort_order = ?';
            $params[] = max(0, (int)$body['sort_order']);
        }
        if (array_key_exists('starts_at', $body)) {
            $fields[] = 'starts_at = ?';
            $params[] = self::dateOrNull($body['starts_at']);
        }
        if (array_key_exists('ends_at', $body)) {
            $fields[] = 'ends_at = ?';
            $params[] = self::dateOrNull($body['ends_at']);
        }

        if ($fields === []) {
            jsonResponse(['error' => 'Нет полей для обновления'], 422);
        }

        $params[] = $id;
        $pdo->prepare('UPDATE banners SET ' . implode(', ', $fields) . ' WHERE id = ?')->execute($params);

        AdminLog::add($pdo, AdminLog::actor($actor), 'banners.update', 'баннер #' . $id);
        jsonResponse(['data' => self::find($pdo, $id)]);
    }

    /** DELETE /api/admin/banners/{id} */
    public static function destroy(PDO $pdo, int $id): void
    {
        $actor = Auth::requireEditor();
        if (self::find($pdo, $id) === null) {
            jsonResponse(['error' => 'Баннер не найден'], 404);
        }
        $pdo->prepare('DELETE FROM banners WHERE id = ?')->execute([$id]);
        AdminLog::add($pdo, AdminLog::actor($actor), 'banners.delete', 'баннер #' . $id);
        jsonResponse(['data' => ['ok' => true]]);
    }

    /* ======================= ПУБЛИЧНЫЙ СПИСОК ======================= */

    /**
     * GET /api/banners?place=home_top — активные «сейчас» баннеры для витрины.
     * Щитится VisitGuard::guard('public-read') в index.php.
     */
    public static function publicShow(PDO $pdo): void
    {
        $place = self::place($_GET['place'] ?? '');
        $today = date('Y-m-d');

        $stmt = $pdo->prepare(
            "SELECT id, title, image_url, link_url, place, sort_order, starts_at, ends_at
             FROM banners
             WHERE place = ? AND active = 1
               AND (starts_at IS NULL OR starts_at = '' OR starts_at <= ?)
               AND (ends_at IS NULL OR ends_at = '' OR ends_at >= ?)
             ORDER BY sort_order, id DESC
             LIMIT 10"
        );
        $stmt->execute([$place, $today, $today]);
        $rows = $stmt->fetchAll() ?: [];

        foreach ($rows as &$r) {
            $r['id'] = (int)$r['id'];
            $r['sort_order'] = (int)$r['sort_order'];
        }
        unset($r);

        jsonResponse(['data' => ['items' => $rows]]);
    }

    /* ========================== ХЕЛПЕРЫ ============================= */

    private static function find(PDO $pdo, int $id): ?array
    {
        $stmt = $pdo->prepare(
            'SELECT id, title, image_url, link_url, place, sort_order, active,
                    starts_at, ends_at, created_at
             FROM banners WHERE id = ?'
        );
        $stmt->execute([$id]);
        $row = $stmt->fetch();
        if ($row === false) {
            return null;
        }
        $row['id'] = (int)$row['id'];
        $row['active'] = (int)$row['active'];
        $row['sort_order'] = (int)$row['sort_order'];
        return $row;
    }

    private static function place(mixed $v): string
    {
        $p = self::str($v, 40);
        return in_array($p, self::PLACES, true) ? $p : 'home_top';
    }

    private static function dateOrNull(mixed $v): ?string
    {
        $s = self::str($v, 10);
        if ($s === '' || preg_match(self::DATE_RE, $s) !== 1) {
            return null;
        }
        return $s;
    }

    private static function body(): array
    {
        $raw = (string)(file_get_contents('php://input') ?: '');
        $body = json_decode($raw, true);
        return is_array($body) ? $body : [];
    }

    private static function str(mixed $v, int $max): string
    {
        if (!is_string($v)) {
            return '';
        }
        return mb_substr(trim($v), 0, $max);
    }
}
