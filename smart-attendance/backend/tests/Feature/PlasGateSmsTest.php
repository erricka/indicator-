<?php

namespace Tests\Feature;

use App\Services\Sms\PlasGateGateway;
use App\Services\Sms\SmsGateway;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Facades\Http;
use RuntimeException;
use Tests\TestCase;

class PlasGateSmsTest extends TestCase
{
    private function configure(array $values = []): void
    {
        config(['services.sms.driver' => 'plasgate', 'services.sms.plasgate' => $values + [
            'url' => 'https://cloudapi.plasgate.com/rest/send', 'private_key' => 'test-private', 'secret' => 'test-secret', 'sender' => 'KHCOLO',
        ]]);
    }

    public function test_texts_go_to_plasgate_with_the_key_pair(): void
    {
        $this->configure();
        Http::fake(['cloudapi.plasgate.com/*' => Http::response(['status' => 'success'], 200)]);

        $gateway = $this->app->make(SmsGateway::class);
        $this->assertInstanceOf(PlasGateGateway::class, $gateway);
        $gateway->send('+85512345678', 'KHCOLO Atten: your sign-in code is 123456.');

        Http::assertSent(fn (Request $r) => $r->method() === 'POST'
            && $r->url() === 'https://cloudapi.plasgate.com/rest/send?private_key=test-private'
            && $r->header('X-Secret') === ['test-secret']
            && $r['to'] === '85512345678' && $r['sender'] === 'KHCOLO' && str_contains($r['content'], '123456'));
    }

    public function test_a_refused_text_is_an_error(): void
    {
        $this->configure();
        Http::fake(['cloudapi.plasgate.com/*' => Http::response(['message' => 'Invalid secret'], 401)]);

        $this->expectException(RuntimeException::class);
        $this->expectExceptionMessage('Invalid secret');
        $this->app->make(SmsGateway::class)->send('+85512345678', 'hello');
    }

    public function test_texts_stay_off_until_every_setting_is_in(): void
    {
        foreach (['private_key', 'secret', 'sender'] as $missing) {
            $this->configure([$missing => '']);
            $this->assertNull($this->app->make(SmsGateway::class), $missing);
        }
    }
}
