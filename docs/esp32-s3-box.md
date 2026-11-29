# Setting up an ESP32-S3 box

## What it is

Spotpear's ESP32-S3 1.28" box is a small desk device you can use to talk to
the overlord without touching the app. It has a round touchscreen face, a
microphone, a speaker and a button. Hold the button (or touch the glass), ask
him something, let go, and he answers out loud while his words scroll across
the screen. The face shows what he's up to: listening, thinking, talking, or
working in the app for you.

It talks to the app's connection server over your Wi-Fi, so the app has to be
running on a Mac on the same network. Everything the box says goes into the
overlord's one conversation, shown on his scroll as "via <device>", so you can
start something at your desk and follow it up in the app.

## The hardware

Spotpear's **ESP32-S3 1.28" box** (`sp-esp32-s3-1.28-box`, sold as a
"XiaoZhi" AI voice board):

| Part | |
|---|---|
| Chip | ESP32-S3R8, 8 MB octal PSRAM |
| Screen | 1.28" round GC9A01 LCD (240×240), CST816 touch |
| Audio | ES8311 codec, with a microphone and a small speaker |
| Button | BOOT (GPIO 0); a touch on the glass works too |
| Wi-Fi | 2.4 GHz only |
| Power | USB-C |

### Similar devices

Any ESP32-S3 voice board with a screen, a microphone and a speaker can do the
same job. Many are sold for the open-source *xiaozhi-esp32* project, for example
Espressif's ESP32-S3-BOX-3 and M5Stack's CoreS3. They have the same kinds of
parts in different places, so the firmware's pin setup (`display.c`,
`touch.c`, `audio.c`) has to change for each board. The Spotpear box needs no
changes.

You don't need one of these at all to talk to the overlord from another
device: a phone or tablet can open the app's phone page, and a script can
use the generic protocol (both in `docs/connections.md`).

## The firmware

The box runs firmware written for the app's original device protocol
(`ws://<host>:7801/device`, see `docs/connections.md`). The firmware isn't part
of this repo. It's an ESP-IDF 5.x project; to build and flash it, with the
box plugged in over USB:

```bash
. $IDF_PATH/export.sh
cd <firmware>/esp32s3
idf.py set-target esp32s3
idf.py build
idf.py -p /dev/cu.usbmodem* flash monitor
```

One image fits every box: each takes its device id from its Wi-Fi MAC
address, so nothing is set per box. The firmware has a default server
address built in; you set your Mac's when you set up the Wi-Fi, below.

## Set it up

### 1. Get the app ready

In the app, open Settings → Connections:

1. Turn on **Run the connection server**.
2. Leave **Who can connect** on *Devices on this network* and **New devices**
   on *Ask me each time*.
3. Set the **network name** to `hexi` and keep **Announce it on the network**
   on. The firmware looks for a server called `hexi` on the network when it
   can't reach its saved address, so with this name the box finds the Mac
   by itself, even after the Mac's address changes. (Any other name works
   too, but then the box only knows the address you give it.)
4. Under **Speech**, add an OpenAI API key. Without one the box can still
   connect and show captions, but it can't hear you or speak.
5. Save. **Where to connect** shows the server's address. Note your Mac's
   address on the network too: `ipconfig getifaddr en0` (or `en1`).

The first time the server starts, macOS may ask whether the app may accept
incoming connections: allow it, or the box can't reach it.

### 2. Put the box on your Wi-Fi

1. Power the box up. On first boot (or with no saved network) it opens a
   Wi-Fi hotspot called `Xiaozhi-XXXX` and shows a QR code for it.
2. Join that hotspot from your phone or laptop. The setup page opens (scan the
   QR if it doesn't).
3. Choose your Wi-Fi network (2.4 GHz; the box can't see 5 GHz networks) and
   enter its password.
4. Set **Gateway** to the app's device address, with your Mac's address in it:
   `ws://<your-mac's-address>:7801/device` (for example
   `ws://192.168.1.20:7801/device`).
5. Save. The box joins your Wi-Fi and connects to the app.

To get back to the setup page later, hold the BOOT button while the box
says "initialising ...".

### 3. Pair it

1. The box connects without a key and shows **PAIRING CODE** with a 4-digit
   code. A code lasts five minutes; it shows the next one by itself.
2. The app asks **"Who goes there?"** with the same code. Check they match
   and choose **Allow**.
3. The box saves its key, reconnects, waves, and says "The Overlord hears
   you."

It's listed under **Devices** in Settings → Connections from then on, and
reconnects by itself whenever the app is running.

## Using it

| Do this | And |
|---|---|
| Hold the button, or touch and hold the glass | He listens for as long as you hold. Let go to send. |
| Tap | Start listening; tap again to send. |
| Press while he's talking | He stops, and drops what he was doing for you. |

He answers in a few short spoken sentences, captioned on the screen. While he
works in the app (opening a workspace, finding threads) the face says what
he's doing. He handles one request at a time, from the app or any device: ask
while he's busy and he'll tell you so.

## When something's wrong

| What you see | What to do |
|---|---|
| The box never connects | Check the app is running, the connection server is on, and **Who can connect** is *Devices on this network*. The box and the Mac must be on the same network, and the Mac must allow incoming connections for the app. |
| The Mac's address changed | With the network name `hexi`, the box finds it again by itself. Otherwise reopen the box's setup page and change **Gateway**, or over USB serial type `gateway ws://<address>:7801/device` (it reconnects at once and keeps it). `gateway` on its own prints the current address. |
| It shows a pairing code again | It isn't paired any more, for example because it was removed in Settings. Pair it again. |
| No pairing request in the app | **New devices** is set to *Don't accept new ones*, or the code expired: wait for the next one. |
| "Voice is not set up in the app yet." | Add an OpenAI key under Settings → Connections → Speech. |
| "I didn't catch that." | Nothing was heard: hold a little longer and speak up. |
| Running the app in fresh mode | A fresh run uses port 7821 and isn't announced, so the box stays with your normal app. |

To stop a box connecting, remove it under **Devices** in Settings →
Connections. Its key stops working and it goes back to showing a pairing code.

The serial console (`idf.py -p /dev/cu.usbmodem* monitor`) also takes `id`
(the box's device id), `status`, and `down` / `up` / `tap` / `double` for the
button.
