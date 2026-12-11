<?php

use Illuminate\Support\Facades\Schedule;

/*
| Run `php artisan schedule:work` (or a cron calling schedule:run every minute).
*/
Schedule::command('leave:rollover')->dailyAt('00:10')->withoutOverlapping()->onOneServer();
Schedule::command('holidays:import')->dailyAt('02:30')->withoutOverlapping()->onOneServer();
Schedule::command('attendance:remind')->everyFiveMinutes()->withoutOverlapping()->onOneServer();
