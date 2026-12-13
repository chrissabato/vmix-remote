<?php
// Web request buttons: a plain GET to a saved URL, sent from this server.

/** Only plain web addresses (no javascript:, file:, gopher: …). */
function valid_http_url(string $url): bool
{
    if (!preg_match('#^https?://#i', $url) || filter_var($url, FILTER_VALIDATE_URL) === false) {
        return false;
    }
    $host = parse_url($url, PHP_URL_HOST);
    return is_string($host) && $host !== '';
}

/**
 * Sends GET $url. Redirects are not followed. Success = any status below 400.
 * Returns ['ok' => bool, 'message' => string].
 */
function web_get(string $url): array
{
    if (!valid_http_url($url)) {
        return ['ok' => false, 'message' => 'Invalid URL'];
    }
    $timeout = (int) config('request_timeout_ms');

    $ch = curl_init($url);
    curl_setopt_array($ch, [
        CURLOPT_RETURNTRANSFER    => true,
        CURLOPT_NOSIGNAL          => true,
        CURLOPT_CONNECTTIMEOUT_MS => $timeout,
        CURLOPT_TIMEOUT_MS        => $timeout,
        CURLOPT_FOLLOWLOCATION    => false,
        CURLOPT_PROTOCOLS         => CURLPROTO_HTTP | CURLPROTO_HTTPS,
        CURLOPT_HTTPGET           => true,
        CURLOPT_USERAGENT         => 'vMix-Remote/' . APP_VERSION,
    ]);
    // Keep only the start of the reply (it is shown in a message); discard the rest.
    $body = '';
    curl_setopt($ch, CURLOPT_WRITEFUNCTION, function ($ch, $chunk) use (&$body) {
        if (strlen($body) < 4096) {
            $body .= substr($chunk, 0, 4096 - strlen($body));
        }
        return strlen($chunk);
    });
    $done = curl_exec($ch);
    $code = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
    $err = $done === false ? curl_error($ch) : '';
    curl_close($ch);

    $host = (string) parse_url($url, PHP_URL_HOST);
    if ($err !== '') {
        return ['ok' => false, 'message' => "$host not reachable: $err"];
    }
    $snippet = mb_substr(trim(preg_replace('/\s+/', ' ', strip_tags($body))), 0, 120);
    if ($code > 0 && $code < 400) {
        return ['ok' => true, 'message' => "HTTP $code" . ($snippet !== '' ? " — $snippet" : '')];
    }
    return ['ok' => false, 'message' => "$host returned HTTP $code" . ($snippet !== '' ? " — $snippet" : '')];
}
