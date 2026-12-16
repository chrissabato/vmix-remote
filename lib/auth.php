<?php
// Sessions, login, roles and CSRF.

// Failed logins are counted per (IP, username) so one person's typos don't lock
// out everyone sharing a venue network. The per-IP cap is a looser backstop
// against password spraying across many usernames.
const LOGIN_MAX_FAILURES = 10;
const LOGIN_MAX_FAILURES_PER_IP = 40;
const LOGIN_WINDOW_SECONDS = 300;
const PASSWORD_MIN_LENGTH = 8;

function session_boot(): void
{
    if (session_status() === PHP_SESSION_ACTIVE) {
        return;
    }
    // Keep sessions in our own folder so the host's /tmp cleanup can't log the TD out mid-game.
    $dir = data_dir() . '/sessions';
    if (!is_dir($dir)) {
        @mkdir($dir, 0770, true);
    }
    $lifetime = (int) config('session_lifetime');
    ini_set('session.save_path', $dir);
    ini_set('session.gc_maxlifetime', (string) $lifetime);
    ini_set('session.gc_probability', '1');
    ini_set('session.gc_divisor', '100');
    ini_set('session.use_strict_mode', '1');

    $https = (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off')
        || (($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '') === 'https');

    session_name((string) config('session_name'));
    session_set_cookie_params([
        'lifetime' => 0,
        'path'     => app_base_path(),
        'secure'   => $https,
        'httponly' => true,
        'samesite' => 'Lax',
    ]);
    session_start();
}

/** URL path of the app root, e.g. "/broadcast/remote/". */
function app_base_path(): string
{
    $script = str_replace('\\', '/', $_SERVER['SCRIPT_NAME'] ?? '/');
    $dir = rtrim(dirname($script), '/');
    if (basename($dir) === 'api') {
        $dir = rtrim(dirname($dir), '/');
    }
    return $dir . '/';
}

function current_user(): ?array
{
    static $loaded = false;
    static $user = null;
    if ($loaded) {
        return $user;
    }
    $loaded = true;
    session_boot();
    $id = $_SESSION['user_id'] ?? null;
    if (!$id) {
        return null;
    }
    $st = db()->prepare('SELECT id, username, role FROM users WHERE id = ?');
    $st->execute([$id]);
    $row = $st->fetch();
    if (!$row) {
        unset($_SESSION['user_id']);
        return null;
    }
    $row['id'] = (int) $row['id'];
    $user = $row;
    return $user;
}

function require_login(): array
{
    $user = current_user();
    if (!$user) {
        throw new HttpError('Not logged in', 401);
    }
    return $user;
}

function require_admin(): array
{
    $user = require_login();
    if ($user['role'] !== 'admin') {
        throw new HttpError('Admin access required', 403);
    }
    return $user;
}

function csrf_token(): string
{
    session_boot();
    if (empty($_SESSION['csrf'])) {
        $_SESSION['csrf'] = bin2hex(random_bytes(32));
    }
    return $_SESSION['csrf'];
}

function require_csrf(): void
{
    session_boot();
    $sent = $_SERVER['HTTP_X_CSRF_TOKEN'] ?? '';
    if (empty($_SESSION['csrf']) || !is_string($sent) || !hash_equals($_SESSION['csrf'], $sent)) {
        throw new HttpError('Session expired — reload the page', 403);
    }
}

function client_ip(): string
{
    return $_SERVER['REMOTE_ADDR'] ?? 'unknown';
}

function attempt_login(string $username, string $password): array
{
    $pdo = db();
    $ip = client_ip();
    $since = time() - LOGIN_WINDOW_SECONDS;
    $pdo->prepare('DELETE FROM login_attempts WHERE at < ?')->execute([$since]);

    $name = mb_substr($username, 0, 100);
    $st = $pdo->prepare('SELECT COUNT(*), SUM(username = ?) FROM login_attempts WHERE ip = ? AND at >= ?');
    $st->execute([$name, $ip, $since]);
    [$ipFailures, $userFailures] = array_map('intval', $st->fetch(PDO::FETCH_NUM));
    if ($userFailures >= LOGIN_MAX_FAILURES || $ipFailures >= LOGIN_MAX_FAILURES_PER_IP) {
        $minutes = (int) ceil(LOGIN_WINDOW_SECONDS / 60);
        throw new HttpError("Too many failed logins. Try again in $minutes minutes.", 429);
    }

    $st = $pdo->prepare('SELECT id, username, role, password_hash FROM users WHERE username = ?');
    $st->execute([$username]);
    $row = $st->fetch();

    if (!$row || !password_verify($password, $row['password_hash'])) {
        $pdo->prepare('INSERT INTO login_attempts (ip, username, at) VALUES (?, ?, ?)')
            ->execute([$ip, $name, time()]);
        throw new HttpError('Wrong username or password', 401);
    }

    $pdo->prepare('DELETE FROM login_attempts WHERE ip = ? AND username = ?')->execute([$ip, $name]);

    if (password_needs_rehash($row['password_hash'], PASSWORD_DEFAULT)) {
        $pdo->prepare('UPDATE users SET password_hash = ? WHERE id = ?')
            ->execute([password_hash($password, PASSWORD_DEFAULT), $row['id']]);
    }
    $pdo->prepare("UPDATE users SET last_login_at = datetime('now') WHERE id = ?")->execute([$row['id']]);

    session_boot();
    session_regenerate_id(true);
    $_SESSION['user_id'] = (int) $row['id'];
    $_SESSION['csrf'] = bin2hex(random_bytes(32));

    return ['id' => (int) $row['id'], 'username' => $row['username'], 'role' => $row['role']];
}

function logout(): void
{
    session_boot();
    $_SESSION = [];
    session_regenerate_id(true);
    session_destroy();
}

function validate_password(string $password): void
{
    if (strlen($password) < PASSWORD_MIN_LENGTH) {
        throw new HttpError('Password must be at least ' . PASSWORD_MIN_LENGTH . ' characters');
    }
    if (strlen($password) > 200) {
        throw new HttpError('Password is too long');
    }
}

function validate_username(string $username): void
{
    if (!preg_match('/^[A-Za-z0-9._-]{2,40}$/', $username)) {
        throw new HttpError('Username must be 2–40 characters: letters, numbers, . _ -');
    }
}

function validate_role(string $role): void
{
    if (!in_array($role, ['admin', 'operator'], true)) {
        throw new HttpError('Role must be admin or operator');
    }
}

function create_user(string $username, string $password, string $role): int
{
    validate_username($username);
    validate_password($password);
    validate_role($role);
    $st = db()->prepare('SELECT 1 FROM users WHERE username = ?');
    $st->execute([$username]);
    if ($st->fetchColumn()) {
        throw new HttpError('That username is taken', 409);
    }
    db()->prepare('INSERT INTO users (username, password_hash, role) VALUES (?, ?, ?)')
        ->execute([$username, password_hash($password, PASSWORD_DEFAULT), $role]);
    return (int) db()->lastInsertId();
}

function admin_count(): int
{
    return (int) db()->query("SELECT COUNT(*) FROM users WHERE role = 'admin'")->fetchColumn();
}
