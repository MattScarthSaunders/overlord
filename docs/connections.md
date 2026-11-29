# Connections: talking to the overlord from outside the app

The app runs a **connection server** (Settings → Connections). Anything on
your network can talk to the overlord through it once you've allowed it: a
phone, a desk gadget, a script. The overlord is the brain. A device's
messages go into his one conversation, shown on his scroll as "via <device>",
and his replies, actions and state go back to it.

Code: `electron/connections/`
- `ConnectionServer.ts`: HTTP, pairing, devices
- `phone/page.html`: the phone page (`Tls.ts`: its certificate)
- `GenericLink.ts`: the generic protocol
- `LegacyDeviceLink.ts`: the original device protocol
- `OverlordBridge.ts`: device ↔ overlord
- `Speaker.ts` and `Voice.ts`: speech

## Settings (Settings → Connections)

| Setting | Default | |
|---|---|---|
| Network name | `agent-controller` | Announced as `<name>.local`, with a `_agent-controller._tcp` service whose `path` is `/connect`. |
| Port | 7801 | Phones use the next port up (7802) for HTTPS. |
| Who can connect | Devices on this network | Or *only programs on this computer* (listens on 127.0.0.1 only, not announced). |
| Announce it on the network | on | Bonjour/mDNS. Off: devices need the address. |
| New devices | Ask me each time | Or *don't accept new ones*: unknown devices are turned away without asking. Paired ones still connect. |

Saving restarts a running server. Fresh mode (`"fresh": true` in `dev.json`) always
uses ports 7821 and 7822 and doesn't announce itself.

The overlord answers one request at a time, whether it comes from the app or
a device. A request that arrives while he's busy is refused with `busy`.

## Pairing

Every device must be allowed in the app before it can talk to him.

1. A device connects without a key and says hello.
2. The server gives it a 4-digit code to show, if it can.
3. The app asks you: "Who goes there?", with the same code.
4. Once you allow it, the device gets a **key**. It sends that key from then
   on, and the server only stores a hash of it.

Requests expire after 5 minutes. Remove a device in Settings to revoke its key.

Scripts that can't pair themselves get a key from Settings → Connections →
*Keys for scripts*.

## From a phone

The server has its own page for phones: hold to talk to him and hear him
answer, or type, with his replies written out as they come.

1. Turn on the connection server in Settings → Connections, with **Who can
   connect** on *Devices on this network*. For his voice, add an OpenAI key
   under **Speech** (without one he answers in writing, and holding to talk
   says speech isn't set up).
2. On the phone, on the same Wi-Fi, scan the QR code under **Where to
   connect**, or open the **Phones** address: `https://<your Mac's
   address>:7802/`.
3. The phone warns that the connection isn't private, because the page's
   certificate is the app's own and no authority vouches for it. Carry on to
   the page (Safari: *Show Details* → *visit this website*; Chrome:
   *Advanced* → *Proceed*).
4. Name the phone and choose *Ask to connect*. The app asks "Who goes there?":
   check the codes match and choose **Allow**. The phone remembers its key.
5. To keep it a tap away, add the page to the home screen (Safari: Share →
   *Add to Home Screen*; Chrome: ⋮ → *Add to Home screen*).

On the page: hold the microphone button to talk and let go to send, or tap to
start and tap again to send. **Stop** cuts him off and drops what he was
doing for you. The speaker button switches his voice off: replies are then
written only, and longer, since he's no longer keeping them speakable. On an
iPhone, the ring/silent switch mutes his voice.

Why HTTPS: phone browsers only let a page use the microphone if it's secure.
The same page over plain HTTP (`http://<address>:7801/`) works for typing,
and links to the secure one. The certificate is made once, with macOS's
`openssl`, in the app's data folder (`connections-tls/`, see
`docs/app-data.md`); delete that folder to have a new one made.

If the page loads but never connects (an iPhone may not carry the warning
over to the connection the page opens), or the home-screen version won't
open, trust the certificate for good: open `https://<address>:7802/certificate`
on the phone and install it (iPhone: Settings → *Profile Downloaded* →
Install, then Settings → General → About → *Certificate Trust Settings* →
turn it on). Not needed on most phones.

## Generic protocol: `ws://<host>:7801/connect`

JSON text frames. Audio, if any, is binary frames: one type byte, then raw
PCM (16-bit little-endian, mono, 16 kHz).

**Device → server**

| Message | |
|---|---|
| `{"type":"hello","name":"Kitchen tablet","kind":"tablet","key":"…","capabilities":{"text":true,"voice_in":false,"voice_out":false}}` | First, always. Leave out `key` to pair. The key can also be sent as `?key=` or `Authorization: Bearer`. |
| `{"type":"message","id":"m1","text":"Which goblins are busy?"}` | Ask him something. `id` is optional and is echoed on the reply. |
| `{"type":"listen_start","id":"v1"}`, then binary `0x01` + PCM, then `{"type":"listen_end"}` | Ask by voice. Needs a speech key. Maximum 60 seconds. |
| `{"type":"cancel"}` | Stop his speech and his work on your request. |
| `{"type":"ping"}` | Answered with `{"type":"pong"}`. |

Wait for `welcome` before sending anything else. Messages sent during
pairing are dropped.

**Server → device**

| Message | |
|---|---|
| `{"type":"pairing","code":"0427","expires_in":300}` | Show the code; wait for approval. |
| `{"type":"paired","device_id":"…","key":"…"}` | Approved. Store the key. |
| `{"type":"welcome","device_id":"…","name":"…","overlord":{"name":"The Overlord","state":"idle"},"voice":true}` | Ready. `voice`: whether speech is set up. |
| `{"type":"state","state":"idle" \| "listening" \| "thinking" \| "talking"}` | What he's doing, for any request, the app's included. |
| `{"type":"heard","id":"v1","text":"…"}` | What he heard on a voice request (`""`: nothing). |
| `{"type":"reply","id":"m1","delta":"…"}` | His reply, streamed. |
| `{"type":"action","id":"m1","text":"Opened agent-controller"}` | Something he did in the app along the way. |
| `{"type":"reply_done","id":"m1","text":"…"}` | The whole reply. |
| `{"type":"say","text":"…"}`, then binary `0x02` + PCM | Only with `voice_out`. Each spoken sentence: its caption, then its audio, paced in real time. |
| `{"type":"error","code":"busy" \| "failed" \| "unknown_key" \| "denied" \| "no_voice" \| …,"message":"…","id":"…"}` | |

If a device says it has `voice_out`, or can listen but not read text, he's
told his reply will be spoken: he answers in a few short sentences with no
markdown.

## Scripts: HTTP

```sh
curl -s http://<host>:7801/v1/message \
  -H "Authorization: Bearer $KEY" \
  -d '{"text":"Show me every open thread"}'
# → {"reply":"…","actions":["Showed the open threads"]}
```

Responses:
- `401`: the key is missing or wrong.
- `409`: he's busy with another request.
- `"spoken": true`: asks for a short, speakable reply.

`GET /v1/status` returns `{"overlord":"idle"|"thinking"|"talking"}`.

## The original device protocol: `ws://<host>:7801/device`

What the ESP32-S3 box speaks. Setting one up, start to finish: `docs/esp32-s3-box.md`.

Kept so firmware written for it keeps working, but new devices should use
`/connect`. It covers:
- push-to-talk PCM audio
- animated `face` states
- captions (`say`)
- binary `AUDIO_OUT` speech and `PING`/`PONG`

The wire format is in `electron/connections/deviceProtocol.ts`. Devices are known by their
`device_id`. A new one pairs the same way: it gets `pair_code`, then
`paired` once you allow it. The server also announces a `_<name>._tcp`
service, which that firmware browses for.

## Speech

An OpenAI key is needed for speech:
- speech to text: `gpt-4o-mini-transcribe`
- text to speech: `gpt-4o-mini-tts`

Set the key in Settings → Connections. Without a key, devices still work by
text.

Two names in it are fixed by that firmware: face messages give the
expression in a field called `igor`, and the server is looked for on the
network as `hexi` (if devices were carried over, below). Renaming either
would stop those devices understanding the app.

## Carried over from the earlier local server

The first time the server starts, it carries over the setup of the app's
earlier local server (its folder, `~/.hand`, is only ever read), once:
- devices it had paired, so they reconnect without pairing again
- its OpenAI key
- the network name `hexi`, which those devices look for (if any were paired)
