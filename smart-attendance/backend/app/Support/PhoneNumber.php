<?php

namespace App\Support;

/**
 * Phone numbers are kept in international form (+855…) so the same number is
 * always written the same way, can be matched, and can receive a text.
 */
class PhoneNumber
{
    /** "012 345 678", "855 12 345 678" or "+855 12-345-678" → "+85512345678". */
    public static function normalize(?string $phone): ?string
    {
        $phone = trim((string) $phone);
        if ($phone === '') {
            return null;
        }
        $digits = preg_replace('/\D+/', '', $phone) ?? '';
        if ($digits === '') {
            return $phone;
        }
        $country = (string) config('services.sms.default_country_code', '855');

        return match (true) {
            str_starts_with($phone, '+') => '+'.$digits,
            str_starts_with($digits, '00') => '+'.substr($digits, 2),
            str_starts_with($digits, '0') => '+'.$country.substr($digits, 1),
            str_starts_with($digits, $country) && strlen($digits) > 9 => '+'.$digits,
            default => '+'.$country.$digits,
        };
    }

    /** "+85512345678" → "•••• 678": enough for people to recognise their number. */
    public static function mask(string $phone): string
    {
        return '•••• '.substr(preg_replace('/\D+/', '', $phone) ?? '', -3);
    }
}
