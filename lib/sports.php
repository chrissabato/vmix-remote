<?php
// Sport configs: storage and validation of the button layout.

const BUTTON_COLORS = ['zinc', 'stone', 'red', 'rose', 'orange', 'amber', 'yellow', 'lime', 'green', 'teal', 'sky', 'blue', 'indigo', 'purple', 'pink'];
const TALLY_TYPES = ['none', 'program', 'preview', 'overlay', 'ftb', 'audiobus', 'audio', 'running', 'recording', 'streaming', 'external', 'multicorder', 'replay_recording', 'playlist'];
const STATUS_TYPES = ['api', 'recording', 'streaming', 'external', 'multicorder', 'replay_recording', 'playlist', 'ftb'];
const GROUP_ZONES = ['side', 'bottom'];
const GROUP_SIZES = ['sm', 'md', 'lg'];
const GROUP_LAYOUTS = ['wrap', 'rows'];
const GROUP_TYPES = ['buttons', 'embed', 'faders']; // embed = a web page in an iframe; faders = audio volume faders
// input = SetVolume, master = SetMasterVolume, bus = SetBusXVolume,
// busmix = one input's send to a bus (SetVolumeBusMixerX, X = M or A–G)
const FADER_TARGETS = ['input', 'master', 'bus', 'busmix'];
const FADER_BUSES = ['A', 'B', 'C', 'D', 'E', 'F', 'G'];
const BUSMIX_BUSES = ['M', 'A', 'B', 'C', 'D', 'E', 'F', 'G'];
const EMBED_ASPECTS = ['16:9', '4:3', '1:1'];
const MAX_ROWS = 50;
// Video width as a percentage of the screen (beside the side groups).
const VIDEO_MIN = 25;
const VIDEO_MAX = 80;
const VIDEO_DEFAULT = 52;
const VIDEO_LEGACY = ['sm' => 38, 'md' => 52, 'lg' => 66]; // old Small/Medium/Large presets
// Stream Deck keys are laid out on the XL's 8×4 grid (slot = row * 8 + column).
const DECK_SLOTS = 32;
const BUTTON_ACTIONS = ['vmix', 'http']; // http = GET a URL from the server
const AUDIO_BUSES = ['M', 'A', 'B', 'C', 'D', 'E', 'F', 'G'];

function default_sport_config(): array
{
    return [
        'video'  => VIDEO_DEFAULT,
        'status' => ['api', 'recording', 'streaming', 'replay_recording'],
        'groups' => [],
        'streamdeck' => ['keys' => array_fill(0, DECK_SLOTS, null)],
    ];
}

/** Video width percentage from a stored value: a number, or an old sm/md/lg preset. */
function video_pct($v): int
{
    if (is_string($v) && isset(VIDEO_LEGACY[$v])) {
        return VIDEO_LEGACY[$v];
    }
    if (!is_numeric($v)) {
        return VIDEO_DEFAULT;
    }
    return max(VIDEO_MIN, min(VIDEO_MAX, (int) round((float) $v)));
}

function sport_row_out(array $row, bool $full): array
{
    $out = [
        'id'        => (int) $row['id'],
        'name'      => $row['name'],
        'vmix_host' => $row['vmix_host'],
        'vmix_port' => (int) $row['vmix_port'],
    ];
    if ($full) {
        $config = json_decode($row['config'], true);
        $config = is_array($config) ? $config + default_sport_config() : default_sport_config();
        $config['video'] = video_pct($config['video']);
        $out += [
            'call_key'   => $row['call_key'],
            'call_name'  => $row['call_name'],
            'config'     => $config,
            'version'    => (int) $row['version'],
            'updated_at' => $row['updated_at'],
            'updated_by' => $row['updated_by'],
        ];
    }
    return $out;
}

function sport_find(int $id): array
{
    $st = db()->prepare('SELECT * FROM sports WHERE id = ?');
    $st->execute([$id]);
    $row = $st->fetch();
    if (!$row) {
        throw new HttpError('Sport config not found', 404);
    }
    return $row;
}

function sport_list(): array
{
    $rows = db()->query('SELECT * FROM sports ORDER BY name COLLATE NOCASE')->fetchAll();
    return array_map(function ($r) {
        return sport_row_out($r, false);
    }, $rows);
}

function sport_name_taken(string $name, int $exceptId = 0): bool
{
    $st = db()->prepare('SELECT 1 FROM sports WHERE name = ? AND id != ?');
    $st->execute([$name, $exceptId]);
    return (bool) $st->fetchColumn();
}

/** Validates the connection fields shared by create/update. */
function sport_validate_fields(array $in): array
{
    $name = str_param($in, 'name', 60);
    if ($name === '') {
        throw new HttpError('Name is required');
    }
    $host = str_param($in, 'vmix_host', 253);
    if (!valid_vmix_host($host)) {
        throw new HttpError('vMix address must be an IP address or hostname (no http://, no port)');
    }
    $port = isset($in['vmix_port']) && $in['vmix_port'] !== '' ? int_param($in, 'vmix_port') : 8088;
    if ($port < 1 || $port > 65535) {
        throw new HttpError('vMix port must be 1–65535');
    }
    $callKey = str_param($in, 'call_key', 100);
    if ($callKey !== '' && !preg_match('/^[A-Za-z0-9_-]+$/', $callKey)) {
        throw new HttpError('vMix Call key may only contain letters and numbers');
    }
    $callName = str_param($in, 'call_name', 60);
    return ['name' => $name, 'vmix_host' => $host, 'vmix_port' => $port, 'call_key' => $callKey, 'call_name' => $callName];
}

function clean_id($v): string
{
    if (is_string($v) && preg_match('/^[A-Za-z0-9_-]{1,24}$/', $v)) {
        return $v;
    }
    return bin2hex(random_bytes(5));
}

function pick(array $src, string $key, array $allowed, string $default): string
{
    $v = $src[$key] ?? $default;
    return in_array($v, $allowed, true) ? $v : $default;
}

/** Normalizes a config submitted by the editor. Throws HttpError on invalid content. */
function sanitize_sport_config($cfg): array
{
    if (!is_array($cfg)) {
        throw new HttpError('Invalid config');
    }
    $out = default_sport_config();
    $out['video'] = video_pct($cfg['video'] ?? VIDEO_DEFAULT);

    $status = [];
    foreach ((array) ($cfg['status'] ?? []) as $s) {
        if (in_array($s, STATUS_TYPES, true) && !in_array($s, $status, true)) {
            $status[] = $s;
        }
    }
    $out['status'] = $status;

    $groups = $cfg['groups'] ?? [];
    if (!is_array($groups) || count($groups) > 50) {
        throw new HttpError('Too many groups (max 50)');
    }
    $seenIds = [];
    $seenKeys = [];
    foreach (array_values($groups) as $gi => $g) {
        if (!is_array($g)) {
            throw new HttpError('Invalid group');
        }
        $gid = clean_id($g['id'] ?? null);
        while (isset($seenIds[$gid])) {
            $gid = clean_id(null);
        }
        $seenIds[$gid] = true;
        $title = str_param($g, 'title', 40);
        $type = pick($g, 'type', GROUP_TYPES, 'buttons');

        if ($type === 'embed') {
            $url = str_param($g, 'url', 2000);
            $label = $title !== '' ? "\"$title\"" : 'An embedded page';
            if ($url === '') {
                throw new HttpError("$label needs a URL");
            }
            if (!valid_http_url($url)) {
                throw new HttpError("$label: URL must start with https:// or http://");
            }
            $out['groups'][] = [
                'id'          => $gid,
                'type'        => 'embed',
                'title'       => $title,
                'zone'        => pick($g, 'zone', GROUP_ZONES, 'bottom'),
                'size'        => pick($g, 'size', GROUP_SIZES, 'md'),
                'url'         => $url,
                'aspect'      => pick($g, 'aspect', EMBED_ASPECTS, '16:9'),
                'allow_media' => !empty($g['allow_media']),
                'buttons'     => [],
            ];
            continue;
        }

        if ($type === 'faders') {
            $fadersIn = $g['faders'] ?? [];
            if (!is_array($fadersIn) || count($fadersIn) > 32) {
                throw new HttpError("Group \"$title\" has too many faders (max 32)");
            }
            $faders = [];
            foreach (array_values($fadersIn) as $f) {
                if (!is_array($f)) {
                    throw new HttpError('Invalid fader');
                }
                $fader = sanitize_fader($f, $title);
                while (isset($seenIds[$fader['id']])) {
                    $fader['id'] = clean_id(null);
                }
                $seenIds[$fader['id']] = true;
                $faders[] = $fader;
            }
            $out['groups'][] = [
                'id'      => $gid,
                'type'    => 'faders',
                'title'   => $title,
                'zone'    => pick($g, 'zone', GROUP_ZONES, 'bottom'),
                'size'    => pick($g, 'size', GROUP_SIZES, 'md'),
                'faders'  => $faders,
                'buttons' => [],
            ];
            continue;
        }

        $buttons = $g['buttons'] ?? [];
        if (!is_array($buttons) || count($buttons) > 100) {
            throw new HttpError("Group \"$title\" has too many buttons (max 100)");
        }
        $cleanButtons = [];
        foreach (array_values($buttons) as $b) {
            if (!is_array($b)) {
                throw new HttpError('Invalid button');
            }
            $btn = sanitize_button($b, $title);
            while (isset($seenIds[$btn['id']])) {
                $btn['id'] = clean_id(null);
            }
            $seenIds[$btn['id']] = true;
            if ($btn['key'] !== '') {
                $k = strtolower($btn['key']);
                if (isset($seenKeys[$k])) {
                    throw new HttpError("Shortcut \"{$btn['key']}\" is used by both \"{$seenKeys[$k]}\" and \"{$btn['label']}\"");
                }
                $seenKeys[$k] = $btn['label'];
            }
            $cleanButtons[] = $btn;
        }
        $cleanButtons = compact_rows($cleanButtons);

        $out['groups'][] = [
            'id'      => $gid,
            'type'    => 'buttons',
            'title'   => $title,
            'zone'    => pick($g, 'zone', GROUP_ZONES, 'bottom'),
            'size'    => pick($g, 'size', GROUP_SIZES, 'md'),
            'layout'  => pick($g, 'layout', GROUP_LAYOUTS, 'wrap'),
            'buttons' => $cleanButtons,
        ];
    }

    // Stream Deck: each slot holds the id of an on-screen button, or null.
    $deckIn = is_array($cfg['streamdeck'] ?? null) ? $cfg['streamdeck'] : [];
    $keysIn = is_array($deckIn['keys'] ?? null) ? array_values($deckIn['keys']) : [];
    $keys = array_fill(0, DECK_SLOTS, null);
    for ($i = 0; $i < DECK_SLOTS; $i++) {
        $bid = $keysIn[$i] ?? null;
        if (is_string($bid) && isset($seenIds[$bid]) && sport_find_button($out, $bid) !== null) {
            $keys[$i] = $bid;
        }
    }
    $out['streamdeck'] = ['keys' => $keys];
    return $out;
}

/** Orders buttons by row (stable) and renumbers rows 0..n-1 with no gaps. */
function compact_rows(array $buttons): array
{
    $keyed = [];
    foreach ($buttons as $i => $b) {
        $keyed[] = [$b['row'], $i, $b];
    }
    usort($keyed, function ($a, $b) {
        return $a[0] <=> $b[0] ?: $a[1] <=> $b[1];
    });
    $out = [];
    $last = null;
    $n = -1;
    foreach ($keyed as $k) {
        if ($k[0] !== $last) {
            $last = $k[0];
            $n++;
        }
        $k[2]['row'] = $n;
        $out[] = $k[2];
    }
    return $out;
}

function sanitize_button(array $b, string $groupTitle): array
{
    $label = str_param($b, 'label', 40);
    $function = str_param($b, 'function', 64);
    $action = pick($b, 'action', BUTTON_ACTIONS, 'vmix');
    $url = $action === 'http' ? str_param($b, 'url', 2000) : '';
    $where = $label !== '' ? "Button \"$label\"" : "A button in \"$groupTitle\"";
    if ($label === '') {
        throw new HttpError("$where needs a label");
    }
    if ($action === 'http') {
        if (!valid_http_url($url)) {
            throw new HttpError("$where needs a URL starting with https:// or http://");
        }
    } elseif (!preg_match('/^[A-Za-z][A-Za-z0-9_]{0,63}$/', $function)) {
        throw new HttpError("$where needs a valid vMix function name");
    }
    $duration = str_param($b, 'duration', 6);
    if ($duration !== '' && !preg_match('/^\d{1,6}$/', $duration)) {
        throw new HttpError("$where: duration must be milliseconds");
    }
    $mix = str_param($b, 'mix', 2);
    if ($mix !== '' && (!ctype_digit($mix) || (int) $mix < 1 || (int) $mix > 16)) {
        throw new HttpError("$where: mix must be 1–16");
    }
    $key = str_param($b, 'key', 12);
    if ($key !== '' && !preg_match('/^([!-~]|F([1-9]|1[0-2])|Space|Enter|Tab|Backspace|Delete|Insert|Home|End|PageUp|PageDown|Arrow(Up|Down|Left|Right))$/', $key)) {
        throw new HttpError("$where: unsupported shortcut key");
    }

    $tally = is_array($b['tally'] ?? null) ? $b['tally'] : [];
    $tallyType = pick($tally, 'type', TALLY_TYPES, 'none');
    $tallyArg = '';
    if ($tallyType === 'overlay') {
        $a = (string) ($tally['arg'] ?? '');
        $tallyArg = preg_match('/^[1-8]$/', $a) ? $a : '';
    } elseif ($tallyType === 'audiobus') {
        $a = strtoupper((string) ($tally['arg'] ?? ''));
        $tallyArg = in_array($a, AUDIO_BUSES, true) ? $a : 'M';
    }

    return [
        'id'       => clean_id($b['id'] ?? null),
        'label'    => $label,
        'action'   => $action,
        'url'      => $url,
        'function' => $function,
        'input'    => str_param($b, 'input', 200),
        'selected_name' => str_param($b, 'selected_name', 100),
        'value'    => str_param($b, 'value', 500),
        'duration' => $duration,
        'mix'      => $mix,
        'color'    => pick($b, 'color', BUTTON_COLORS, 'zinc'),
        'key'      => $key,
        'row'      => max(0, min(MAX_ROWS - 1, (int) ($b['row'] ?? 0))),
        'tally'    => ['type' => $tallyType, 'arg' => $tallyArg],
    ];
}

function sanitize_fader(array $f, string $groupTitle): array
{
    $label = str_param($f, 'label', 40);
    $target = pick($f, 'target', FADER_TARGETS, 'input');
    $needsInput = $target === 'input' || $target === 'busmix';
    $input = $needsInput ? str_param($f, 'input', 200) : '';
    if ($needsInput && $input === '') {
        $where = $label !== '' ? "Fader \"$label\"" : ($groupTitle !== '' ? "A fader in \"$groupTitle\"" : 'A fader');
        throw new HttpError("$where needs an input");
    }
    return [
        'id'     => clean_id($f['id'] ?? null),
        'label'  => $label,
        'target' => $target,
        'input'  => $input,
        'bus'    => $target === 'bus' ? pick($f, 'bus', FADER_BUSES, 'A') : ($target === 'busmix' ? pick($f, 'bus', BUSMIX_BUSES, 'M') : ''),
        // Duck button: drops the level to duck_level, and back again when turned off.
        'duck'       => !empty($f['duck']),
        'duck_level' => isset($f['duck_level']) && is_numeric($f['duck_level']) ? max(0, min(100, (int) $f['duck_level'])) : 60,
    ];
}

function sport_find_fader(array $config, string $faderId): ?array
{
    foreach ($config['groups'] ?? [] as $g) {
        foreach ($g['faders'] ?? [] as $f) {
            if (($f['id'] ?? null) === $faderId) {
                return $f;
            }
        }
    }
    return null;
}

/** vMix call for setting a fader to $value (0–100). */
function fader_params(array $f, int $value): array
{
    $value = max(0, min(100, $value));
    if ($f['target'] === 'master') {
        return ['function' => 'SetMasterVolume', 'value' => (string) $value];
    }
    if ($f['target'] === 'bus') {
        return ['function' => 'SetBus' . $f['bus'] . 'Volume', 'value' => (string) $value];
    }
    if ($f['target'] === 'busmix') {
        return ['function' => 'SetVolumeBusMixer' . $f['bus'], 'input' => $f['input'], 'value' => (string) $value];
    }
    return ['function' => 'SetVolume', 'input' => $f['input'], 'value' => (string) $value];
}

function sport_find_button(array $config, string $buttonId): ?array
{
    foreach ($config['groups'] ?? [] as $g) {
        foreach ($g['buttons'] ?? [] as $b) {
            if (($b['id'] ?? null) === $buttonId) {
                return $b;
            }
        }
    }
    return null;
}
