<?php

namespace App\Services\Sms;

/**
 * Sends a text message. Which service is used is set by SMS_DRIVER.
 */
interface SmsGateway
{
    /**
     * @param  string  $to  International number, e.g. +85512345678.
     */
    public function send(string $to, string $body): void;
}
