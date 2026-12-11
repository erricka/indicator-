<?php

namespace App\Enums;

/**
 * When leave entitlements renew: on 1 January, or on each person's hire anniversary.
 */
enum LeaveResetBasis: string
{
    case CalendarYear = 'calendar_year';
    case HireAnniversary = 'hire_anniversary';
}
