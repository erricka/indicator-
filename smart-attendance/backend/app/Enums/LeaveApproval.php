<?php

namespace App\Enums;

/**
 * Who approves leave requests (one rule for the whole company). HR means the
 * company's admins.
 */
enum LeaveApproval: string
{
    /** The head of the requester's unit decides. */
    case Head = 'head';

    /** The head approves first, then HR gives the final approval. */
    case HeadThenHr = 'head_then_hr';

    /** HR decides directly. */
    case Hr = 'hr';
}
