<?php

/**
 * Task 163: очередь фоновых задач (п.33) — долгие операции, которые
 * нельзя гонять одним HTTP-запросом: упрутся в таймаут или «повесят»
 * вкладку. Каждая задача хранится в таблице jobs; работа делится на
 * мелкие порции, порция выполняется за один вызов POST /jobs/{id}/step
 * (~1–3 секунды), фронтенд опрашивает шаги и рисует прогресс.
 *
 * Реализованные типы:
 *  - alts_fill        — заполнить пустые alt у картинок товаров
 *                       («{Товар} — фото N», п.14);
 *  - images_compress  — пакетно сжать крупные картинки /uploads/media
 *                       через MediaOptimizer (GD/ffmpeg уже в проекте).
 *
 * Сбой одной позиции не роняет задачу: ошибка пишется в result.log.
 */
class Jobs
{
    /** Сколько позиций обрабатывает один шаг (порция) */
    private const CHUNK = 25;
    private const CHUNK_HEAVY = 5;

    /** @var string[] разрешённые типы задач */
    public const TYPES = ['alts_fill', 'images_compress'];

    /**
     * Создать задачу: собирает список работы СРАЗУ (снимок состояния),
     * чтобы шаги были предсказуемыми. Возвращает id или бросает InvalidArgumentException.
     */
    public static function create(PDO $pdo, string $type, array $payload): int
    {
        if (!in_array($type, self::TYPES, true)) {
            throw new InvalidArgumentException('Неизвестный тип задачи');
        }

        $work = [];
        $note = '';

        if ($type === 'alts_fill') {
            $productId = (int)($payload['product_id'] ?? 0);
            if ($productId > 0) {
                $stmt = $pdo->prepare(
                    "SELECT pi.id FROM product_images pi
                     JOIN products p ON p.id = pi.product_id AND p.deleted_at IS NULL
                     WHERE pi.product_id = ? AND pi.media_type = 'image'
                       AND (pi.alt IS NULL OR pi.alt = '')
                     ORDER BY pi.product_id, pi.sort_order, pi.id"
                );
                $stmt->execute([$productId]);
                $note = 'Заполнение alt у картинок товара #' . $productId;
            } else {
                $stmt = $pdo->query(
                    "SELECT pi.id FROM product_images pi
                     JOIN products p ON p.id = pi.product_id AND p.deleted_at IS NULL
                     WHERE pi.media_type = 'image' AND (pi.alt IS NULL OR pi.alt = '')
                     ORDER BY pi.product_id, pi.sort_order, pi.id"
                );
                $note = 'Заполнение alt у всех картинок товаров';
            }
            $work = array_map('intval', $stmt->fetchAll(PDO::FETCH_COLUMN));
        } elseif ($type === 'images_compress') {
            $minBytes = (int)($payload['min_bytes'] ?? 200 * 1024);
            if ($minBytes < 20 * 1024) $minBytes = 20 * 1024;
            $root = Paths::uploadsRoot() . '/media';
            $files = [];
            /* GLOB_BRACE в некоторых сборках PHP недоступен —
               обходим расширения честным списком */
            foreach (['jpg', 'jpeg', 'png', 'webp'] as $ext) {
                foreach (glob($root . '/*.' . $ext) ?: [] as $f) {
                    if (is_file($f) && filesize($f) >= $minBytes) {
                        $files[] = $f;
                    }
                }
            }
            usort($files, static fn (string $a, string $b): int => filesize($b) <=> filesize($a));
            $work = array_slice($files, 0, 300);
            $note = 'Пакетное сжатие картинок media (от ' . round($minBytes / 1024) . ' КБ)';
        }

        $stmt = $pdo->prepare(
            "INSERT INTO jobs (type, payload, status, total, result)
             VALUES (?, ?, 'queued', ?, ?)"
        );
        $stmt->execute([
            $type,
            (string)json_encode(['work' => $work, 'note' => $note], JSON_UNESCAPED_UNICODE),
            count($work),
            (string)json_encode(['log' => [], 'note' => $note], JSON_UNESCAPED_UNICODE),
        ]);
        return (int)$pdo->lastInsertId();
    }

    /**
     * Выполнить одну порцию задачи. Возвращает свежее состояние задачи.
     * Завершённые/несуществующие задачи возвращаются как есть.
     */
    public static function step(PDO $pdo, int $id): array
    {
        $stmt = $pdo->prepare('SELECT * FROM jobs WHERE id = ?');
        $stmt->execute([$id]);
        $job = $stmt->fetch();
        if ($job === false) {
            throw new RuntimeException('Задача не найдена');
        }
        if (in_array($job['status'], ['done', 'error'], true)) {
            return self::present($job);
        }

        $payload = json_decode((string)$job['payload'], true) ?: [];
        $work = is_array($payload['work'] ?? null) ? $payload['work'] : [];
        $result = json_decode((string)$job['result'], true) ?: ['log' => [], 'note' => ''];
        $log = is_array($result['log'] ?? null) ? $result['log'] : [];

        $cursor = (int)($payload['cursor'] ?? 0);
        $chunk = $job['type'] === 'images_compress' ? self::CHUNK_HEAVY : self::CHUNK;
        $end = min(count($work), $cursor + $chunk);

        for ($i = $cursor; $i < $end; $i++) {
            try {
                if ($job['type'] === 'alts_fill') {
                    self::fillAlt($pdo, (int)$work[$i], $log);
                } elseif ($job['type'] === 'images_compress') {
                    self::compressFile($work[$i], $log);
                }
            } catch (Throwable $e) {
                $log[] = '[ошибка] #' . ($i + 1) . ': ' . mb_substr($e->getMessage(), 0, 160);
            }
        }

        $cursor = $end;
        $payload['cursor'] = $cursor;
        $result['log'] = array_slice($log, -200); // хвост лога — журнал не бесконечный

        $done = $cursor >= count($work);
        $stmt = $pdo->prepare(
            "UPDATE jobs SET payload = ?, result = ?, progress = ?, status = ?, updated_at = datetime('now')
             WHERE id = ?"
        );
        $stmt->execute([
            (string)json_encode($payload, JSON_UNESCAPED_UNICODE),
            (string)json_encode($result, JSON_UNESCAPED_UNICODE),
            $cursor,
            $done ? 'done' : 'running',
            $id,
        ]);

        $stmt = $pdo->prepare('SELECT * FROM jobs WHERE id = ?');
        $stmt->execute([$id]);
        return self::present((array)$stmt->fetch());
    }

    public static function remove(PDO $pdo, int $id): void
    {
        $pdo->prepare('DELETE FROM jobs WHERE id = ?')->execute([$id]);
    }

    /** Строка задачи для фронта (payload не выдаём — там служебное) */
    public static function present(array $job): array
    {
        $result = json_decode((string)$job['result'], true) ?: [];
        return [
            'id' => (int)$job['id'],
            'type' => (string)$job['type'],
            'status' => (string)$job['status'],
            'progress' => (int)$job['progress'],
            'total' => (int)$job['total'],
            'note' => (string)($result['note'] ?? ''),
            'log' => array_slice(is_array($result['log'] ?? null) ? $result['log'] : [], -30),
            'created_at' => (string)$job['created_at'],
            'updated_at' => (string)$job['updated_at'],
        ];
    }

    /* ------------------------- обработчики ------------------------- */

    /** alt для картинки товара: «{Товар} — фото N» (N — порядковый) */
    private static function fillAlt(PDO $pdo, int $imageId, array &$log): void
    {
        $stmt = $pdo->prepare(
            "SELECT pi.product_id, pi.sort_order, pi.url, p.name
             FROM product_images pi LEFT JOIN products p ON p.id = pi.product_id
             WHERE pi.id = ?"
        );
        $stmt->execute([$imageId]);
        $row = $stmt->fetch();
        if ($row === false) {
            return; // картинка удалена пока задача стояла — это не ошибка
        }
        $name = trim((string)$row['name']);
        if ($name === '') {
            $name = pathinfo((string)$row['url'], PATHINFO_FILENAME);
            $name = str_replace(['_', '-'], ' ', $name);
        }
        $n = (int)$row['sort_order'] + 1;
        $alt = mb_substr($name, 0, 180) . ' — фото ' . max(1, $n);
        $pdo->prepare('UPDATE product_images SET alt = ? WHERE id = ?')
            ->execute([$alt, $imageId]);
        $log[] = $alt;
    }

    /** Сжатие одного файла через MediaOptimizer (тот же, что при загрузке) */
    private static function compressFile(string $abs, array &$log): void
    {
        if (!is_file($abs)) {
            return;
        }
        $before = (int)filesize($abs);
        require_once __DIR__ . '/MediaOptimizer.php';
        $res = MediaOptimizer::optimizeImageFile($abs);
        $after = is_file($abs) ? (int)filesize($abs) : $before;
        $saved = $before - $after;
        if ($saved > 1024) {
            $log[] = basename($abs) . ': −' . round($saved / 1024) . ' КБ';
        } else {
            $log[] = basename($abs) . ': уже оптимально';
        }
    }
}
