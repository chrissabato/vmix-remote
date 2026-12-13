<?php
// Shared bootstrap for every PHP entry point. Targets PHP 7.4.

define('APP_ROOT', dirname(__DIR__));
define('APP_VERSION', '1.0.0');

$GLOBALS['APP_CONFIG'] = [
    'data_dir'         => APP_ROOT . '/data',
    'vmix_timeout_ms'  => 1500,
    'request_timeout_ms' => 3000,
    'session_lifetime' => 43200,
    'session_name'     => 'vmixremote',
];
if (is_file(APP_ROOT . '/config.php')) {
    $override = require APP_ROOT . '/config.php';
    if (is_array($override)) {
        $GLOBALS['APP_CONFIG'] = array_merge($GLOBALS['APP_CONFIG'], $override);
    }
}

function config(string $key)
{
    return $GLOBALS['APP_CONFIG'][$key] ?? null;
}

require_once __DIR__ . '/http.php';
require_once __DIR__ . '/db.php';
require_once __DIR__ . '/auth.php';
require_once __DIR__ . '/vmix.php';
require_once __DIR__ . '/webrequest.php';
require_once __DIR__ . '/sports.php';
