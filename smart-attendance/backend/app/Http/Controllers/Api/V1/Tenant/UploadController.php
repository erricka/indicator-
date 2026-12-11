<?php

namespace App\Http\Controllers\Api\V1\Tenant;

use App\Http\Controllers\Controller;
use App\Services\FileStore;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

class UploadController extends Controller
{
    /**
     * A signed link to upload one file straight to storage. The app PUTs the file there,
     * then sends the returned `key` with its request (e.g. `attachment_key` on a leave request).
     */
    public function store(Request $request, FileStore $files): JsonResponse
    {
        $data = $request->validate([
            'purpose' => ['required', Rule::in(array_keys(FileStore::PURPOSES))],
            'content_type' => ['required', 'string', 'max:100'],
            'size' => ['required', 'integer', 'min:1'],
        ]);

        return response()->json(['data' => $files->ticket($request->user(), $data['purpose'], strtolower($data['content_type']), (int) $data['size'])], 201);
    }
}
