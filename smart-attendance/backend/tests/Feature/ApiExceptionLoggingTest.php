<?php

namespace Tests\Feature;

use App\Exceptions\ApiException;
use Illuminate\Contracts\Debug\ExceptionHandler;
use Illuminate\Support\Facades\Log;
use Tests\TestCase;

class ApiExceptionLoggingTest extends TestCase
{
    public function test_refusals_are_not_logged_but_server_failures_are(): void
    {
        Log::spy();
        $handler = $this->app->make(ExceptionHandler::class);

        $handler->report(new ApiException('OUTSIDE_AREA', 'You are outside.', 422));
        Log::shouldNotHaveReceived('error');

        $handler->report(new ApiException('UPLOAD_FAILED', 'The file could not be saved. Try again.', 503));
        Log::shouldHaveReceived('error')->once();
    }
}
