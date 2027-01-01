# Alarm server

Watches your Blood Charts alerts while the app is closed, and sends a message to your phone when one goes off. It also keeps the alerts the same on all your devices. It is optional: without it, alerts go off while the app is open. It needs Blood Charts 1.4.0 or newer.

You run it yourself, on anything that stays on: an old PC, a Raspberry Pi, a home server or a rented one. Nobody else is involved except Binance, for the prices, and [ntfy](https://ntfy.sh), which brings the messages.

## Set it up

**1. Start the server.** Get this repository and open a terminal in the folder `server`. With [Node](https://nodejs.org) 22 or newer:

```sh
node server.mjs
```

Or with Docker:

```sh
docker compose up -d --build
docker compose exec alarms node server.mjs link
```

Either way it shows a **topic** and a **link**. To see them again, run `node server.mjs link`.

**2. On your phone,** install the [ntfy app](https://ntfy.sh/docs/subscribe/phone/) and subscribe to the topic.

**3. In Blood Charts,** open **Alarm server** under the alerts. Paste the link with your server's address in place of `ADDRESS`, such as `http://192.168.1.5:8787/#…`, and choose **Connect**. Then try **Send a test message**.

All PCs and phones that connect share one list of alerts. What you add, delete or dismiss on one changes on the others within about 15 seconds, or when the app is next opened there. Devices with Blood Charts 1.6 or older each keep a list of their own, up to ten of them.

After you update the server, restart the app on your devices so that they start sharing. Connecting a device adds its alerts to the shared list, so the same alert made on two devices before is there twice. Delete one of them.

## The phone version, and away from home

The web page can only talk to a server with `https`. Two ways to get that:

- **[Tailscale](https://tailscale.com)**, without opening anything to the internet. With it on the server and on your phone, run `tailscale serve --bg 8787` on the server. Use the `https://….ts.net` address that it shows. Your browser may ask whether the page may reach your local network: allow it.
- **Your own domain**, with a web server such as [Caddy](https://caddyserver.com) in front: `caddy reverse-proxy --from alarms.example.com --to localhost:8787`.

Don't open port 8787 to the internet itself. Without `https`, others on the way can read the key.

## Good to know

- **Keep the link and the topic to yourself.** The link lets anyone change your alerts, and the topic lets anyone read your messages.
- **It watches Binance only.** Alerts on Istanbul and US stocks from Yahoo are shared too, but still need the app open on one of your devices. When one goes off there, you get the message as well.
- **Prices missed** while the server was off or offline are checked when it is back, up to about two weeks. The message then says that it is late.
- **Drawings:** it knows the lines as they were when the app was last open on the device you drew them on. Your other devices show the alert and its price, but not the line.
- **Is it working?** The app shows under the alerts whether the server watches them, and why not. The server can't tell you when it is off itself.
- **A device you no longer have:** choose **Disconnect** there first, while the server is on. Its alerts stay for your other devices, until the last one disconnects. If that isn't possible, stop the server, delete `state.json` in its data folder and start it again. Your other devices send their alerts again within a minute, once the app is open there.

## Settings

They are in `config.json`, in the folder `data` beside the server, or in the Docker volume. Restart the server after a change.

| Name | What it is |
|---|---|
| `key` | The part of the link after `#` |
| `topic` | The ntfy topic |
| `port` | 8787, unless you change it. With Docker, change the first number under `ports` in `compose.yaml` instead. |
| `host` | The address it listens on, all of them unless you set it. Use `"127.0.0.1"` behind Caddy or Tailscale on the same computer, so that nothing else reaches it directly. Leave it out with Docker. |
| `ntfy` | Your own ntfy server, such as `https://ntfy.example.com` |
| `ntfy_token` | An access token, if your topic needs one |
| `spot` | Where Binance's spot prices come from. If your country can't reach Binance's usual address: `{"rest": "https://data-api.binance.vision/api/v3", "live": "wss://data-stream.binance.vision"}` |

## For developers

`rules.mjs` decides when an alert goes off, with the same rules as [`pkg/alerts`](../pkg/alerts/alerts.blood); keep them the same. `server.mjs` does the rest. There are no packages to install. Run the tests with `node --test server.test.mjs`.

Every request but `GET /` needs the header `Authorization: Bearer KEY`.

| Request | Does |
|---|---|
| `PUT /shared/NAME` | Adds a device's alerts to the shared list, `{"alerts": […], "gone": […]}`. Each has a `uid`, and `gone` has the `uid` of those deleted there. The answer has the whole list in `alerts`, those of this device that were deleted elsewhere in `gone`, and `why` and `busy` as below. |
| `PUT /alerts/NAME` | For Blood Charts 1.6 and older: replaces a device's own list, `{"alerts": […]}`. The answer's `why` is empty, or says why they aren't watched. `busy` means that it is still connecting to Binance. |
| `DELETE /alerts/NAME` | Forgets the device |
| `POST /test` | Sends a test message |
