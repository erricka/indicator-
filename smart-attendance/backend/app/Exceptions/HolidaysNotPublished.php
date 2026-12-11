<?php

namespace App\Exceptions;

use RuntimeException;

/**
 * The official list for that year is not out yet; the daily import tries again.
 */
class HolidaysNotPublished extends RuntimeException {}
