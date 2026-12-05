<?php

namespace App\Mail;

use Illuminate\Bus\Queueable;
use Illuminate\Mail\Mailable;
use Illuminate\Mail\Mailables\Content;
use Illuminate\Mail\Mailables\Envelope;
use Illuminate\Queue\SerializesModels;

/**
 * The six-digit code someone asked for on the sign-in screen.
 */
class PasswordResetCode extends Mailable
{
    use Queueable, SerializesModels;

    public function __construct(public string $code, public string $name, public string $company, public int $minutes) {}

    public function envelope(): Envelope
    {
        return new Envelope(subject: __('Your KHCOLO Atten password code: :code', ['code' => $this->code]));
    }

    public function content(): Content
    {
        return new Content(view: 'mail.password-code');
    }
}
