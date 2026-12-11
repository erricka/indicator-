<?php

namespace App\Services\Sms;

use Illuminate\Support\Facades\Log;

/**
 * For local testing only: writes texts to the log instead of sending them.
 */
class LogGateway implements SmsGateway
{
    public function send(string $to, string $body): void
    {
        Log::info('SMS to '.$to, ['body' => $body]);
    }
}
