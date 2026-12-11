<?php

namespace App\Http\Controllers\Api\V1\Tenant;

use App\Http\Controllers\Controller;
use App\Models\Department;
use App\Models\DeviceToken;
use App\Models\User;
use App\Notifications\AppNotification;
use App\Notifications\Channels\FcmPushChannel;
use App\Services\AuditTrail;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Notifications\DatabaseNotification;
use Illuminate\Support\Facades\Log;
use Illuminate\Validation\Rule;

/**
 * In-app notifications, push token registration and admin announcements.
 */
class NotificationController extends Controller
{
    public function index(Request $request): JsonResponse
    {
        $user = $request->user();
        $items = $user->notifications()->latest()->limit(100)->get()->map(fn (DatabaseNotification $n) => $this->present($n));

        return response()->json(['data' => $items, 'unread' => $user->unreadNotifications()->count()]);
    }

    /**
     * One notification in full; opening it marks it read.
     */
    public function show(Request $request, string $id): JsonResponse
    {
        $notification = $request->user()->notifications()->whereKey($id)->firstOrFail();
        $notification->markAsRead();

        return response()->json(['data' => $this->present($notification), 'unread' => $request->user()->unreadNotifications()->count()]);
    }

    /**
     * @return array{id: string, kind: string, data: array<string, mixed>, read: bool, created_at: string}
     */
    private function present(DatabaseNotification $n): array
    {
        return ['id' => $n->id, 'kind' => $n->type, 'data' => $n->data, 'read' => $n->read_at !== null, 'created_at' => $n->created_at->toIso8601String()];
    }

    public function read(Request $request, string $id): JsonResponse
    {
        $request->user()->notifications()->whereKey($id)->update(['read_at' => now()]);

        return response()->json(['unread' => $request->user()->unreadNotifications()->count()]);
    }

    public function readAll(Request $request): JsonResponse
    {
        $request->user()->unreadNotifications()->update(['read_at' => now()]);

        return response()->json(['unread' => 0]);
    }

    /**
     * The mobile app registers its push token after sign-in.
     */
    /**
     * Saves the phone's push token. `push` says whether the server can push to it
     * right now; when it cannot, the app shows new notifications itself.
     */
    public function registerDevice(Request $request, FcmPushChannel $fcm): JsonResponse
    {
        $data = $request->validate([
            'token' => ['required', 'string', 'max:255', 'regex:/^(?:(?:ExponentPushToken|ExpoPushToken)\[.+\]|[A-Za-z0-9_:-]{32,255})$/D'],
            'platform' => ['nullable', Rule::in(['ios', 'android', 'web'])],
        ]);
        DeviceToken::query()->updateOrCreate(['token' => $data['token']], [
            'user_id' => $request->user()->id, 'platform' => $data['platform'] ?? null, 'last_seen_at' => now(),
        ]);

        return response()->json(['registered' => true, 'push' => $fcm->ready()]);
    }

    /**
     * What a browser needs to receive notifications with the page closed: the
     * Firebase web app's public settings. Nothing here is secret.
     */
    public function webPush(): JsonResponse
    {
        $web = (array) config('services.fcm.web');
        $project = config('services.fcm.project_id');
        $ready = $project && config('services.fcm.credentials')
            && collect(['api_key', 'app_id', 'sender_id', 'vapid_key'])->every(fn (string $key) => filled($web[$key] ?? null));
        if (! $ready) {
            return response()->json(['enabled' => false]);
        }

        return response()->json([
            'enabled' => true,
            'firebase' => ['apiKey' => $web['api_key'], 'appId' => $web['app_id'], 'messagingSenderId' => (string) $web['sender_id'], 'projectId' => $project],
            'vapid_key' => $web['vapid_key'],
        ]);
    }

    /**
     * A browser could not turn notifications on: why, for the server log (no tokens).
     */
    public function reportWebPush(Request $request): JsonResponse
    {
        $data = $request->validate([
            'stage' => ['required', 'string', 'max:40'],
            'detail' => ['nullable', 'string', 'max:300'],
            'permission' => ['nullable', 'string', 'max:20'],
            'home_screen' => ['nullable', 'boolean'],
        ]);
        Log::warning('Web push setup failed', $data + ['user_agent' => mb_substr((string) $request->userAgent(), 0, 200)]);

        return response()->json(['logged' => true]);
    }

    public function unregisterDevice(Request $request): JsonResponse
    {
        DeviceToken::query()->where('user_id', $request->user()->id)->where('token', (string) $request->input('token'))->delete();

        return response()->json(['registered' => false]);
    }

    /**
     * Admin "Push Notifications": an announcement to everyone, departments or people.
     */
    public function broadcast(Request $request): JsonResponse
    {
        $data = $request->validate([
            'title' => ['required', 'string', 'max:100'],
            'body' => ['required', 'string', 'max:500'],
            'department_ids' => ['nullable', 'array'],
            'department_ids.*' => ['integer'],
            'user_ids' => ['nullable', 'array'],
            'user_ids.*' => ['integer'],
        ]);
        $recipients = User::query()->active()
            ->when($data['department_ids'] ?? null, fn ($q, $ids) => $q->whereIn('department_id', Department::descendantIdsOf($ids)))
            ->when($data['user_ids'] ?? null, fn ($q, $ids) => $q->whereIn('id', $ids))
            ->get();
        $notification = new AppNotification('announcement', $data['title'], $data['body'], ['screen' => 'notifications', 'from' => $request->user()->name], translate: false);
        foreach ($recipients as $user) {
            $user->notify($notification);
        }

        app(AuditTrail::class)->record('announcement.sent', null, null, [
            'title' => $data['title'], 'body' => $data['body'], 'department_ids' => $data['department_ids'] ?? null,
            'user_ids' => $data['user_ids'] ?? null, 'sent_to' => $recipients->count(),
        ], $data['title']);

        return response()->json(['sent_to' => $recipients->count()]);
    }
}
