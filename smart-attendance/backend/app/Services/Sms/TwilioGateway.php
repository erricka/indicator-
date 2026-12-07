<?php

namespace App\Services\Sms;

use Illuminate\Support\Facades\Http;
use RuntimeException;

/**
 * Twilio Programmable Messaging. Needs TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN and
 * either TWILIO_FROM (a sender number or name) or TWILIO_MESSAGING_SERVICE_SID.
 */
class TwilioGateway implements SmsGateway
{
    public function __construct(private string $sid, private string $token, private ?string $from, private ?string $service) {}

    public function send(string $to, string $body): void
    {
        $response = Http::asForm()->withBasicAuth($this->sid, $this->token)->timeout(15)
            ->post("https://api.twilio.com/2010-04-01/Accounts/{$this->sid}/Messages.json", array_filter([
                'To' => $to,
                'Body' => $body,
                'From' => $this->service ? null : $this->from,
                'MessagingServiceSid' => $this->service,
            ]));
        if ($response->failed()) {
            throw new RuntimeException('Twilio could not send the text: '.$response->json('message', $response->status()));
        }
    }
}
