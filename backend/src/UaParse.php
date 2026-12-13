<?php

/**
 * Task 163: разбор User-Agent для журнала входов (п.30).
 * Честные регэкспы без «волшебства»: браузер, ОС, тип устройства.
 * Неизвестное — честная пустая строка, догадок не пишем.
 */
class UaParse
{
    /** @return array{browser:string, os:string, device:string} */
    public static function parse(string $ua): array
    {
        $ua = trim($ua);
        return [
            'browser' => self::browser($ua),
            'os'      => self::os($ua),
            'device'  => self::device($ua),
        ];
    }

    private static function browser(string $ua): string
    {
        // Порядок важен: Edge/Opera/Yandex содержат «Chrome» внутри,
        // Safari содержит «Chrome» никогда, но Chrome содержит «Safari».
        $map = [
            '/YaBrowser\/([\d.]+)/'    => 'Яндекс.Браузер',
            '/Edg(?:e|A|iOS)?\/([\d.]+)/' => 'Edge',
            '/OPR\/([\d.]+)/'          => 'Opera',
            '/Opera[ \/]([\d.]+)/'     => 'Opera',
            '/Firefox\/([\d.]+)/'      => 'Firefox',
            '/FxiOS\/([\d.]+)/'        => 'Firefox iOS',
            '/CriOS\/([\d.]+)/'        => 'Chrome iOS',
            '/Chrome\/([\d.]+)/'       => 'Chrome',
            '/Version\/([\d.]+).*Safari/' => 'Safari',
            '/Safari\/([\d.]+)/'       => 'Safari',
            '/MSIE ([\d.]+)/'          => 'IE',
            '/Trident\/.*rv:([\d.]+)/' => 'IE',
            '/curl\/([\d.]+)/'         => 'curl',
            '/Python-urllib\/([\d.]+)/' => 'Python',
            '/bot|crawl|spider|slurp|bingpreview|facebookexternalhit|WhatsApp/i' => 'Бот',
        ];
        foreach ($map as $re => $name) {
            if (preg_match($re, $ua, $m)) {
                $ver = explode('.', $m[1] ?? '')[0] ?? '';
                return $ver !== '' ? "$name $ver" : $name;
            }
        }
        return '';
    }

    private static function os(string $ua): string
    {
        $map = [
            '/Windows NT 10\.0/'  => 'Windows 10/11',
            '/Windows NT 6\.1/'   => 'Windows 7',
            '/Windows NT 6\.3/'   => 'Windows 8.1',
            '/Windows Phone/'     => 'Windows Phone',
            '/Android ([\d.]+)/'  => 'Android',
            '/Android/'           => 'Android',
            '/iPhone/'            => 'iOS (iPhone)',
            '/iPad/'              => 'iPadOS',
            '/Mac OS X/'          => 'macOS',
            '/CrOS/'              => 'ChromeOS',
            '/Ubuntu/'            => 'Ubuntu',
            '/Fedora/'            => 'Fedora',
            '/Linux/'             => 'Linux',
        ];
        foreach ($map as $re => $name) {
            if (preg_match($re, $ua, $m)) {
                if ($name === 'Android' && isset($m[1]) && $m[1] !== '') {
                    return 'Android ' . explode('.', $m[1])[0];
                }
                return $name;
            }
        }
        return '';
    }

    private static function device(string $ua): string
    {
        if (preg_match('/iPad|Tablet|PlayBook|Silk/i', $ua)) {
            return 'планшет';
        }
        if (preg_match('/Mobile|iPhone|Android.*Mobile|Windows Phone/i', $ua)) {
            return 'телефон';
        }
        if (preg_match('/bot|crawl|spider|slurp|curl|Python|Wget|facebookexternalhit|WhatsApp/i', $ua)) {
            return 'бот';
        }
        if ($ua === '') {
            return '';
        }
        return 'компьютер';
    }
}
