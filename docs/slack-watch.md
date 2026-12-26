# Watching Slack

Overlord can watch Slack for messages meant for you (DMs, @mentions, replies in
threads you're in) and judge whether each conversation needs work. It's a
practice run for now: click the raven on the left orb to see what
it *would* have done, and mark each call right or wrong. Nothing here starts a thread, posts to
Slack or touches a workspace. It's off until you turn it on.

## The raven

| Raven | Meaning |
| --- | --- |
| Pale number | Cases that would have a thread on the go |
| Amber number | Cases that need you: to say which workspace, or to change a key |
| Awake, no number | Watching, with nothing on |
| Asleep | Off |
| Red `!` | Not watching: the panel says why |

A case stops counting once you've marked it right or wrong. When threads are
started for real, the numbers will count those instead.

## How it works

1. **Poll** (`electron/slack/SlackPoller.ts`, `plugin/register.ts`). Once a
   minute a small Claude Code plugin searches Slack through your claude.ai
   connector. It runs in a hidden `claude` process that's never given a prompt,
   so polling uses no model. The process ends when the app does.
2. **Filter** (`plugin/redact.ts`). In that process, before a message goes
   anywhere, keys are taken out and messages that may hold a secret are held
   back. The app filters again on arrival.
3. **Group** (`Cases.ts`). One case per Slack thread, or per stretch of a DM
   (split by 4 hours' silence). Each message counts once.
4. **Judge** (`Triage.ts`). Once a conversation has been quiet for 90 seconds
   (10 minutes at most), a small model with no tools gives a score, a reason and
   a likely repository. If it carries on, it's judged again after 10 minutes,
   then 30, then hourly. At most 150 judgements a day.

After sleep or a restart it carries on from the last successful poll, up to 3
days back. Each poll looks 30 minutes further back than it needs to, as Slack's
search can be slow to show a message. The panel says how slow it's been, and
"Did it miss one?" checks a message you know of.

## Secrets

- Known kinds of key, and any random-looking string (UUIDs and commit hashes
  too), become `[hidden: possible key]`.
- A message is held back whole if it mentions passwords, a token ("tokens" is
  fine: that's usually just talk), secrets, API keys, login details or `.env` files, or looks like configuration. So is a short
  or odd-looking message within 10 minutes of one in the same conversation.
- Links lose their query, and links to secret-sharing sites are hidden. Files are
  never fetched.
- If the filter fails, the message is held back.

A repository's own name (`token-service`) doesn't count as a mention.

### If the model spots one

The model also looks for keys the filter missed, and names the messages by
number. Its answer is then thrown away, those messages (and any short reply
beside them, and the same text elsewhere) are wiped, you're alerted, and the
conversation is judged again without them. There's no context to clear: each
judgement is its own run, with nothing saved. After three rounds the whole
conversation is held back.

By then the key has been sent to Anthropic once, and wiping can't undo that.
**Change the key.**

### Limits

**It isn't a guarantee.** A secret that looks like ordinary words, with nothing
around it to give it away, gets past the filter, and the model may not spot it either. And it only covers this watcher: other
Claude threads that read Slack see messages as they are.

`npm test` checks the filter. `npm run test:slack-leak` runs everything against a
stand-in Slack full of made-up secrets, with a few real (very small) model
requests, then searches the app's data, what the model was sent and Claude's own
files for them. Run both after changing anything in `electron/slack/`.

## Posting

The Slack connector itself can post. The plugin can only call the three reading
tools listed at the top of `register.ts`; keep it that way.

## Data

`~/.overlord/slack/`, readable only by you: `settings.json`, and `cases.json`
(filtered messages; cases are dropped after 30 days).
