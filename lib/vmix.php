<?php
// vMix Web API client: sends functions and turns the XML state into clean JSON.

/** Performs a GET to http://host:port/api/?... and returns [httpCode, body, curlError]. */
function vmix_http(string $host, int $port, array $query = []): array
{
    $hostPart = strpos($host, ':') !== false ? '[' . $host . ']' : $host; // IPv6
    $url = 'http://' . $hostPart . ':' . $port . '/api/';
    if ($query) {
        $url .= '?' . http_build_query($query, '', '&', PHP_QUERY_RFC3986);
    }
    $timeout = (int) config('vmix_timeout_ms');

    $ch = curl_init($url);
    curl_setopt_array($ch, [
        CURLOPT_RETURNTRANSFER    => true,
        CURLOPT_NOSIGNAL          => true,
        CURLOPT_CONNECTTIMEOUT_MS => $timeout,
        CURLOPT_TIMEOUT_MS        => $timeout,
        CURLOPT_FOLLOWLOCATION    => false,
        CURLOPT_PROTOCOLS         => CURLPROTO_HTTP,
    ]);
    $body = curl_exec($ch);
    $code = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
    $err = $body === false ? curl_error($ch) : '';
    curl_close($ch);
    return [$code, $body === false ? '' : (string) $body, $err];
}

/**
 * Calls a vMix function. $params keys: function, input, selected_name, value, duration, mix.
 * Returns ['ok' => bool, 'message' => string].
 */
function vmix_call(string $host, int $port, array $params): array
{
    $query = ['Function' => $params['function']];
    $map = ['input' => 'Input', 'selected_name' => 'SelectedName', 'value' => 'Value', 'duration' => 'Duration', 'mix' => 'Mix'];
    foreach ($map as $k => $name) {
        if (isset($params[$k]) && $params[$k] !== '') {
            $query[$name] = (string) $params[$k];
        }
    }
    list($code, $body, $err) = vmix_http($host, $port, $query);
    if ($err !== '') {
        return ['ok' => false, 'message' => 'vMix not reachable: ' . $err];
    }
    $text = trim(strip_tags($body));
    if ($code === 200) {
        return ['ok' => true, 'message' => $text];
    }
    return ['ok' => false, 'message' => $text !== '' ? $text : "vMix returned HTTP $code"];
}

function vmix_bool($node): bool
{
    return strcasecmp(trim((string) $node), 'true') === 0;
}

function vmix_attr_bool($attrs, string $name): bool
{
    return isset($attrs[$name]) && strcasecmp((string) $attrs[$name], 'true') === 0;
}

/** Fetches vMix state and returns a compact, predictable structure for the browser. */
function vmix_state(string $host, int $port): array
{
    if ($host === '') {
        return ['online' => false, 'error' => 'No vMix address set for this sport config'];
    }
    list($code, $body, $err) = vmix_http($host, $port);
    if ($err !== '') {
        return ['online' => false, 'error' => 'vMix not reachable: ' . $err];
    }
    if ($code !== 200) {
        return ['online' => false, 'error' => "vMix returned HTTP $code"];
    }

    $prev = libxml_use_internal_errors(true);
    $xml = simplexml_load_string($body, 'SimpleXMLElement', LIBXML_NONET);
    libxml_clear_errors();
    libxml_use_internal_errors($prev);
    if ($xml === false || $xml->getName() !== 'vmix') {
        return ['online' => false, 'error' => 'Response was not vMix XML'];
    }

    $inputs = [];
    $replay = null;
    if (isset($xml->inputs->input)) {
        foreach ($xml->inputs->input as $in) {
            $a = $in->attributes();
            $buses = [];
            foreach (explode(',', (string) $a['audiobusses']) as $b) {
                $b = trim($b);
                if ($b !== '') {
                    $buses[] = $b;
                }
            }
            $item = [
                'number'      => (int) $a['number'],
                'key'         => (string) $a['key'],
                'title'       => (string) $a['title'],
                'shortTitle'  => (string) $a['shortTitle'],
                'type'        => (string) $a['type'],
                'state'       => (string) $a['state'],
                'muted'       => isset($a['muted']) ? vmix_attr_bool($a, 'muted') : null,
                'volume'      => isset($a['volume']) ? round((float) $a['volume'], 1) : null,
                'audiobusses' => $buses,
            ];
            if (strcasecmp($item['type'], 'Replay') === 0 && isset($in->replay)) {
                $r = $in->replay->attributes();
                $replay = [
                    'recording' => vmix_attr_bool($r, 'recording'),
                    'live'      => vmix_attr_bool($r, 'live'),
                ];
            }
            $inputs[] = $item;
        }
    }

    // Master and bus levels: M, A–G => {volume 0–100, muted}
    $audio = new stdClass();
    if (isset($xml->audio)) {
        foreach ($xml->audio->children() as $node) {
            $name = $node->getName();
            $id = $name === 'master' ? 'M' : (preg_match('/^bus([A-G])$/', $name, $m) ? $m[1] : null);
            if ($id === null) {
                continue;
            }
            $a = $node->attributes();
            $audio->$id = [
                'volume' => isset($a['volume']) ? round((float) $a['volume'], 1) : null,
                'muted'  => vmix_attr_bool($a, 'muted'),
            ];
        }
    }

    $overlays = new stdClass();
    if (isset($xml->overlays->overlay)) {
        foreach ($xml->overlays->overlay as $ov) {
            $n = (string) $ov['number'];
            $v = trim((string) $ov);
            $overlays->$n = $v === '' ? null : (int) $v;
        }
    }

    return [
        'online'      => true,
        'version'     => (string) $xml->version,
        'edition'     => (string) $xml->edition,
        'active'      => (int) $xml->active,
        'preview'     => (int) $xml->preview,
        'ftb'         => vmix_bool($xml->fadeToBlack),
        'recording'   => vmix_bool($xml->recording),
        'streaming'   => vmix_bool($xml->streaming),
        'external'    => vmix_bool($xml->external),
        'multicorder' => vmix_bool($xml->multiCorder),
        'playlist'    => vmix_bool($xml->playList),
        'overlays'    => $overlays,
        'replay'      => $replay,
        'audio'       => $audio,
        'inputs'      => $inputs,
    ];
}

function valid_vmix_host(string $host): bool
{
    if ($host === '') {
        return true; // allowed while a config is being set up
    }
    if (filter_var($host, FILTER_VALIDATE_IP)) {
        return true;
    }
    return (bool) preg_match('/^(?=.{1,253}$)([A-Za-z0-9]([A-Za-z0-9-]{0,61}[A-Za-z0-9])?)(\.[A-Za-z0-9]([A-Za-z0-9-]{0,61}[A-Za-z0-9])?)*$/', $host);
}
