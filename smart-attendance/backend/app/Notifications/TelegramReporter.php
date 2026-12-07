<?php

namespace App\Notifications;

use App\Models\AttendancePunch;
use App\Models\User;
use App\Services\TenantSettings;
use Illuminate\Support\Facades\Http;

/**
 * Optional real-time alerts to a company Telegram group (punches and request
 * decisions), configured in Settings with a bot token and chat id.
 */
class TelegramReporter
{
    public function __construct(private TenantSettings $settings) {}

    public function punch(User $user, AttendancePunch $punch): void
    {
        if (! $this->enabled('punch')) {
            return;
        }
        $icon = $punch->type->value === 'in' ? '🟢' : '🔴';
        $time = $punch->punched_at->setTimezone($this->settings->timezone())->format('H:i');
        $status = in_array($punch->status, ['late', 'early'], true) ? ' — '.strtoupper($punch->status) : '';
        $place = $punch->location?->code ?? $punch->location?->name ?? $punch->mode->value;
        $reason = $punch->status === 'late' && $punch->note ? "\nReason: {$punch->note}" : '';
        $this->send("{$icon} {$user->name} ({$user->employee_code}) clocked ".($punch->type->value === 'in' ? 'in' : 'out')." at {$time} · {$place}{$status}{$reason}");
    }

    public function message(string $event, string $text): void
    {
        if ($this->enabled($event)) {
            $this->send($text);
        }
    }

    private function enabled(string $event): bool
    {
        return (bool) $this->settings->get('telegram_bot_token')
            && (bool) $this->settings->get('telegram_chat_id')
            && in_array($event, (array) ($this->settings->get('telegram_events') ?? ['punch', 'request']), true);
    }

    private function send(string $text): void
    {
        $token = (string) $this->settings->get('telegram_bot_token');
        $chat = (string) $this->settings->get('telegram_chat_id');
        defer(fn () => Http::timeout(8)->asJson()->post("https://api.telegram.org/bot{$token}/sendMessage", ['chat_id' => $chat, 'text' => $text]));
    }
}
