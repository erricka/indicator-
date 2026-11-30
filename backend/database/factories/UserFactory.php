<?php

namespace Database\Factories;

use App\Enums\Role;
use App\Models\User;
use Illuminate\Database\Eloquent\Factories\Factory;

/**
 * @extends Factory<User>
 */
class UserFactory extends Factory
{
    /**
     * @return array<string, mixed>
     */
    public function definition(): array
    {
        return [
            'employee_code' => 'E-'.fake()->unique()->numerify('####'),
            'name' => fake()->name(),
            'email' => fake()->unique()->safeEmail(),
            'password' => 'password-123',
            'role' => Role::Staff,
            'position' => fake()->jobTitle(),
            'hire_date' => now()->subYears(2)->toDateString(),
            'status' => 'active',
        ];
    }

    public function supervisor(): static
    {
        return $this->state(['role' => Role::Supervisor]);
    }

    public function admin(): static
    {
        return $this->state(['role' => Role::Admin]);
    }
}
