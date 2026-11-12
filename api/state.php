<?php
// GET ?sport=ID: current vMix state for tally.
// GET ?host=&port=: test a connection before saving (admin only).
require __DIR__ . '/../lib/bootstrap.php';

api_handle(function () {
    $user = require_login();
    session_write_close(); // don't hold the session lock while waiting on vMix

    if (isset($_GET['sport'])) {
        $row = sport_find(int_param($_GET, 'sport'));
        json_out(vmix_state($row['vmix_host'], (int) $row['vmix_port']));
    }

    if ($user['role'] !== 'admin') {
        throw new HttpError('Admin access required', 403);
    }
    $host = str_param($_GET, 'host', 253);
    $port = isset($_GET['port']) && $_GET['port'] !== '' ? int_param($_GET, 'port') : 8088;
    if ($host === '' || !valid_vmix_host($host) || $port < 1 || $port > 65535) {
        throw new HttpError('Enter a valid vMix address and port');
    }
    json_out(vmix_state($host, $port));
});
