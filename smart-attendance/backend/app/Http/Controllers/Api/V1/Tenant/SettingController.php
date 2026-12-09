<?php

namespace App\Http\Controllers\Api\V1\Tenant;

use App\Enums\CheckinVerification;
use App\Enums\LeaveApproval;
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
        // Every field is always sent, also the ones a company has never saved.
        $all = $settings->all() + ['telegram_chat_id' => null];
        $all['half_days'] = $settings->halfDays();
        $all['afternoon_days'] = $settings->afternoonDays();
        ['methods' => $all['checkin_methods'], 'require_all' => $all['checkin_require_all']] = $settings->checkinMethods();
        $all['checkin_verification'] = $settings->verification()->value;
        $all['telegram_bot_token'] = empty($all['telegram_bot_token']) ? null : '••••••';

        return response()->json(['data' => $all, 'company' => ['name' => $tenancy->tenant()->name, 'code' => $tenancy->tenant()->code, 'timezone' => $tenancy->tenant()->timezone]]);
    }

    public function update(Request $request, TenantSettings $settings): JsonResponse
    {
        $data = $request->validate([
            'weekend_days' => ['sometimes', 'array', 'max:6'],
            'weekend_days.*' => ['integer', 'between:0,6'],
            'half_days' => ['sometimes', 'array', 'max:7'],
            'half_days.*' => ['integer', 'between:0,6'],
            'afternoon_days' => ['sometimes', 'array', 'max:7'],
            'afternoon_days.*' => ['integer', 'between:0,6'],
            'checkin_verification' => ['sometimes', new Enum(CheckinVerification::class)],
            'checkin_methods' => ['sometimes', 'array', 'min:1'],
            'checkin_methods.*' => ['distinct', Rule::in(TenantSettings::CHECKIN_METHODS)],
            'checkin_require_all' => ['sometimes', 'boolean'],
            'max_gps_accuracy_meters' => ['sometimes', 'integer', 'min:10', 'max:500'],
            'leave_reset_basis' => ['sometimes', new Enum(LeaveResetBasis::class)],
            'leave_approval' => ['sometimes', new Enum(LeaveApproval::class)],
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
        if (isset($data['checkin_methods']) || isset($data['checkin_require_all'])) {
            // Ticked methods win; the single choice is kept in step for older app versions.
            $methods = array_values(array_intersect(TenantSettings::CHECKIN_METHODS, $data['checkin_methods'] ?? $settings->checkinMethods()['methods']));
            $all = count($methods) > 1 && (bool) ($data['checkin_require_all'] ?? $settings->checkinMethods()['require_all']);
            $data = ['checkin_methods' => $methods, 'checkin_require_all' => $all, 'checkin_verification' => TenantSettings::legacyVerification($methods, $all)->value] + $data;
        } elseif (isset($data['checkin_verification'])) {
            // An older client chose one option: drop the ticked list so that choice applies as is.
            $data['checkin_methods'] = null;
            $data['checkin_require_all'] = null;
        }
        // A day is a full working day, a morning, an afternoon or a weekend day: never two of these.
        $weekend = $data['weekend_days'] ?? $settings->weekendDays();
        if (isset($data['half_days'])) {
            $data['half_days'] = array_values(array_unique(array_diff(array_map('intval', $data['half_days']), $weekend)));
        }
        if (isset($data['afternoon_days'])) {
            $data['afternoon_days'] = array_values(array_unique(array_diff(array_map('intval', $data['afternoon_days']), $weekend, $data['half_days'] ?? $settings->halfDays())));
        }
        $settings->put($data);

        return $this->show($settings, app(TenantManager::class));
    }
}
