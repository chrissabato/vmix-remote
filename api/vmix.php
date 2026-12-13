<?php
// POST {sport, fader, value}: set a saved fader's volume, 0–100 (any logged-in user).
// POST {sport, button}: run a saved button (any logged-in user): a vMix function or a web request (GET).
// POST {sport, function, input, value, duration, mix} or {sport, action: "http", url}:
//   run an unsaved button (admin only; editor "Test").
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

    if (isset($in['fader'])) {
        $config = json_decode($row['config'], true) ?: [];
        $fader = sport_find_fader($config, str_param($in, 'fader', 24));
        if (!$fader) {
            throw new HttpError('Fader not found — the config may have changed. Reload the page.', 404);
        }
        if ($row['vmix_host'] === '') {
            throw new HttpError('No vMix address set for this sport config');
        }
        $result = vmix_call($row['vmix_host'], (int) $row['vmix_port'], fader_params($fader, int_param($in, 'value')));
        json_out($result, $result['ok'] ? 200 : 502);
        return;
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

    if (($params['action'] ?? 'vmix') === 'http') {
        $result = web_get($params['url']);
        json_out($result, $result['ok'] ? 200 : 502);
        return;
    }
    if ($row['vmix_host'] === '') {
        throw new HttpError('No vMix address set for this sport config');
    }

    $result = vmix_call($row['vmix_host'], (int) $row['vmix_port'], $params);
    json_out($result, $result['ok'] ? 200 : 502);
});
