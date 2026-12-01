<?php

namespace App\Http\Controllers\Api\V1\Tenant;

use App\Enums\CheckinVerification;
use App\Enums\LeaveResetBasis;
use App\Http\Controllers\Controller;
use App\Services\TenantSettings;
use App\Tenancy\TenantManager;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;
use Illuminate\Validation\Rules\Enum;

/**
 * Company settings: weekend days, check-in verification, GPS accuracy, leave
 * reset basis, selfie requirement, allowed work modes, Telegram alerts.
 */
class SettingController extends Controller
{
    public function show(TenantSettings $settings, TenantManager $tenancy): JsonResponse
    {
        $all = $settings->all();
        $all['telegram_bot_token'] = empty($all['telegram_bot_token']) ? null : '••••••';

        return response()->json(['data' => $all, 'company' => ['name' => $tenancy->tenant()->name, 'code' => $tenancy->tenant()->code, 'timezone' => $tenancy->tenant()->timezone]]);
    }

    public function update(Request $request, TenantSettings $settings): JsonResponse
    {
        $data = $request->validate([
            'weekend_days' => ['sometimes', 'array', 'max:6'],
            'weekend_days.*' => ['integer', 'between:0,6'],
            'checkin_verification' => ['sometimes', new Enum(CheckinVerification::class)],
            'max_gps_accuracy_meters' => ['sometimes', 'integer', 'min:10', 'max:500'],
            'leave_reset_basis' => ['sometimes', new Enum(LeaveResetBasis::class)],
            'require_selfie' => ['sometimes', 'boolean'],
            'allowed_modes' => ['sometimes', 'array', 'min:1'],
            'allowed_modes.*' => [Rule::in(['office', 'remote', 'field'])],
            'telegram_bot_token' => ['sometimes', 'nullable', 'string', 'max:100'],
            'telegram_chat_id' => ['sometimes', 'nullable', 'string', 'max:50'],
            'telegram_events' => ['sometimes', 'array'],
            'telegram_events.*' => [Rule::in(['punch', 'request'])],
            'holidays_auto_import' => ['sometimes', 'boolean'],
        ]);
        if (($data['telegram_bot_token'] ?? null) === '••••••') {
            unset($data['telegram_bot_token']);
        }
        $settings->put($data);

        return $this->show($settings, app(TenantManager::class));
    }
}
