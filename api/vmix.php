<?php
// POST {sport, button}: run a saved button (any logged-in user).
// POST {sport, function, input, value, duration, mix}: run an arbitrary function (admin only; editor "Test").
require __DIR__ . '/../lib/bootstrap.php';

api_handle(function () {
    if (request_method() !== 'POST') {
        throw new HttpError('POST required', 405);
    }
    $user = require_login();
    require_csrf();
    $in = json_body();
    session_write_close();

    $row = sport_find(int_param($in, 'sport'));
    if ($row['vmix_host'] === '') {
        throw new HttpError('No vMix address set for this sport config');
    }

    if (isset($in['button'])) {
        $config = json_decode($row['config'], true) ?: [];
        $button = sport_find_button($config, str_param($in, 'button', 24));
        if (!$button) {
            throw new HttpError('Button not found — the config may have changed. Reload the page.', 404);
        }
        $params = $button;
    } else {
        if ($user['role'] !== 'admin') {
            throw new HttpError('Admin access required', 403);
        }
        // Validate through the same rules the editor's save uses.
        $params = sanitize_button($in + ['label' => 'Test'], 'Test');
    }

    $result = vmix_call($row['vmix_host'], (int) $row['vmix_port'], $params);
    json_out($result, $result['ok'] ? 200 : 502);
});
