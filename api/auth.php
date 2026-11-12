<?php
// GET: who am I (+ CSRF token).  POST actions: login, logout, password.
require __DIR__ . '/../lib/bootstrap.php';

api_handle(function () {
    if (request_method() === 'GET') {
        $user = current_user();
        json_out(['user' => $user, 'csrf' => $user ? csrf_token() : null, 'needsSetup' => user_count() === 0]);
    }

    $in = json_body();
    $action = $in['action'] ?? '';

    if ($action === 'login') {
        $user = attempt_login(str_param($in, 'username', 100), (string) ($in['password'] ?? ''));
        json_out(['user' => $user, 'csrf' => csrf_token()]);
    }

    require_csrf();

    if ($action === 'logout') {
        logout();
        json_out(['ok' => true]);
    }

    if ($action === 'password') {
        $user = require_login();
        $st = db()->prepare('SELECT password_hash FROM users WHERE id = ?');
        $st->execute([$user['id']]);
        if (!password_verify((string) ($in['current'] ?? ''), (string) $st->fetchColumn())) {
            throw new HttpError('Current password is wrong', 403);
        }
        $new = (string) ($in['new'] ?? '');
        validate_password($new);
        db()->prepare('UPDATE users SET password_hash = ? WHERE id = ?')
            ->execute([password_hash($new, PASSWORD_DEFAULT), $user['id']]);
        json_out(['ok' => true]);
    }

    throw new HttpError('Unknown action');
});
