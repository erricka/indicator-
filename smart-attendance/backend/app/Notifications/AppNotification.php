<?php

namespace App\Notifications;

use App\Notifications\Channels\ExpoPushChannel;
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
    ) {}

    /**
     * @return list<string>
     */
    public function via(object $notifiable): array
    {
        return $this->push ? ['database', ExpoPushChannel::class] : ['database'];
    }

    /**
     * @return array<string, mixed>
     */
    public function toArray(object $notifiable): array
    {
        return ['kind' => $this->kind, 'title' => $this->title, 'body' => $this->body] + $this->data;
    }

    /**
     * @return array{title: string, body: string, data: array<string, mixed>}
     */
    public function toExpo(object $notifiable): array
    {
        return ['title' => $this->title, 'body' => $this->body, 'data' => ['kind' => $this->kind] + $this->data];
    }

    public function databaseType(object $notifiable): string
    {
        return $this->kind;
    }
}
