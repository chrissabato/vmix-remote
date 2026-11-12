<?php
// Admin only. GET: list users.  POST actions: create, update, delete.
require __DIR__ . '/../lib/bootstrap.php';

api_handle(function () {
    $me = require_admin();
    $pdo = db();

    if (request_method() === 'GET') {
        $rows = $pdo->query('SELECT id, username, role, created_at, last_login_at FROM users ORDER BY username COLLATE NOCASE')->fetchAll();
        foreach ($rows as &$r) {
            $r['id'] = (int) $r['id'];
        }
        json_out(['users' => $rows, 'me' => $me['id']]);
    }

    require_csrf();
    $in = json_body();
    $action = $in['action'] ?? '';

    if ($action === 'create') {
        $id = create_user(str_param($in, 'username', 40), (string) ($in['password'] ?? ''), str_param($in, 'role', 10));
        json_out(['id' => $id]);
    }

    $id = int_param($in, 'id');
    $st = $pdo->prepare('SELECT id, role FROM users WHERE id = ?');
    $st->execute([$id]);
    $target = $st->fetch();
    if (!$target) {
        throw new HttpError('User not found', 404);
    }
    $isLastAdmin = $target['role'] === 'admin' && admin_count() <= 1;

    if ($action === 'update') {
        if (isset($in['role'])) {
            $role = str_param($in, 'role', 10);
            validate_role($role);
            if ($role !== 'admin' && $isLastAdmin) {
                throw new HttpError('There must be at least one admin');
            }
            $pdo->prepare('UPDATE users SET role = ? WHERE id = ?')->execute([$role, $id]);
        }
        if (isset($in['password']) && $in['password'] !== '') {
            $pw = (string) $in['password'];
            validate_password($pw);
            $pdo->prepare('UPDATE users SET password_hash = ? WHERE id = ?')->execute([password_hash($pw, PASSWORD_DEFAULT), $id]);
        }
        json_out(['ok' => true]);
    }

    if ($action === 'delete') {
        if ($id === $me['id']) {
            throw new HttpError("You can't delete your own account");
        }
        if ($isLastAdmin) {
            throw new HttpError('There must be at least one admin');
        }
        $pdo->prepare('DELETE FROM users WHERE id = ?')->execute([$id]);
        json_out(['ok' => true]);
    }

    throw new HttpError('Unknown action');
});
