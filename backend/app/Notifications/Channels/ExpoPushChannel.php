<?php

namespace App\Notifications\Channels;

use App\Models\DeviceToken;
use App\Models\Tenant;
use App\Services\PushStats;
use App\Tenancy\TenantManager;
use Illuminate\Notifications\Notification;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;
use Throwable;

/**
 * Sends push notifications to the staff mobile app through Expo's push
 * service, which delivers to APNs (iOS) and FCM (Android). The HTTP call runs
 * after the response is sent; tokens Expo reports as gone are deleted.
 */
class ExpoPushChannel
{
    private const ENDPOINT = 'https://exp.host/--/api/v2/push/send';

    public function __construct(private TenantManager $tenancy) {}

    public function send(object $notifiable, Notification $notification): void
    {
        $tokens = array_values(array_filter((array) $notifiable->routeNotificationFor('expo', $notification)));
        if ($tokens === [] || ! method_exists($notification, 'toExpo')) {
            return;
        }
        /** @var array{title: string, body: string, data?: array<string, mixed>} $message */
        $message = $notification->toExpo($notifiable);
        $messages = array_map(fn (string $to) => [
            'to' => $to,
            'title' => $message['title'],
            'body' => $message['body'],
            'data' => $message['data'] ?? [],
            'sound' => 'default',
            'priority' => 'high',
            'channelId' => 'default',
        ], $tokens);

        $tenant = $this->tenancy->current();
        defer(function () use ($messages, $tenant) {
            $this->deliver($messages, $tenant);
        });
    }

    private function count(mixed $tenant, int $sent = 0, int $failed = 0, int $gone = 0): void
    {
        if ($tenant instanceof Tenant) {
            try {
                app(PushStats::class)->add($tenant->id, $sent, $failed, $gone);
            } catch (Throwable $e) {
                report($e);   // counting must never stop delivery
            }
        }
    }

    /**
     * @param  list<array<string, mixed>>  $messages
     */
    public function deliver(array $messages, mixed $tenant = null): void
    {
        foreach (array_chunk($messages, 100) as $chunk) {
            $request = Http::timeout(10)->retry(2, 300, throw: false)->acceptJson()->asJson();
            if ($token = config('services.expo.access_token')) {
                $request = $request->withToken($token);
            }
            $response = $request->post(self::ENDPOINT, $chunk);
            if (! $response->successful()) {
                Log::warning('Expo push failed', ['status' => $response->status()]);
                $this->count($tenant, failed: count($chunk));

                continue;
            }
            $sent = $failed = $gone = 0;
            foreach ((array) $response->json('data') as $i => $ticket) {
                if (($ticket['status'] ?? null) !== 'error') {
                    $sent++;

                    continue;
                }
                $failed++;
                if (($ticket['details']['error'] ?? null) === 'DeviceNotRegistered' && $tenant !== null) {
                    $gone++;
                    $this->tenancy->initialize($tenant);
                    DeviceToken::query()->where('token', $chunk[$i]['to'])->delete();
                }
            }
            $this->count($tenant, $sent, $failed, $gone);
        }
    }
}
