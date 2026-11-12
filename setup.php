<?php
// First-run setup: checks the server and creates the first admin account.
// Does nothing once any user exists.
require __DIR__ . '/lib/bootstrap.php';

$checks = [
    ['PHP 7.4 or newer (' . PHP_VERSION . ')', version_compare(PHP_VERSION, '7.4.0', '>=')],
    ['PDO SQLite extension', extension_loaded('pdo_sqlite')],
    ['cURL extension', extension_loaded('curl')],
    ['SimpleXML extension', extension_loaded('simplexml')],
    ['mbstring extension', extension_loaded('mbstring')],
];
$dataDir = (string) config('data_dir');
$dirOk = (is_dir($dataDir) || @mkdir($dataDir, 0770, true)) && is_writable($dataDir);
$checks[] = ["Data folder is writable ($dataDir)", $dirOk];
$allOk = !in_array(false, array_column($checks, 1), true);

$error = '';
$done = false;
$alreadySetUp = false;

if ($allOk) {
    try {
        $alreadySetUp = user_count() > 0;
        if (!$alreadySetUp && request_method() === 'POST') {
            session_boot();
            if (!hash_equals($_SESSION['setup_csrf'] ?? '', (string) ($_POST['csrf'] ?? ''))) {
                throw new HttpError('Form expired, try again');
            }
            if (($_POST['password'] ?? '') !== ($_POST['password2'] ?? '')) {
                throw new HttpError('Passwords do not match');
            }
            create_user(trim((string) ($_POST['username'] ?? '')), (string) ($_POST['password'] ?? ''), 'admin');
            $done = true;
        }
    } catch (HttpError $e) {
        $error = $e->getMessage();
    } catch (Throwable $e) {
        $error = 'Setup failed: ' . $e->getMessage();
    }
}
if ($allOk && !$alreadySetUp && !$done) {
    session_boot();
    $_SESSION['setup_csrf'] = bin2hex(random_bytes(16));
}
function e($s) { return htmlspecialchars((string) $s, ENT_QUOTES, 'UTF-8'); }
?><!doctype html>
<html lang="en" class="dark">
<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>vMix Remote Setup</title>
    <script src="assets/vendor/tailwindcss-browser-4.3.3.js"></script>
</head>
<body class="min-h-screen bg-zinc-950 text-zinc-100 flex items-center justify-center p-4 font-sans">
<main class="w-full max-w-md bg-zinc-900 ring-1 ring-zinc-800 rounded-xl p-6 space-y-5">
    <h1 class="text-xl font-semibold">vMix Remote setup</h1>

    <ul class="space-y-1 text-sm">
        <?php foreach ($checks as $c): ?>
            <li class="flex gap-2"><span class="<?= $c[1] ? 'text-green-400' : 'text-red-400' ?>"><?= $c[1] ? '✓' : '✗' ?></span><?= e($c[0]) ?></li>
        <?php endforeach; ?>
    </ul>

    <?php if (!$allOk): ?>
        <p class="text-red-300 text-sm">Fix the items above, then reload this page.</p>
    <?php elseif ($done): ?>
        <p class="text-green-300">Admin account created.</p>
        <a href="./" class="inline-block bg-blue-600 hover:bg-blue-500 rounded-lg px-4 py-2 font-medium">Go to login</a>
    <?php elseif ($alreadySetUp): ?>
        <p class="text-zinc-300 text-sm">Setup is already complete. Manage accounts from the Users page.</p>
        <a href="./" class="inline-block bg-blue-600 hover:bg-blue-500 rounded-lg px-4 py-2 font-medium">Go to app</a>
    <?php else: ?>
        <form method="post" class="space-y-3">
            <input type="hidden" name="csrf" value="<?= e($_SESSION['setup_csrf']) ?>">
            <p class="text-sm text-zinc-400">Create the first admin account.</p>
            <?php if ($error): ?><p class="text-sm text-red-300"><?= e($error) ?></p><?php endif; ?>
            <label class="block text-sm">Username
                <input name="username" required autocomplete="username" value="<?= e($_POST['username'] ?? '') ?>"
                       class="mt-1 w-full rounded-lg bg-zinc-950 ring-1 ring-zinc-700 px-3 py-2 focus:outline-none focus:ring-blue-500">
            </label>
            <label class="block text-sm">Password <span class="text-zinc-500">(8+ characters)</span>
                <input name="password" type="password" required minlength="8" autocomplete="new-password"
                       class="mt-1 w-full rounded-lg bg-zinc-950 ring-1 ring-zinc-700 px-3 py-2 focus:outline-none focus:ring-blue-500">
            </label>
            <label class="block text-sm">Confirm password
                <input name="password2" type="password" required minlength="8" autocomplete="new-password"
                       class="mt-1 w-full rounded-lg bg-zinc-950 ring-1 ring-zinc-700 px-3 py-2 focus:outline-none focus:ring-blue-500">
            </label>
            <button class="w-full bg-blue-600 hover:bg-blue-500 rounded-lg px-4 py-2 font-medium">Create admin</button>
        </form>
    <?php endif; ?>
</main>
</body>
</html>
