<?php

namespace App\Support;

use Illuminate\Http\Request;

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
    public static function device(?string $client, ?string $userAgent, bool $touch = false): string
    {
        return $client !== 'app' && self::isComputer($userAgent, $touch) ? 'computer' : 'phone';
    }

    /**
     * Set by the phone app's browser version on a touch screen that calls itself a Mac:
     * iPads, and iPhones asking for the desktop site (a real Mac has no touch screen).
     */
    public static function touch(Request $request): bool
    {
        return $request->headers->get('X-Touch-Device') === '1';
    }

    public static function isComputer(?string $userAgent, bool $touch = false): bool
    {
        $ua = (string) $userAgent;
        if ($ua === '' || preg_match('/Android|iPhone|iPod|iPad|Mobile|Windows Phone/i', $ua)) {
            return false;
        }
        if ($touch && preg_match('/Macintosh/i', $ua)) {
            return false;
        }

        // Windows, macOS (also iPads asking for the desktop site), Linux desktops and Chromebooks.
        return (bool) preg_match('/Windows NT|Macintosh|Mac OS X|X11|CrOS|Linux x86_64/i', $ua);
    }
}
