<?php

namespace App\Models;

use App\Models\Concerns\Audited;
use Database\Factories\DepartmentFactory;
use Illuminate\Database\Eloquent\Attributes\Connection;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\BelongsToMany;
use Illuminate\Database\Eloquent\Relations\HasMany;

/**
 * A node in the company structure. Each company builds its own tree and names
 * its levels with `kind` (branch, division, department, team…).
 *
 * @property int $id
 * @property ?int $parent_id
 * @property ?int $head_user_id
 */
#[Connection('tenant')]
#[Fillable(['name', 'code', 'kind', 'parent_id', 'head_user_id', 'default_shift_id'])]
class Department extends Model
{
    use Audited;

    /** @use HasFactory<DepartmentFactory> */
    use HasFactory;

    public function auditName(): string
    {
        return 'department';
    }

    public function parent(): BelongsTo
    {
        return $this->belongsTo(self::class, 'parent_id');
    }

    public function children(): HasMany
    {
        return $this->hasMany(self::class, 'parent_id');
    }

    public function head(): BelongsTo
    {
        return $this->belongsTo(User::class, 'head_user_id');
    }

    public function members(): HasMany
    {
        return $this->hasMany(User::class);
    }

    public function defaultShift(): BelongsTo
    {
        return $this->belongsTo(Shift::class, 'default_shift_id');
    }

    public function locations(): BelongsToMany
    {
        return $this->belongsToMany(Location::class);
    }

    /**
     * The given departments plus every department below them.
     *
     * @param  list<int>  $rootIds
     * @return list<int>
     */
    public static function descendantIdsOf(array $rootIds): array
    {
        if ($rootIds === []) {
            return [];
        }
        $children = self::query()->pluck('parent_id', 'id');
        $result = array_values(array_unique($rootIds));
        $frontier = $result;
        while ($frontier !== []) {
            $next = [];
            foreach ($children as $id => $parentId) {
                if ($parentId !== null && in_array($parentId, $frontier, true) && ! in_array($id, $result, true)) {
                    $next[] = $id;
                    $result[] = $id;
                }
            }
            $frontier = $next;
        }

        return $result;
    }

    /**
     * The nearest head above this department, used when the head themselves asks.
     */
    public function approverFor(User $requester): ?User
    {
        $department = $this;
        while ($department !== null) {
            if ($department->head_user_id !== null && $department->head_user_id !== $requester->id) {
                return $department->head;
            }
            $department = $department->parent;
        }

        return null;
    }
}
