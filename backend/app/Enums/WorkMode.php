<?php

namespace App\Enums;

/**
 * Office punches must be inside an allowed site (GPS geofence, office IP or QR);
 * remote and field punches only need a genuine, accurate GPS reading.
 */
enum WorkMode: string
{
    case Office = 'office';
    case Remote = 'remote';
    case Field = 'field';
}
