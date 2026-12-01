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

    public function render(): JsonResponse
    {
        return response()->json(['error' => $this->errorCode, 'message' => $this->getMessage()], $this->status);
    }
}
