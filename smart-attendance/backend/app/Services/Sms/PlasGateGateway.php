<?php

namespace App\Services\Sms;

use Illuminate\Support\Facades\Http;
use RuntimeException;

/**
 * PlasGate (Cambodia). Needs the API key pair from cloud.plasgate.com → API Keys:
 * PLASGATE_PRIVATE_KEY (sent in the address) and PLASGATE_SECRET (sent in the
 * X-Secret header), plus PLASGATE_SENDER, the sender name approved on the account.
 */
class PlasGateGateway implements SmsGateway
{
    public function __construct(private string $url, private string $privateKey, private string $secret, private string $sender) {}

    public function send(string $to, string $body): void
    {
        $response = Http::withHeaders(['X-Secret' => $this->secret])->acceptJson()->timeout(15)
            ->post($this->url.'?'.http_build_query(['private_key' => $this->privateKey]), [
                'sender' => $this->sender,
                // PlasGate takes the number with its country code and no "+", e.g. 85512345678.
                'to' => ltrim($to, '+'),
                'content' => $body,
            ]);
        if ($response->failed()) {
            $reason = $response->json('message') ?? $response->json('error') ?? $response->status();
            throw new RuntimeException('PlasGate could not send the text: '.(is_scalar($reason) ? $reason : json_encode($reason)));
        }
    }
}
