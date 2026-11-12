<?php
// SQLite connection + schema migrations.

function data_dir(): string
{
    $dir = rtrim((string) config('data_dir'), '/');
    if (!is_dir($dir) && !@mkdir($dir, 0770, true)) {
        throw new RuntimeException("Data directory $dir does not exist and could not be created");
    }
    return $dir;
}

function db(): PDO
{
    static $pdo = null;
    if ($pdo !== null) {
        return $pdo;
    }
    $pdo = new PDO('sqlite:' . data_dir() . '/app.sqlite');
    $pdo->setAttribute(PDO::ATTR_ERRMODE, PDO::ERRMODE_EXCEPTION);
    $pdo->setAttribute(PDO::ATTR_DEFAULT_FETCH_MODE, PDO::FETCH_ASSOC);
    $pdo->exec('PRAGMA busy_timeout = 3000');
    $pdo->exec('PRAGMA journal_mode = WAL');
    $pdo->exec('PRAGMA foreign_keys = ON');
    db_migrate($pdo);
    return $pdo;
}

function db_migrate(PDO $pdo): void
{
    $version = (int) $pdo->query('PRAGMA user_version')->fetchColumn();

    if ($version < 1) {
        $pdo->beginTransaction();
        $pdo->exec("
            CREATE TABLE users (
                id            INTEGER PRIMARY KEY,
                username      TEXT NOT NULL UNIQUE COLLATE NOCASE,
                password_hash TEXT NOT NULL,
                role          TEXT NOT NULL CHECK (role IN ('admin', 'operator')),
                created_at    TEXT NOT NULL DEFAULT (datetime('now')),
                last_login_at TEXT
            )");
        $pdo->exec("
            CREATE TABLE sports (
                id         INTEGER PRIMARY KEY,
                name       TEXT NOT NULL UNIQUE COLLATE NOCASE,
                vmix_host  TEXT NOT NULL DEFAULT '',
                vmix_port  INTEGER NOT NULL DEFAULT 8088,
                call_key   TEXT NOT NULL DEFAULT '',
                call_name  TEXT NOT NULL DEFAULT '',
                config     TEXT NOT NULL DEFAULT '{}',
                version    INTEGER NOT NULL DEFAULT 1,
                created_at TEXT NOT NULL DEFAULT (datetime('now')),
                updated_at TEXT NOT NULL DEFAULT (datetime('now')),
                updated_by TEXT NOT NULL DEFAULT ''
            )");
        $pdo->exec("
            CREATE TABLE login_attempts (
                id         INTEGER PRIMARY KEY,
                ip         TEXT NOT NULL,
                username   TEXT NOT NULL,
                at         INTEGER NOT NULL
            )");
        $pdo->exec('CREATE INDEX login_attempts_ip ON login_attempts (ip, at)');
        $pdo->exec('PRAGMA user_version = 1');
        $pdo->commit();
    }
}

function user_count(): int
{
    return (int) db()->query('SELECT COUNT(*) FROM users')->fetchColumn();
}
