<?php
// GET: list, or ?id= for one full sport config.
// POST actions (admin): create, update, duplicate, delete.
require __DIR__ . '/../lib/bootstrap.php';

api_handle(function () {
    $user = require_login();

    if (request_method() === 'GET') {
        if (isset($_GET['id'])) {
            json_out(['sport' => sport_row_out(sport_find(int_param($_GET, 'id')), true)]);
        }
        json_out(['sports' => sport_list()]);
    }

    require_csrf();
    require_admin();
    $in = json_body();
    $action = $in['action'] ?? '';
    $pdo = db();

    if ($action === 'create') {
        $f = sport_validate_fields($in);
        if (sport_name_taken($f['name'])) {
            throw new HttpError('A sport config with that name already exists', 409);
        }
        $pdo->prepare('INSERT INTO sports (name, vmix_host, vmix_port, call_key, call_name, config, updated_by) VALUES (?, ?, ?, ?, ?, ?, ?)')
            ->execute([$f['name'], $f['vmix_host'], $f['vmix_port'], $f['call_key'], $f['call_name'], json_encode(default_sport_config()), $user['username']]);
        json_out(['sport' => sport_row_out(sport_find((int) $pdo->lastInsertId()), true)]);
    }

    if ($action === 'update') {
        $id = int_param($in, 'id');
        $row = sport_find($id);
        $f = sport_validate_fields($in);
        if (sport_name_taken($f['name'], $id)) {
            throw new HttpError('A sport config with that name already exists', 409);
        }
        $config = sanitize_sport_config($in['config'] ?? null);
        $force = !empty($in['force']);
        if (!$force && int_param($in, 'version') !== (int) $row['version']) {
            throw new HttpError("{$row['updated_by']} saved changes to this sport config at {$row['updated_at']} UTC after you opened it.", 409);
        }
        $pdo->prepare("UPDATE sports SET name = ?, vmix_host = ?, vmix_port = ?, call_key = ?, call_name = ?, config = ?,
                       version = version + 1, updated_at = datetime('now'), updated_by = ? WHERE id = ?")
            ->execute([$f['name'], $f['vmix_host'], $f['vmix_port'], $f['call_key'], $f['call_name'],
                       json_encode($config, JSON_UNESCAPED_UNICODE), $user['username'], $id]);
        json_out(['sport' => sport_row_out(sport_find($id), true)]);
    }

    if ($action === 'duplicate') {
        $src = sport_find(int_param($in, 'id'));
        $name = str_param($in, 'name', 60);
        if ($name === '') {
            throw new HttpError('Name is required');
        }
        if (sport_name_taken($name)) {
            throw new HttpError('A sport config with that name already exists', 409);
        }
        $pdo->prepare('INSERT INTO sports (name, vmix_host, vmix_port, call_key, call_name, config, updated_by) VALUES (?, ?, ?, ?, ?, ?, ?)')
            ->execute([$name, $src['vmix_host'], $src['vmix_port'], $src['call_key'], $src['call_name'], $src['config'], $user['username']]);
        json_out(['sport' => sport_row_out(sport_find((int) $pdo->lastInsertId()), true)]);
    }

    if ($action === 'delete') {
        $id = int_param($in, 'id');
        sport_find($id);
        $pdo->prepare('DELETE FROM sports WHERE id = ?')->execute([$id]);
        json_out(['ok' => true]);
    }

    throw new HttpError('Unknown action');
});
