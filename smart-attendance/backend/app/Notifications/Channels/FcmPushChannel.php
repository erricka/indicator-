<?php

namespace App\Notifications\Channels;

use App\Models\DeviceToken;
use App\Models\Tenant;
use App\Notifications\AppNotification;
use App\Services\PushStats;
use App\Tenancy\TenantManager;
use Firebase\JWT\JWT;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;
use RuntimeException;
use Throwable;

class FcmPushChannel
{
    private const TOKEN_URL = 'https://oauth2.googleapis.com/token';

    public function __construct(private TenantManager $tenancy) {}

    /**
     * Whether pushes can go out now: Firebase is set up and Google accepts its key.
     * Phones use this to decide whether to show new notifications themselves.
     */
    public function ready(): bool
    {
        $project = config('services.fcm.project_id');
        $path = config('services.fcm.credentials');
        if (! $project || ! $path) {
            return false;
        }
        try {
            $this->accessToken($path);

            return true;
        } catch (Throwable $e) {
            Log::warning('FCM authentication failed', ['reason' => $e->getMessage()]);

            return false;
        }
    }

    public function send(object $notifiable, AppNotification $notification): void
    {
        $project = config('services.fcm.project_id');
        $path = config('services.fcm.credentials');
        if (! $project || ! $path) {
            return;
        }

        $tokens = $notifiable->routeNotificationFor('fcm', $notification);
        $tenant = $this->tenancy->current();
        if (! $tokens || ! $tenant) {
            return;
        }

        $message = $notification->toExpo($notifiable);
        $payload = [
            'notification' => ['title' => $message['title'], 'body' => $message['body']],
            'data' => $this->dataFields($message['data']),
            'android' => ['priority' => 'HIGH', 'notification' => ['channel_id' => 'default', 'sound' => 'default']],
            'apns' => ['payload' => ['aps' => ['sound' => 'default']]],
            // Browsers: delivered at once, and kept for a day if the device is offline.
            'webpush' => ['headers' => ['Urgency' => 'high', 'TTL' => '86400']],
        ];

        defer(fn () => $this->deliver($tenant, $project, $path, $tokens, $payload));
    }

    /**
     * Firebase only takes text values, and refuses the whole message when a
     * key is one it keeps for itself ("from", "message_type", "google.*", …),
     * so such keys travel as "x_<key>".
     *
     * @param  array<string, mixed>  $data
     * @return array<string, string>
     */
    private function dataFields(array $data): array
    {
        $fields = [];
        foreach ($data as $key => $value) {
            $key = (string) $key;
            $reserved = in_array(strtolower($key), ['from', 'notification', 'message_type', 'collapse_key'], true)
                || preg_match('/^(google|gcm)/i', $key) === 1;
            $fields[$reserved ? 'x_'.$key : $key] = is_string($value) ? $value : json_encode($value, JSON_THROW_ON_ERROR);
        }

        return $fields;
    }

    /**
     * The service account key: a file path, or the key's JSON text itself (as
     * pasted into a hosting dashboard's environment variable).
     *
     * @return array<string, mixed>
     */
    private function account(string $credentials): array
    {
        $credentials = trim($credentials);
        $json = str_starts_with($credentials, '{') ? $credentials : (is_readable($credentials) ? file_get_contents($credentials) : false);
        if ($json === false) {
            throw new RuntimeException(sprintf('The service account file %s is missing or unreadable.', $credentials));
        }
        try {
            $account = json_decode($json, true, flags: JSON_THROW_ON_ERROR);
        } catch (Throwable) {
            throw new RuntimeException('The service account key is not valid JSON.');
        }
        if (! is_array($account) || ! is_string($account['client_email'] ?? null) || ! is_string($account['private_key'] ?? null)) {
            throw new RuntimeException('The service account key has no client_email or private_key.');
        }
        // A key pasted with its line breaks written as "\n" still works.
        $account['private_key'] = str_replace('\\n', "\n", $account['private_key']);

        return $account;
    }

    private function accessToken(string $credentials): string
    {
        $account = $this->account($credentials);
        $key = 'fcm:oauth:'.hash('sha256', $account['client_email'].$account['private_key']);

        return Cache::remember($key, now()->addMinutes(50), function () use ($account) {
            $now = time();
            $assertion = JWT::encode([
                'iss' => $account['client_email'],
                'scope' => 'https://www.googleapis.com/auth/firebase.messaging',
                'aud' => self::TOKEN_URL,
                'iat' => $now,
                'exp' => $now + 3600,
            ], $account['private_key'], 'RS256');

            $response = Http::asForm()->timeout(10)->post(self::TOKEN_URL, [
                'grant_type' => 'urn:ietf:params:oauth:grant-type:jwt-bearer',
                'assertion' => $assertion,
            ]);
            $token = $response->json('access_token');
            if (! $response->successful() || ! is_string($token) || $token === '') {
                // Google's error code (e.g. invalid_grant: the key was deleted or the clock is off) is not secret.
                throw new RuntimeException(sprintf('Google refused the key (%d %s).', $response->status(), (string) $response->json('error', 'no error code')));
            }

            return $token;
        });
    }

    private function deliver(Tenant $tenant, string $project, string $path, array $tokens, array $payload): void
    {
        $sent = $failed = $gone = 0;
        try {
            $accessToken = $this->accessToken($path);
        } catch (Throwable $e) {
            Log::warning('FCM authentication failed', ['reason' => $e->getMessage()]);
            $this->count($tenant, 0, count($tokens), 0);

            return;
        }

        $endpoint = 'https://fcm.googleapis.com/v1/projects/'.rawurlencode($project).'/messages:send';
        foreach ($tokens as $token) {
            try {
                $response = Http::withToken($accessToken)->timeout(10)->post($endpoint, [
                    'message' => ['token' => $token] + $payload,
                ]);
                if ($response->successful()) {
                    $sent++;

                    continue;
                }

                $code = null;
                foreach ((array) $response->json('error.details') as $detail) {
                    if (($detail['@type'] ?? null) === 'type.googleapis.com/google.firebase.fcm.v1.FcmError') {
                        $code = $detail['errorCode'] ?? null;
                    }
                }
                $reason = (string) $response->json('error.message', '');
                // Google's own words say why: a dead phone, a bad token or a bad message.
                Log::warning('FCM push failed', ['status' => $response->status(), 'code' => $code ?? $response->json('error.status'), 'reason' => mb_substr($reason, 0, 200)]);
                // A phone that uninstalled the app, or a token that is not an FCM token at all, will never work.
                if ($code === 'UNREGISTERED' || ($code === 'INVALID_ARGUMENT' && str_contains(strtolower($reason), 'registration token'))) {
                    $this->removeToken($tenant, $token);
                    $gone++;
                }
            } catch (Throwable $e) {
                Log::warning('FCM delivery failed', ['exception' => $e::class]);
            }
            $failed++;
        }
        $this->count($tenant, $sent, $failed, $gone);
    }

    private function removeToken(Tenant $tenant, string $token): void
    {
        $previous = $this->tenancy->current();
        try {
            $this->tenancy->initialize($tenant);
            DeviceToken::query()->where('token', $token)->delete();
        } finally {
            if ($previous) {
                $this->tenancy->initialize($previous);
            } else {
                $this->tenancy->end();
            }
        }
    }

    private function count(Tenant $tenant, int $sent, int $failed, int $gone): void
    {
        try {
            app(PushStats::class)->add($tenant->id, $sent, $failed, $gone);
        } catch (Throwable $e) {
            report($e);
        }
    }
}
