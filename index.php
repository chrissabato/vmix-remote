<?php
require __DIR__ . '/lib/bootstrap.php';

try {
    if (user_count() === 0) {
        header('Location: setup.php');
        exit;
    }
} catch (Throwable $e) {
    header('Location: setup.php');
    exit;
}
$v = rawurlencode(APP_VERSION);
?><!doctype html>
<html lang="en" class="dark">
<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>vMix Remote</title>
    <link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Crect width='32' height='32' rx='7' fill='%2318181b'/%3E%3Ccircle cx='16' cy='16' r='7' fill='%23ef4444'/%3E%3C/svg%3E">
    <script src="assets/vendor/tailwindcss-browser-4.3.3.js"></script>
    <link rel="stylesheet" href="assets/css/app.css?v=<?= $v ?>">
</head>
<body class="bg-zinc-950 text-zinc-100 antialiased">
    <div id="app" class="min-h-screen flex flex-col">
        <noscript>vMix Remote needs JavaScript.</noscript>
    </div>
    <div id="toasts" class="fixed bottom-4 right-4 z-[60] flex flex-col gap-2 items-end pointer-events-none"></div>
    <script type="module" src="assets/js/app.js?v=<?= $v ?>"></script>
</body>
</html>
