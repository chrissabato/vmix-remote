<?php
// JSON request/response helpers for the api/ endpoints.

class HttpError extends Exception
{
    public $status;

    public function __construct(string $message, int $status = 400)
    {
        parent::__construct($message);
        $this->status = $status;
    }
}

function json_out($data, int $status = 200): void
{
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store');
    echo json_encode($data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}

/** Runs an endpoint body, converting exceptions into JSON errors. */
function api_handle(callable $fn): void
{
    try {
        $fn();
    } catch (HttpError $e) {
        json_out(['error' => $e->getMessage()], $e->status);
    } catch (Throwable $e) {
        error_log('[vmix-remote] ' . $e);
        json_out(['error' => 'Server error'], 500);
    }
}

function request_method(): string
{
    return strtoupper($_SERVER['REQUEST_METHOD'] ?? 'GET');
}

/** Decodes a JSON POST body. Requiring JSON also blocks cross-site form posts. */
function json_body(): array
{
    $type = $_SERVER['CONTENT_TYPE'] ?? '';
    if (stripos($type, 'application/json') !== 0) {
        throw new HttpError('Expected application/json', 415);
    }
    $raw = file_get_contents('php://input');
    if ($raw === '' || $raw === false) {
        return [];
    }
    $data = json_decode($raw, true);
    if (!is_array($data)) {
        throw new HttpError('Invalid JSON body');
    }
    return $data;
}

function str_param(array $src, string $key, int $max = 200): string
{
    $v = $src[$key] ?? '';
    if (is_int($v) || is_float($v)) {
        $v = (string) $v;
    }
    if (!is_string($v)) {
        throw new HttpError("Invalid $key");
    }
    $v = trim($v);
    if (mb_strlen($v) > $max) {
        throw new HttpError("$key is too long (max $max)");
    }
    return $v;
}

function int_param(array $src, string $key): int
{
    $v = $src[$key] ?? null;
    if (is_int($v)) {
        return $v;
    }
    if (is_string($v) && preg_match('/^-?\d+$/', $v)) {
        return (int) $v;
    }
    throw new HttpError("Invalid $key");
}
