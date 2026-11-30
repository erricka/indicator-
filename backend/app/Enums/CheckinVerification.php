<?php

namespace App\Enums;

/**
 * How an office punch proves the person is on site.
 */
enum CheckinVerification: string
{
    case Gps = 'gps';
    case Ip = 'ip';
    case GpsOrIp = 'gps_or_ip';
    case GpsAndIp = 'gps_and_ip';
    case Qr = 'qr';
}
