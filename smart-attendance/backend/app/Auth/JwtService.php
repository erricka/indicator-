<?php

namespace App\Auth;

use Firebase\JWT\JWT;
use Firebase\JWT\Key;
use Illuminate\Support\Str;
use RuntimeException;
use stdClass;

/**
 * Signs and verifies RS256 access tokens. The public key is published as a
 * JWKS document so other company systems can accept the same token (SSO).
 */
class JwtService
{
    private ?string $privateKey = null;

    private ?string $publicKey = null;

    /**
     * @param  array<string, mixed>  $claims
     * @return array{token: string, expires_in: int}
     */
    public function issue(array $claims): array
    {
        $ttl = (int) config('jwt.access_ttl');
        $now = time();
        $payload = array_merge([
            'iss' => config('jwt.issuer'),
            'aud' => config('jwt.audience'),
            'iat' => $now,
            'nbf' => $now,
            'exp' => $now + $ttl,
            'jti' => (string) Str::uuid(),
        ], $claims);

        return [
            'token' => JWT::encode($payload, $this->privateKey(), 'RS256', $this->keyId()),
            'expires_in' => $ttl,
        ];
    }

    /**
     * Verifies signature, expiry, issuer and audience.
     */
    public function decode(string $token): stdClass
    {
        $claims = JWT::decode($token, new Key($this->publicKey(), 'RS256'));
        if (($claims->iss ?? null) !== config('jwt.issuer') || ($claims->aud ?? null) !== config('jwt.audience')) {
            throw new RuntimeException('Token issuer or audience mismatch.');
        }

        return $claims;
    }

    /**
     * Public key set for SSO consumers (RFC 7517).
     *
     * @return array{keys: list<array<string, string>>}
     */
    public function jwks(): array
    {
        $details = openssl_pkey_get_details(openssl_pkey_get_public($this->publicKey()));
        $b64 = fn (string $bin): string => rtrim(strtr(base64_encode($bin), '+/', '-_'), '=');

        return ['keys' => [[
            'kty' => 'RSA',
            'use' => 'sig',
            'alg' => 'RS256',
            'kid' => $this->keyId(),
            'n' => $b64($details['rsa']['n']),
            'e' => $b64($details['rsa']['e']),
        ]]];
    }

    public function keyId(): string
    {
        return substr(hash('sha256', $this->publicKey()), 0, 16);
    }

    private function privateKey(): string
    {
        return $this->privateKey ??= $this->load('private_key', 'private.pem');
    }

    private function publicKey(): string
    {
        return $this->publicKey ??= $this->load('public_key', 'public.pem');
    }

    private function load(string $configKey, string $file): string
    {
        $value = config("jwt.{$configKey}");
        if (is_string($value) && $value !== '') {
            return str_contains($value, '-----BEGIN') ? $value : (string) base64_decode($value, true);
        }
        $path = config('jwt.key_path').DIRECTORY_SEPARATOR.$file;
        if (! is_file($path)) {
            throw new RuntimeException('JWT keys are missing. Run `php artisan jwt:keys`.');
        }

        return (string) file_get_contents($path);
    }
}
