<?php

namespace Tests\Feature;

use App\Mail\PasswordResetCode;
use App\Models\AuditEntry;
use App\Models\User;
use Illuminate\Support\Facades\Mail;
use Illuminate\Testing\TestResponse;
use Tests\TestCase;

class PasswordResetTest extends TestCase
{
    private function ask(string $username, string $company = 'acme'): string
    {
        $sent = null;
        Mail::fake();
        $this->postJson('/api/v1/auth/password/forgot', ['company' => $company, 'username' => $username])
            ->assertOk()->assertJsonPath('code_length', 6);
        Mail::assertSent(PasswordResetCode::class, function (PasswordResetCode $mail) use (&$sent) {
            $sent = $mail->code;

            return true;
        });

        return (string) $sent;
    }

    private function reset(string $username, string $code, string $password = 'brand-new-pass'): TestResponse
    {
        return $this->postJson('/api/v1/auth/password/reset', [
            'company' => 'acme', 'username' => $username, 'code' => $code, 'password' => $password, 'password_confirmation' => $password,
        ]);
    }

    public function test_a_person_with_an_email_resets_their_password_with_a_code(): void
    {
        ['staff' => $staff] = $this->company();
        $staff->update(['email' => 'sokha@acme.test', 'must_change_password' => true, 'role' => 'supervisor']);
        $old = $this->postJson('/api/v1/auth/token', ['grant_type' => 'password', 'company' => 'acme', 'username' => 'KH-0241', 'password' => 'password-123'])->assertOk()->json('refresh_token');

        $code = $this->ask('kh-0241');
        $this->assertMatchesRegularExpression('/^\d{6}$/', $code);
        Mail::assertSent(PasswordResetCode::class, fn ($mail) => $mail->hasTo('sokha@acme.test'));

        $this->reset('KH-0241', $code === '000000' ? '111111' : '000000')->assertStatus(422)->assertJsonPath('error', 'INVALID_CODE');
        $this->reset('KH-0241', $code)->assertOk();
        $this->reset('KH-0241', $code, 'another-pass-1')->assertStatus(422);   // a code works once

        $this->postJson('/api/v1/auth/token', ['grant_type' => 'password', 'company' => 'acme', 'username' => 'KH-0241', 'password' => 'brand-new-pass'])->assertOk();
        $this->postJson('/api/v1/auth/token', ['grant_type' => 'refresh_token', 'refresh_token' => $old])->assertUnprocessable();   // signed out everywhere
        $this->assertFalse($staff->fresh()->must_change_password);
        $entry = AuditEntry::query()->where('action', 'employee.password_reset_by_code')->sole();
        $this->assertSame($staff->id, $entry->actor_id);
    }

    public function test_a_code_stops_working_after_five_wrong_tries_or_fifteen_minutes(): void
    {
        ['staff' => $staff] = $this->company();
        $staff->update(['email' => 'sokha@acme.test', 'role' => 'supervisor']);

        $code = $this->ask('sokha@acme.test');
        $wrong = $code === '123456' ? '654321' : '123456';
        foreach (range(1, 5) as $i) {
            $this->reset('KH-0241', $wrong)->assertStatus(422);
        }
        $this->reset('KH-0241', $code)->assertStatus(422);

        $this->travel(2)->minutes();   // past the one-minute wait between requests
        $code = $this->ask('KH-0241');
        $this->travel(16)->minutes();
        $this->reset('KH-0241', $code)->assertStatus(422);
    }

    public function test_without_an_email_hr_is_asked_and_the_answer_reveals_nothing(): void
    {
        ['staff' => $staff, 'admin' => $admin, 'supervisor' => $supervisor] = $this->company();
        $staff->update(['email' => null, 'role' => 'supervisor']);
        Mail::fake();

        $known = $this->postJson('/api/v1/auth/password/forgot', ['company' => 'acme', 'username' => 'KH-0241'])->assertOk()->json('message');
        $unknown = $this->postJson('/api/v1/auth/password/forgot', ['company' => 'acme', 'username' => 'NOBODY'])->assertOk()->json('message');
        $noCompany = $this->postJson('/api/v1/auth/password/forgot', ['company' => 'nope', 'username' => 'KH-0241'])->assertOk()->json('message');
        $this->assertSame($known, $unknown);
        $this->assertSame($known, $noCompany);

        Mail::assertNothingSent();
        // Admins and the head of the person's unit can reset passwords, so they are asked.
        $this->assertSame('password.help', $admin->notifications()->sole()->data['kind']);
        $this->assertStringContainsString('Sokha Kim', $supervisor->notifications()->sole()->data['body']);
        $this->assertSame(0, $staff->notifications()->count());

        // Asking again straight away does not message HR twice.
        $this->postJson('/api/v1/auth/password/forgot', ['company' => 'acme', 'username' => 'KH-0241'])->assertOk();
        $this->assertSame(1, $admin->notifications()->count());
    }

    public function test_a_production_server_that_cannot_send_email_asks_hr_instead(): void
    {
        ['staff' => $staff, 'admin' => $admin] = $this->company();
        $staff->update(['email' => 'sokha@acme.test', 'role' => 'supervisor']);
        Mail::fake();
        config(['mail.default' => 'log']);
        $this->app->detectEnvironment(fn () => 'production');

        $this->postJson('/api/v1/auth/password/forgot', ['company' => 'acme', 'username' => 'KH-0241'])->assertOk();

        Mail::assertNothingSent();
        $this->assertSame('password.help', $admin->notifications()->sole()->data['kind']);
    }

    public function test_disabled_accounts_get_nothing(): void
    {
        ['staff' => $staff, 'admin' => $admin] = $this->company();
        $staff->update(['email' => 'sokha@acme.test', 'status' => 'inactive', 'role' => 'supervisor']);
        Mail::fake();

        $this->postJson('/api/v1/auth/password/forgot', ['company' => 'acme', 'username' => 'KH-0241'])->assertOk();
        Mail::assertNothingSent();
        $this->assertSame(0, $admin->notifications()->count());
        $this->assertInstanceOf(User::class, $staff);
    }
}
