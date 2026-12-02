<!doctype html>
<html lang="{{ app()->getLocale() }}">
<body style="margin:0;padding:24px;background:#f5f6f8;font-family:Arial,'Kantumruy Pro',sans-serif;color:#16181d">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:480px;margin:0 auto;background:#ffffff;border-radius:12px;padding:28px">
    <tr><td>
      <p style="margin:0 0 4px;font-size:13px;color:#6b7280">{{ $company }}</p>
      <h1 style="margin:0 0 16px;font-size:20px">{{ __('Reset your password') }}</h1>
      <p style="margin:0 0 16px;font-size:15px">{{ __('Hello :name, enter this code in the app to choose a new password:', ['name' => $name]) }}</p>
      <p style="margin:0 0 16px;font-size:32px;font-weight:bold;letter-spacing:6px">{{ $code }}</p>
      <p style="margin:0;font-size:13px;color:#6b7280">{{ __('The code works once, for :minutes minutes. If you did not ask for it, you can ignore this email; your password stays the same.', ['minutes' => $minutes]) }}</p>
    </td></tr>
  </table>
</body>
</html>
