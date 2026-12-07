<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Owner portal users: the owner, who manages everything including these users, and
 * sub-admins, who only do what the owner allows for the companies the owner gives them.
 * Everyone who could sign in before was an owner, and stays one.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('super_admins', function (Blueprint $table) {
            $table->string('role', 20)->default('sub_admin')->after('password');
            $table->jsonb('permissions')->default('[]')->after('role');
            $table->boolean('all_tenants')->default(false)->after('permissions');
            $table->string('status', 20)->default('active')->after('all_tenants');
            $table->foreignId('created_by')->nullable()->after('status')->constrained('super_admins')->nullOnDelete();
        });
        DB::table('super_admins')->update(['role' => 'owner', 'all_tenants' => true]);

        Schema::create('super_admin_tenant', function (Blueprint $table) {
            $table->foreignId('super_admin_id')->constrained('super_admins')->cascadeOnDelete();
            $table->foreignUuid('tenant_id')->constrained('tenants')->cascadeOnDelete();
            $table->primary(['super_admin_id', 'tenant_id']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('super_admin_tenant');
        Schema::table('super_admins', function (Blueprint $table) {
            $table->dropConstrainedForeignId('created_by');
            $table->dropColumn(['role', 'permissions', 'all_tenants', 'status']);
        });
    }
};
