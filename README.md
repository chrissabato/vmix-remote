# vMix Remote

A web control surface for running vMix remotely. Each sport has its own config, with
buttons for any vMix function, live tally, a status bar, keyboard shortcuts and
vMix Call return video.

- **PHP 7.4+** with `pdo_sqlite`, `curl`, `simplexml` and `mbstring`
- No build step and no CDN: Tailwind 4.3.3 (browser build) and Elgato's Stream Deck WebHID library are vendored in `assets/vendor/`
- SQLite database and PHP sessions are stored in `data/`

## Install

1. Upload this folder to the web server, e.g. `/var/www/html/remote/`.
2. Make `data/` writable by PHP. (Better: point `data_dir` somewhere outside the web root. See below.)
3. Open `https://…/remote/setup.php`. It checks the server and creates the first admin account.
   After that it does nothing.
4. Log in, click **+ New sport config**, and open **Sport settings** to enter the vMix address.

### Optional `config.php`

Copy `config.sample.php` to `config.php` to change the data folder, the vMix timeout or the session length.

### Requirements on the network

The **web server** talks to vMix, not the operator's browser. vMix's Web Controller must be
enabled (Settings → Web Controller), and its port (default 8088) must be reachable *from the
web server*. Add a firewall rule for the web server's IP if needed.

## Using it

| Role | Can do |
|---|---|
| **Operator** | Pick a sport config and run it. |
| **Admin** | Everything above, plus edit sport configs and manage users. |

**Control surface:** buttons fire on press. A white outline means sent, green means vMix
confirmed, red with a toast means vMix refused it or couldn't be reached. Tally refreshes
every 0.5 s. Program lights red, Preview green, overlays amber. Keyboard shortcuts are shown in
the corner of each button. They pause while the vMix Call video has focus; click outside the
video to resume.

**Lock video** (header, control page) puts a transparent cover over the vMix Call video so mouse
movement doesn't bring up its call controls during a broadcast. Unlock it to click inside the call.
It starts unlocked each time the page opens.

**Editor** (Edit layout):
- Click a button or group title to edit it in the side panel. Drag to rearrange.
- Groups go **beside** the video or **below** it.
- Drag the handle on the video's right edge to set its width (25–80% of the screen), or focus it and use the arrow keys.
- A group's buttons either **wrap to fit** or use **defined rows**: you choose each button's row, each row stays on one line, and buttons shrink on narrow screens. Use “+ Row” or drag buttons between rows.
- *Add buttons from vMix inputs* on a group creates Preview, Cut or Overlay buttons in bulk.
- **Audio faders** (in *Add group*) are upright volume faders for an input (`SetVolume`), the master
  (`SetMasterVolume`), bus A–G (`SetBusXVolume`), or one input's send to a bus (`SetVolumeBusMixerX`,
  Master or A–G), 0–100. They send while dragged (about 10 times a second) and follow vMix's level and
  mute state — except input-to-bus sends, which vMix doesn't report, so those show the last value sent
  from that browser. *Add faders from vMix inputs* creates them in bulk. A fader can have a **Duck**
  button (ticked per fader, level default 60): on, it drops the level to the duck level (never raising
  it); off, it returns to where it was. Moving the fader cancels Duck.
- **Web page** (in *Add group*) embeds a page in an iframe, e.g. stats, a scoreboard or a second vMix Call.
  Choose 16:9, 4:3 or 1:1; below the video its width is Small/Medium/Large, beside it fills the column.
  Operators get reload and open-in-new-tab buttons. Camera/microphone access is off unless ticked.
  Use https:// addresses (browsers block http:// pages on an HTTPS site), and note some sites refuse to be embedded.
- **Test in vMix** runs the button's function immediately, using the saved vMix address.
- **Import…** accepts an exported sport config or the old `baseball/buttons.json`.
- **Export** downloads a backup.
- Ctrl+S saves. Operators see changes after they reload.

### Stream Deck

Elgato Stream Deck **XL** (32 keys) and **MK.2** (15 keys) work as a hardware control surface.

- In the editor, **Stream Deck** opens an 8×4 key grid (the XL). Click a key to choose its button, or
  drag a button from the layout onto a key; drag keys to swap them. The outlined 5×3 corner is what an
  MK.2 shows. A button's panel also shows which key it is on.
- Keys point at on-screen buttons, so they use the same label, color, function and tally. They light up
  red/green/amber with program/preview/overlay, like the screen.
- On the control page, **Connect Stream Deck** appears when the sport config has keys assigned.
  The browser remembers the device and reconnects on later visits and when it is plugged back in.
- Connecting a deck in the editor previews the layout live; pressing a key selects it in the panel.

Requirements: **Chrome or Edge** on a computer (WebHID), the site served over **HTTPS**, and the
Elgato Stream Deck app **quit**. On Linux, allow the browser to open the device with a udev rule,
e.g. `/etc/udev/rules.d/50-elgato-stream-deck.rules`:

```
SUBSYSTEM=="hidraw", ATTRS{idVendor}=="0fd9", MODE="0660", TAG+="uaccess"
```

### Button fields

| Field | Sent to vMix as | Notes |
|---|---|---|
| Function | `Function` | Any vMix shortcut function. The list is just a convenience. |
| Input | `Input` | Title, short title, number or key. Titles survive reordering. |
| Value | `Value` | e.g. bus letter for `AudioBus`, seconds for `ReplayMarkInOutLive` |
| Duration | `Duration` | ms, for transitions |
| Mix | `Mix` | 1–16, for multiple-mix setups |
| Selected name | `SelectedName` | Title field for `SetText` etc. |
| Tally | — | What lights the button up |

**Web request buttons.** Set *When pressed* to **Web request (GET)** and enter a URL instead of a vMix
function. The web server sends a plain GET to that URL (put any parameters in it), so the address must
be reachable from the server. Redirects aren't followed; any reply below HTTP 400 counts as success.
The timeout is `request_timeout_ms` in `config.php` (default 3000). **Test request** in the editor
sends it once and shows the reply.

## Files

```
index.php            app shell (single page app, hash routes)
setup.php            first-run checks + first admin
api/auth.php         login / logout / change password
api/sports.php       sport config CRUD (admin writes)
api/vmix.php         run a saved button (operators) or a test function (admins)
api/state.php        vMix state for tally, normalized from the XML API
api/users.php        user management (admin)
lib/                 PHP code (blocked from the web)
data/                SQLite + sessions (blocked from the web)
assets/js/           ES modules: app.js router, views/, tally.js, theme.js, …
assets/vendor/       Tailwind browser build 4.3.3, Stream Deck WebHID bundle 7.9.0, their licenses
```

## Security notes

- Logins use bcrypt and are rate limited (8 failures per IP per 15 min).
- All writes need the session's CSRF token and a JSON body.
- Operators can only trigger buttons saved in a config. They cannot send arbitrary functions.
  Only admins can set vMix addresses, which keeps the server from being used as an open proxy.
- If you also want the old campus-IP/Basic-Auth gate, you can keep an `.htaccess` `Require`
  block. It works alongside the app login.

## License

MIT, see [LICENSE](LICENSE).

`assets/vendor/tailwindcss-browser-4.3.3.js` is [Tailwind CSS](https://github.com/tailwindlabs/tailwindcss),
© Tailwind Labs, Inc., used under the MIT License. See
[assets/vendor/LICENSE-tailwindcss](assets/vendor/LICENSE-tailwindcss).

`assets/vendor/elgato-stream-deck-webhid-7.9.0.js` is
[@elgato-stream-deck/webhid](https://github.com/Julusian/node-elgato-stream-deck) 7.9.0 and its
dependencies, bundled into one ES module with esbuild; MIT (tslib: 0BSD). See
[assets/vendor/LICENSE-elgato-stream-deck](assets/vendor/LICENSE-elgato-stream-deck).
