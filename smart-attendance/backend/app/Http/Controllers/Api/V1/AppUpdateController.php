<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Illuminate\Support\Str;

/**
 * Keeps the installed phone app up to date without reinstalling.
 *
 * Every deploy builds the app's code for Android (see infrastructure/render) into
 * public/updates/{runtime version}/: the app downloads it on start-up (Expo Updates
 * protocol, version 1) and switches to it. Changes to the app's native parts need
 * a new install; `latest` tells the app when one is out and where to get it.
 */
class AppUpdateController extends Controller
{
    /**
     * The Expo Updates manifest for the app's platform and runtime version.
     */
    public function manifest(Request $request): Response
    {
        $runtime = (string) $request->header('expo-runtime-version', $request->query('runtime-version', ''));
        $platform = (string) $request->header('expo-platform', $request->query('platform', ''));
        $update = $platform === 'android' && preg_match('/^[A-Za-z0-9._-]{1,40}$/', $runtime) ? $this->update($runtime) : null;

        if ($update === null || $update['id'] === $request->header('expo-current-update-id')) {
            return $this->multipart(['directive' => ['type' => 'noUpdateAvailable']]);
        }

        $base = rtrim($request->getSchemeAndHttpHost(), '/')."/updates/{$runtime}/";
        $asset = fn (array $a) => [
            'hash' => $a['hash'], 'key' => $a['key'], 'contentType' => $a['contentType'],
            'fileExtension' => $a['fileExtension'], 'url' => $base.$a['path'],
        ];

        return $this->multipart([
            'manifest' => [
                'id' => $update['id'],
                'createdAt' => $update['createdAt'],
                'runtimeVersion' => $runtime,
                'launchAsset' => $asset($update['launchAsset']),
                'assets' => array_map($asset, $update['assets']),
                'metadata' => (object) [],
                'extra' => ['expoClient' => $update['expoClient'] ?? (object) []],
            ],
            'extensions' => ['assetRequestHeaders' => (object) []],
        ]);
    }

    /**
     * The newest app the server has: when its runtime version is above the installed
     * app's, the app asks the person to install the new version from this link.
     */
    public function latest(): JsonResponse
    {
        $current = $this->read(config('services.app_updates.path').'/current.json');

        return response()->json([
            'runtime_version' => $current['runtimeVersion'] ?? null,
            'android_url' => config('services.app_updates.android_url'),
        ]);
    }

    /**
     * @return array<string, mixed>|null
     */
    private function update(string $runtime): ?array
    {
        $update = $this->read(config('services.app_updates.path')."/{$runtime}/update.json");

        return isset($update['id'], $update['launchAsset'], $update['assets']) ? $update : null;
    }

    /**
     * @return array<string, mixed>|null
     */
    private function read(string $file): ?array
    {
        if (! is_file($file)) {
            return null;
        }
        $data = json_decode((string) file_get_contents($file), true);

        return is_array($data) ? $data : null;
    }

    /**
     * @param  array<string, mixed>  $parts
     */
    private function multipart(array $parts): Response
    {
        $boundary = 'khcolo-'.Str::random(24);
        $body = '';
        foreach ($parts as $name => $json) {
            $body .= "--{$boundary}\r\nContent-Type: application/json; charset=utf-8\r\nContent-Disposition: form-data; name=\"{$name}\"\r\n\r\n"
                .json_encode($json, JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR)."\r\n";
        }
        $body .= "--{$boundary}--\r\n";

        return response($body, 200, [
            'Content-Type' => "multipart/mixed; boundary={$boundary}",
            'expo-protocol-version' => '1',
            'expo-sfv-version' => '0',
            'Cache-Control' => 'private, max-age=0',
        ]);
    }
}
