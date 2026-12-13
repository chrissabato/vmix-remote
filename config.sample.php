<?php
// Copy to config.php to override defaults. All keys are optional.
return [
    // Where the SQLite database and PHP sessions are stored. Must be writable by PHP.
    // Best practice: a folder OUTSIDE the web root, e.g. '/www/private/vmix-remote'.
    'data_dir' => __DIR__ . '/data',

    // Milliseconds to wait for vMix before giving up.
    'vmix_timeout_ms' => 1500,

    // Milliseconds to wait for a web request button's URL before giving up.
    'request_timeout_ms' => 3000,

    // How long a login lasts without activity (seconds).
    'session_lifetime' => 43200,
];
