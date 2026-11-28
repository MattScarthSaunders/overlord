# Connections: talking to the overlord from outside the app

The app runs a **connection server** (Settings → Connections). Anything on
your network can talk to the overlord through it once you've allowed it: a
phone, a desk gadget, a script. The overlord is the brain. A device's
messages go into his one conversation, shown on his scroll as "via <device>",
and his replies, actions and state go back to it.

Code: `electron/connections/`
- `ConnectionServer.ts`: HTTP, pairing, devices
- `GenericLink.ts`: the generic protocol
- `LegacyDeviceLink.ts`: the original device protocol
- `OverlordBridge.ts`: device ↔ overlord
- `Speaker.ts` and `Voice.ts`: speech

## Settings (Settings → Connections)

| Setting | Default | |
|---|---|---|
| Network name | `agent-controller` | Announced as `<name>.local`, with a `_agent-controller._tcp` service whose `path` is `/connect`. |
| Port | 7801 | |
| Who can connect | Devices on this network | Or *only programs on this computer* (listens on 127.0.0.1 only, not announced). |
| Announce it on the network | on | Bonjour/mDNS. Off: devices need the address. |
| New devices | Ask me each time | Or *don't accept new ones*: unknown devices are turned away without asking. Paired ones still connect. |

Saving restarts a running server. Fresh mode (`"fresh": true` in `dev.json`) always
uses port 7821 and doesn't announce itself.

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

Kept so firmware written for it keeps working, but new devices should use
`/connect`. It covers:
- push-to-talk PCM audio
- animated `face` states
- captions (`say`)
- binary `AUDIO_OUT` speech and `PING`/`PONG`

The wire format is in `hand/packages/protocol`. Devices are known by their
`device_id`. A new one pairs the same way: it gets `pair_code`, then
`paired` once you allow it. The server also announces a `_<name>._tcp`
service, which that firmware browses for.

## Speech

An OpenAI key is needed for speech:
- speech to text: `gpt-4o-mini-transcribe`
- text to speech: `gpt-4o-mini-tts`

Set the key in Settings → Connections. Without a key, devices still work by
text.

## Carried over from the earlier local server

The first time the server starts, it carries over the setup of the app's
earlier local server (`~/.hand`), once:
- devices it had paired, so they reconnect without pairing again
- its OpenAI key
- the network name `hexi`, which those devices look for (if any were paired)

### The earlier server itself

The old Igor server is no longer started by the app. That includes its own
LLM brain, people, vault and its Slack, Calendar and wiki tools. With full
reach, the overlord can use your Claude or Cursor connectors instead.

Its code (`hand/`, `electron/HandServer.ts` and the `hand*` IPC) is still in
the repo, unused, until it's deleted.
