<?php

namespace App\Models;

use App\Enums\Permission;
use App\Enums\Role;
use App\Models\Concerns\Audited;
use App\Models\Concerns\StoresTimesInUtc;
use App\Services\EmploymentHistory;
use App\Support\PhoneNumber;
use Database\Factories\UserFactory;
use Illuminate\Contracts\Translation\HasLocalePreference;
use Illuminate\Database\Eloquent\Attributes\Connection;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Attributes\Hidden;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Casts\Attribute;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\BelongsToMany;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\SoftDeletes;
use Illuminate\Foundation\Auth\User as Authenticatable;
use Illuminate\Notifications\Notifiable;

/**
 * A person working for the tenant company (staff, supervisor or admin).
 *
 * @property int $id
 * @property string $employee_code
 * @property string $name
 * @property Role $role
 * @property ?int $department_id
 * @property array<string, mixed> $attendance_rules
 */
#[Connection('tenant')]
#[Fillable([
    'employee_code', 'name', 'email', 'phone', 'password', 'role', 'department_id', 'position',
    'shift_id', 'hire_date', 'status', 'language', 'attendance_rules', 'avatar_path', 'must_change_password',
])]
#[Hidden(['password'])]
class User extends Authenticatable implements HasLocalePreference
{
    /** @use HasFactory<UserFactory> */
    use Audited, HasFactory, Notifiable, SoftDeletes;

    use StoresTimesInUtc;

    public function auditName(): string
    {
        return 'employee';
    }

    /**
     * Job history follows every change to unit, position, role, shift and status.
     */
    protected static function booted(): void
    {
        static::created(fn (User $user) => app(EmploymentHistory::class)->started($user));
        static::updated(fn (User $user) => app(EmploymentHistory::class)->changed($user));
    }

    public function auditLabel(): ?string
    {
        return "{$this->name} ({$this->employee_code})";
    }

    /**
     * @return list<string>
     */
    public function auditIgnored(): array
    {
        return ['last_login_at', 'must_change_password'];
    }

    /**
     * @return array<string, string>
     */
    /**
     * Phone numbers are stored in international form (+855…), however they were typed.
     *
     * @return Attribute<?string, ?string>
     */
    protected function phone(): Attribute
    {
        return Attribute::make(set: fn (?string $value) => PhoneNumber::normalize($value));
    }

    protected function casts(): array
    {
        return [
            'password' => 'hashed',
            'role' => Role::class,
            'hire_date' => 'date',
            'attendance_rules' => 'array',
            'must_change_password' => 'boolean',
            'last_login_at' => 'datetime',
        ];
    }

    public function department(): BelongsTo
    {
        return $this->belongsTo(Department::class);
    }

    public function shift(): BelongsTo
    {
        return $this->belongsTo(Shift::class);
    }

    public function locations(): BelongsToMany
    {
        return $this->belongsToMany(Location::class);
    }

    public function punches(): HasMany
    {
        return $this->hasMany(AttendancePunch::class);
    }

    public function deviceTokens(): HasMany
    {
        return $this->hasMany(DeviceToken::class);
    }

    public function leaveBalances(): HasMany
    {
        return $this->hasMany(LeaveBalance::class);
    }

    public function hasPermission(Permission $permission): bool
    {
        return $this->role->can($permission);
    }

    /**
     * Staff have no password to sign in with: they scan the sign-in QR code their
     * supervisor (or HR) shows them. Supervisors and admins sign in with a password.
     */
    public function signsInWithQrOnly(): bool
    {
        return $this->role === Role::Staff;
    }

    public function isAdmin(): bool
    {
        return $this->role === Role::Admin;
    }

    /**
     * Departments this person heads, including all their sub-departments.
     *
     * @return list<int>
     */
    public function managedDepartmentIds(): array
    {
        $roots = Department::query()->where('head_user_id', $this->id)->pluck('id')->all();
        if ($this->role === Role::Supervisor && $this->department_id && ! in_array($this->department_id, $roots, true)) {
            $roots[] = $this->department_id;
        }

        return Department::descendantIdsOf($roots);
    }

    /**
     * Whether this person may act on (approve for, edit, report on) another person.
     */
    public function manages(User $employee): bool
    {
        if ($this->isAdmin()) {
            return true;
        }

        return $employee->id !== $this->id
            && $employee->department_id !== null
            && in_array($employee->department_id, $this->managedDepartmentIds(), true);
    }

    /**
     * Restrict a user query to the people the given user may see.
     *
     * @param  Builder<User>  $query
     */
    /**
     * Notifications are written in the person's chosen app language.
     */
    public function preferredLocale(): string
    {
        return $this->language === 'km' ? 'km' : 'en';
    }

    public function scopeVisibleTo(Builder $query, User $viewer): void
    {
        if ($viewer->isAdmin()) {
            return;
        }
        if ($viewer->hasPermission(Permission::ReportsViewDepartment)) {
            $query->where(fn (Builder $q) => $q->whereIn('department_id', $viewer->managedDepartmentIds())->orWhere('id', $viewer->id));

            return;
        }
        $query->whereKey($viewer->id);
    }

    /**
     * @param  Builder<User>  $query
     */
    public function scopeActive(Builder $query): void
    {
        $query->where('status', 'active');
    }

    /**
     * Expo push tokens for this person.
     *
     * @return list<string>
     */
    public function routeNotificationForExpo(): array
    {
        return $this->deviceTokens()->pluck('token')
            ->filter(fn (string $token) => str_starts_with($token, 'ExponentPushToken[') || str_starts_with($token, 'ExpoPushToken['))
            ->values()->all();
    }

    /** @return list<string> */
    public function routeNotificationForFcm(): array
    {
        return $this->deviceTokens()->pluck('token')
            ->filter(fn (string $token) => preg_match('/^[A-Za-z0-9_:-]{32,255}$/D', $token) === 1)
            ->values()->all();
    }
}
