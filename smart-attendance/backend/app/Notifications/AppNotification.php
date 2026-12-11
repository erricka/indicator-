<?php

namespace App\Notifications;

use App\Notifications\Channels\ExpoPushChannel;
use App\Notifications\Channels\FcmPushChannel;
use Illuminate\Notifications\Notification;

/**
 * A message for a company user: stored for the in-app list and pushed to
 * their phone. `data.screen` tells the app where to open.
 */
class AppNotification extends Notification
{
    /**
     * @param  array<string, mixed>  $data
     */
    public function __construct(
        public string $kind,
        public string $title,
        public string $body,
        public array $data = [],
        public bool $push = true,
        public array $replace = [],
        public bool $translate = true,
    ) {}

    /**
     * Title and body in the recipient's language. Laravel sends each
     * notification inside the recipient's preferred locale, so `__()` and any
     * closures in `$replace` render in their language.
     *
     * @return array{title: string, body: string}
     */
    private function text(): array
    {
        if (! $this->translate) {
            return ['title' => $this->title, 'body' => $this->body];
        }
        $replace = array_map(fn ($v) => (string) value($v), $this->replace);

        return ['title' => __($this->title, $replace), 'body' => __($this->body, $replace)];
    }

    /**
     * @return list<string>
     */
    public function via(object $notifiable): array
    {
        return $this->push ? ['database', FcmPushChannel::class, ExpoPushChannel::class] : ['database'];
    }

    /**
     * @return array<string, mixed>
     */
    public function toArray(object $notifiable): array
    {
        return ['kind' => $this->kind] + $this->text() + $this->data;
    }

    /**
     * @return array{title: string, body: string, data: array<string, mixed>}
     */
    public function toExpo(object $notifiable): array
    {
        // The id lets the app open this notification in full when the push is tapped.
        return $this->text() + ['data' => ['kind' => $this->kind, 'notification_id' => (string) $this->id] + $this->data];
    }

    public function databaseType(object $notifiable): string
    {
        return $this->kind;
    }
}
