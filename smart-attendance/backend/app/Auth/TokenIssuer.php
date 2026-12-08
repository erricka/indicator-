<?php

namespace App\Auth;

use App\Models\RefreshToken;
use App\Models\SuperAdmin;
use App\Models\Tenant;
use App\Models\User;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;

/**
 * Issues OAuth2-style token responses: a JWT access token plus an opaque,
 * rotating refresh token. Reusing a rotated refresh token revokes the whole
 * family (stolen-token detection).
 */
class TokenIssuer
{
    public function __construct(private JwtService $jwt) {}

    /**
     * @return array{access_token: string, token_type: string, expires_in: int, refresh_token: string}
     */
    public function forTenantUser(Tenant $tenant, User $user, ?string $client, ?string $ip, ?string $userAgent, ?string $familyId = null, ?string $deviceHash = null, ?string $device = null): array
    {
        $access = $this->jwt->issue([
            'sub' => (string) $user->id,
            'typ' => 'tenant',
            'tid' => $tenant->id,
            'tcode' => $tenant->code,
            'role' => $user->role->value,
            'name' => $user->name,
        ] + ($client !== null ? ['cl' => $client] : []) + ($deviceHash !== null ? ['pv' => true] : []) + ($device !== null ? ['dv' => $device] : []));

        return $this->response($access, $this->newRefreshToken('tenant', $tenant->id, $user->id, $client, $ip, $userAgent, $familyId, $deviceHash, $device));
    }

    /**
     * @return array{access_token: string, token_type: string, expires_in: int, refresh_token: string}
     */
    public function forSuperAdmin(SuperAdmin $admin, ?string $client, ?string $ip, ?string $userAgent, ?string $familyId = null): array
    {
        $access = $this->jwt->issue([
            'sub' => (string) $admin->id,
            'typ' => 'central',
            'role' => 'super_admin',
            'name' => $admin->name,
        ]);

        return $this->response($access, $this->newRefreshToken('central', 'central', $admin->id, $client, $ip, $userAgent, $familyId));
    }

    /**
     * Splits "<scope>.<secret>" where scope is a tenant id or "central".
     *
     * @return array{0: string, 1: string}
     */
    public function parse(string $refreshToken): array
    {
        $parts = explode('.', $refreshToken, 2);
        if (count($parts) !== 2 || $parts[0] === '' || $parts[1] === '') {
            throw ValidationException::withMessages(['refresh_token' => 'The refresh token is invalid.']);
        }

        return [$parts[0], $parts[1]];
    }

    /**
     * Consumes a refresh token on the given connection and returns its record.
     * Throws if it is unknown, expired, or already used (then the family is revoked).
     */
    public function consume(string $connection, string $secret): RefreshToken
    {
        $result = DB::connection($connection)->transaction(function () use ($connection, $secret) {
            /** @var RefreshToken|null $record */
            $record = RefreshToken::on($connection)->where('token_hash', hash('sha256', $secret))->lockForUpdate()->first();
            if ($record === null || $record->expires_at->isPast()) {
                return 'invalid';
            }
            if ($record->revoked_at !== null) {
                return $record;
            }
            $record->forceFill(['revoked_at' => now()])->save();

            return ['consumed' => $record];
        });

        if ($result === 'invalid') {
            throw ValidationException::withMessages(['refresh_token' => 'The refresh token is invalid or expired.']);
        }
        if ($result instanceof RefreshToken) {
            // A rotated token came back: assume it was stolen and end the whole session family.
            // Done outside the transaction above so the exception cannot roll it back.
            RefreshToken::on($connection)->where('family_id', $result->family_id)->whereNull('revoked_at')->update(['revoked_at' => now()]);
            throw ValidationException::withMessages(['refresh_token' => 'The refresh token was already used. Please sign in again.']);
        }

        return $result['consumed'];
    }

    public function revokeFamily(string $connection, string $secret): void
    {
        $record = RefreshToken::on($connection)->where('token_hash', hash('sha256', $secret))->first();
        if ($record !== null) {
            RefreshToken::on($connection)->where('family_id', $record->family_id)->whereNull('revoked_at')->update(['revoked_at' => now()]);
        }
    }

    public function revokeAllFor(string $connection, int $userId): void
    {
        RefreshToken::on($connection)->where('user_id', $userId)->whereNull('revoked_at')->update(['revoked_at' => now()]);
    }

    private function newRefreshToken(string $connection, string $scope, int $userId, ?string $client, ?string $ip, ?string $userAgent, ?string $familyId, ?string $deviceHash = null, ?string $device = null): string
    {
        $secret = Str::random(64);
        RefreshToken::on($connection)->create([
            'user_id' => $userId,
            'token_hash' => hash('sha256', $secret),
            'family_id' => $familyId ?? (string) Str::uuid(),
            'expires_at' => now()->addDays((int) config('jwt.refresh_ttl_days')),
            'client' => $client,
            'ip' => $ip,
            'user_agent' => $userAgent !== null ? Str::limit($userAgent, 250, '') : null,
        ] + ($deviceHash !== null ? ['device_hash' => $deviceHash] : []) + ($device !== null ? ['device' => $device] : []));

        return $scope.'.'.$secret;
    }

    /**
     * @param  array{token: string, expires_in: int}  $access
     * @return array{access_token: string, token_type: string, expires_in: int, refresh_token: string}
     */
    private function response(array $access, string $refreshToken): array
    {
        return [
            'access_token' => $access['token'],
            'token_type' => 'Bearer',
            'expires_in' => $access['expires_in'],
            'refresh_token' => $refreshToken,
        ];
    }
}
