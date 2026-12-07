<?php

namespace App\Enums;

/**
 * Who may use the owner portal. The owner may do everything, including managing the
 * portal's users; a sub-admin only what the owner granted, for the companies given to them.
 */
enum PlatformRole: string
{
    case Owner = 'owner';
    case SubAdmin = 'sub_admin';
}
