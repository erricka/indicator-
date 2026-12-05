<?php

namespace App\Exceptions;

use Illuminate\Http\JsonResponse;
use RuntimeException;

/**
 * A business-rule failure the apps can show as-is, e.g. "OUTSIDE_AREA".
 */
class ApiException extends RuntimeException
{
    /**
     * The message is an English translation key; it is shown in the caller's
     * language (Accept-Language), with `:placeholders` filled from `$replace`.
     *
     * @param  array<string, string|int|float|null>  $replace
     */
    public function __construct(public readonly string $errorCode, string $message, public readonly int $status = 422, array $replace = [])
    {
        parent::__construct(__($message, array_map(fn ($v) => (string) $v, $replace)));
    }

    /**
     * Refusals such as "outside the area" are normal and would bury real problems
     * in the server log, so only server-side failures (5xx) are logged.
     */
    public function report(): bool
    {
        return $this->status < 500;
    }

    public function render(): JsonResponse
    {
        return response()->json(['error' => $this->errorCode, 'message' => $this->getMessage()], $this->status);
    }
}
