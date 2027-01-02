# Alarm server

Watches your Blood Charts alerts while the app is closed, and sends a message to your phone when one goes off. It also keeps the alerts, drawings, watchlist, layouts and indicators the same on all your devices. It is optional: without it, alerts go off while the app is open. It needs Blood Charts 1.7.0 or newer, and 1.8.0 to share more than alerts.

You run it yourself, on anything that stays on: an old PC, a Raspberry Pi, a home server or a rented one. Nobody else is involved except Binance, for the prices, and [ntfy](https://ntfy.sh), which brings the messages.

## Set it up

You need [Node](https://nodejs.org) 22 or newer, and [Tailscale](https://tailscale.com) on the computer and the phone, signed in to the same account. Tailscale lets your own devices reach the server, and nobody else.

**1. On the PC,** get this repository, open a terminal in the folder `server` and run:

```sh
node setup.mjs --app C:\path\to\BloodCharts.exe
```

It runs the server, gives it a private address, and opens Blood Charts connected to it. The first time, Tailscale has you allow that on a page, which makes the computer's name in Tailscale public. Without `--app` it shows a link to paste in Blood Charts instead, under **Alarm server**. On Windows it asks whether to start with the PC from then on; `node setup.mjs autostart off` ends that.

**Without the Windows app,** leave `--app` out, and open <https://bloodcharts.github.io/> in a browser on the PC. Paste the link there that starts with `https://`. The PC needs Tailscale for that too, and the browser may ask whether the page may reach your local network: allow it.

**2. Add your phone.** In Blood Charts, in the app or in the browser on the PC, open **Alarm server**, choose **Add a phone** and scan the code with the phone's camera. Tap **Connect** on the page that opens. If it doesn't ask, the phone still had an older version of the page: reload it once.

**3. For the messages,** install the [ntfy app](https://ntfy.sh/docs/subscribe/phone/) on the phone and choose **Open in ntfy** on the page. On an iPhone that may do nothing: subscribe to the topic that it shows.

Then try **Send a test message**.

### By hand, or with Docker

`node server.mjs` only runs the server. In Docker:

```sh
docker compose up -d --build
docker compose exec alarms node server.mjs link
```

Either way it shows a **topic** for ntfy and a **link**. The link connects one device, once, within an hour. Run `node server.mjs link` for a new one, with `docker compose exec alarms` before it in Docker. In Blood Charts, open **Alarm server** under the alerts. Paste the link with your server's [`https` address](#the-https-address) in place of `ADDRESS`, and choose **Connect**. On the server's own computer, `http://127.0.0.1:8787/#…` works too. Make a new link for each PC; phones can come through **Add a phone**.

### Sharing

All PCs and phones that connect have the same alerts, drawings, watchlist, layouts and indicators. What you change on one changes on the others within about 15 seconds, or when the app is next opened there. Up to ten devices can connect.

- **The same thing changed on two devices:** the change that reaches the server last counts. A drawing that one device changed and another deleted stays.
- **Undo** only takes back what you did on that device.
- **Connecting a device** adds its drawings, layouts and watchlist to the shared ones. It takes over the indicators that are there. Of two layouts with the same name, its own gets a number.
- **Each device's own** are the open pair and timeframe, other settings, Lua files and the paper account.

Connecting a device adds its alerts to the shared list, so the same alert made on two devices before is there twice. Delete one of them.

## The https address

Without `https`, others on the way could read what you share and the device's key, so the app refuses to connect. A new server can only be reached from its own computer until one of these is in front:

- **[Tailscale](https://tailscale.com)**, without opening anything to the internet. `setup.mjs` does this. By hand, run `tailscale serve --bg 8787` on the server. Use the `https://….ts.net` address that it shows, on the PC too. Your browser may ask whether the page may reach your local network: allow it.
- **Your own domain**, with a web server such as [Caddy](https://caddyserver.com) in front: `caddy reverse-proxy --from alarms.example.com --to localhost:8787`. Put the address in `config.json` as `address`, and `setup.mjs` leaves it alone.

Don't open port 8787 to the internet itself. Tailscale is the safer one, because only your own devices reach the server at all.

## Keep it safe

- **Each device has a key of its own.** `node server.mjs devices` shows them, and `node server.mjs remove NAME` ends the access of one that you lost, without touching the others. What it shared stays on your other devices. The server only keeps a hash of each key.
- **A link that wasn't used yet** lets anyone connect who has it, and then see and change what you share. Don't share it or a picture of it. A new link ends the one before. The code under **Add a phone** is such a link.
- **Only a PC** that connected with a link from the server itself can add phones, with the Windows app or in a browser. A phone can't let others in, and neither can a browser that connected with a code from another device. If the PC that adds phones is gone, or its browser's data was cleared, run `node server.mjs link` for a new link.
- **The phone asks** before it connects to what it scanned. Only agree if the code is from your own PC.
- **The topic** lets anyone read your messages, and so can whoever runs the ntfy server. New servers therefore send messages that don't say which alert went off. For messages with the pair and the price, set `private` to `false`, if possible with your own ntfy server.
- **On a PC** the key is kept so that only your Windows account can read it. On a phone, and in a browser on a PC, it is in the browser's storage for the page, which has no such protection. A program that runs as you on the PC, or someone with your unlocked phone, can get at what you share. With the key of a PC they can also add devices. Remove that device then.
- **The phone page** comes from GitHub. Whoever controls its account could change the page and use your device's key.

### A server from 1.7

It only shares alerts. Get the new version of this folder and restart the server. Your devices stay connected.

### A server from before 1.7

It had one key for all devices. That still works for devices with an older Blood Charts, but they don't share alerts, and the key lets anyone who has it change those devices' lists. To close this:

1. Update the server and Blood Charts on all devices.
2. On each device choose **Disconnect**, then connect with a new link.
3. In `config.json` delete `key`, set `host` to `"127.0.0.1"` (not in Docker) and `private` to `true`, and restart the server.

With Docker, the new `compose.yaml` only lets the server's own computer in. Older devices that used its address at home then can't reach it any more.

## Good to know

- **It watches Binance only.** Alerts on Istanbul and US stocks from Yahoo are shared too, but still need the app open on one of your devices. When one goes off there, you get the message as well.
- **Prices missed** while the server was off or offline are checked when it is back, up to about two weeks. The message then says that it is late.
- **Drawings:** an alert on a line follows it, whichever device moves it. Devices with Blood Charts 1.7 show only the alert and its price.
- **Is it working?** The app shows under the alerts whether the server watches them, and why not. The server can't tell you when it is off itself.
- **A device you no longer have:** choose **Disconnect** there first, while the server is on. What it shared stays for your other devices, until the last one disconnects. If that isn't possible, [remove it](#keep-it-safe) on the server.

## Settings

They are in `config.json`, in the folder `data` beside the server, or in the Docker volume. Restart the server after a change.

| Name | What it is |
|---|---|
| `key` | Only on servers from before 1.7: the one key of devices with an older Blood Charts |
| `private` | `true` for messages that don't say which alert went off, as on new servers |
| `topic` | The ntfy topic |
| `address` | The server's `https` address, which goes into the code for phones. `setup.mjs` fills it in. |
| `page` | The phone version that the code opens, <https://bloodcharts.github.io/> unless you change it |
| `port` | 8787, unless you change it. With Docker, change the first number under `ports` in `compose.yaml` instead. |
| `host` | The address it listens on, `"127.0.0.1"` on new servers, so that only what runs on the same computer reaches it, such as Tailscale or Caddy. Empty is all of them. In Docker, `compose.yaml` decides this instead. |
| `ntfy` | Your own ntfy server, such as `https://ntfy.example.com` |
| `ntfy_token` | An access token, if your topic needs one |
| `spot` | Where Binance's spot prices come from. If your country can't reach Binance's usual address: `{"rest": "https://data-api.binance.vision/api/v3", "live": "wss://data-stream.binance.vision"}` |

## For developers

`rules.mjs` decides when an alert goes off, with the same rules as [`pkg/alerts`](../pkg/alerts/alerts.blood); keep them the same. `server.mjs` does the rest, and `setup.mjs` sets it up. There are no packages to install. Run the tests with `node --test server.test.mjs`.

Every request but `GET /` needs the header `Authorization: Bearer KEY`, with the key of that device. It only gets at its own NAME. `devices.json` has the hashes of the keys, `state.json` the alerts, and `kept.json` the drawings, lists and layouts.

| Request | Does |
|---|---|
| `POST /join` | With the code of a link as the key and `{"name": "NAME"}`: answers with the device's own `key`, and in `messages` where ntfy has its topic. The code then no longer works. |
| `POST /invite` | For a PC that may add phones, which has a NAME that starts with `pc-` and joined with a link from the server itself: answers with the code of a new link as `key`, and with `address`, `page` and how many `devices` there are |
| `PUT /shared/NAME` | Adds a device's alerts to the shared list, `{"alerts": […], "gone": […]}`. Each has a `uid`, and `gone` has the `uid` of those deleted there. `on` is the `uid` of its drawing. The answer has the whole list in `alerts`, those of this device that were deleted elsewhere in `gone`, how many `devices` there are, and `why` and `busy` as below. `kept` changes when something under the next request does. |
| `PUT /kept/NAME` | Takes changes to drawings, lists and layouts, `{"store": "…", "rev": 7, "items": [{"key": "…", "text": "…"}]}`. What a text means is the app's business, and `null` deletes. `rev` is the last change that the device saw. What changed after that isn't taken. The answer has the keys it `took`, what the device hasn't seen in `items`, the new `rev`, `more` if there is more to ask for, and all `keys` if something was deleted. |
| `PUT /alerts/NAME` | For Blood Charts 1.6 and older, with the one key of older servers: replaces a device's own list, `{"alerts": […]}`. The answer's `why` is empty, or says why they aren't watched. `busy` means that it is still connecting to Binance. |
| `DELETE /alerts/NAME` | Forgets the device and its key |
| `POST /test` | Sends a test message |
