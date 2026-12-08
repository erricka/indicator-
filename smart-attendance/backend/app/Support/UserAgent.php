<?php

namespace App\Support;

/**
 * Tells phones from computers by the browser's User-Agent. The phone apps'
 * own requests (okhttp, CFNetwork) never look like a computer.
 */
class UserAgent
{
    /**
     * "phone" or "computer". The installed phone app is always a phone; a browser is
     * judged by its User-Agent (phones and tablets that ask for the mobile site count as phones).
     */
    public static function device(?string $client, ?string $userAgent): string
    {
        return $client !== 'app' && self::isComputer($userAgent) ? 'computer' : 'phone';
    }

    public static function isComputer(?string $userAgent): bool
    {
        $ua = (string) $userAgent;
        if ($ua === '' || preg_match('/Android|iPhone|iPod|iPad|Mobile|Windows Phone/i', $ua)) {
            return false;
        }

        // Windows, macOS (also iPads asking for the desktop site), Linux desktops and Chromebooks.
        return (bool) preg_match('/Windows NT|Macintosh|Mac OS X|X11|CrOS|Linux x86_64/i', $ua);
    }
}
