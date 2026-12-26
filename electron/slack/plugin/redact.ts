/**
 * Keeps keys, tokens and passwords in Slack messages away from every AI, and
 * off disk. Runs inside the Slack poller (register.ts) on each message, before
 * the message goes anywhere else; the app runs it again on what arrives.
 *
 * It errs towards hiding: a recognised or random-looking string is replaced,
 * and a message that might hold a secret in some other form is withheld whole.
 * No list of patterns is complete, so nothing here is a guarantee.
 *
 * Self-contained (no imports): this file is also copied out as part of the
 * poller plugin. See docs/slack-watch.md.
 */

export type Redacted = {
    /** Safe to pass on; empty when withheld. */
    text: string;
    withheld: boolean;
    /** How many strings were replaced. */
    hidden: number;
    /** Why it was withheld, in words that never quote the message. */
    reason: string | null;
};

export const hiddenKey = '[hidden: possible key]';
const hiddenLink = '[hidden: private link]';
const hiddenNumber = '[hidden: long number]';

/** Recognised credentials, wherever they sit in the text. */
const knownSecrets: RegExp[] = [
    // AWS access key ids (the message is withheld too: the secret half is usually beside it).
    /\b(?:AKIA|ASIA|AROA|AIDA|ABIA|ACCA)[A-Z0-9]{12,}/g,
    // Google: API keys, OAuth tokens and client secrets.
    /\bAIza[\w-]{20,}/g,
    /\bya29\.[\w.-]+/g,
    /\bGOCSPX-[\w-]+/g,
    /\b1\/\/0[\w-]{20,}/g,
    // GitHub, GitLab.
    /\bgh[pousr]_\w{16,}/g,
    /\bgithub_pat_\w+/g,
    /\bgl(?:pat|ptt|dt|rt|cbt|soat|ft)-[\w.-]{10,}/g,
    // Slack.
    /\bxox[a-z](?:\.xox[a-z])?-[\w.%/+=-]+/gi,
    /\bxapp-[\w-]+/gi,
    // Service keys: sk-, sk_, sk., tk1., pk2_ and the like, whatever follows.
    /(?<![A-Za-z0-9])(?:[sptra]k|whsec)\d{0,3}[-_.:][\w.~+/=-]{6,}/gi,
    // Package registries, hosts and mail.
    /\bnpm_\w{16,}/g,
    /\bpypi-[\w-]{16,}/g,
    /\bdckr_(?:pat|oat)_[\w-]+/g,
    /\bdop_v1_\w+/g,
    /\bhf_\w{16,}/g,
    /\bshp(?:at|ca|pa|ss)_\w+/g,
    /\bSG\.[\w-]{10,}\.[\w-]{10,}/g,
    /\bglsa_\w+/g,
    /\bglc_[\w+/=]+/g,
    /\bhvs\.[\w-]+/g,
    /\bAGE-SECRET-KEY-\w+/g,
    /\b(?:AC|SK)[0-9a-f]{32}\b/g,
    // A Telegram bot's id and token.
    /\b\d{8,10}:[\w-]{30,}/g,
    // JSON web tokens, signed or cut short.
    /\beyJ[\w-]{8,}(?:\.[\w-]*){0,4}/g,
    // Authorization headers.
    /\b(?:Bearer|Basic)\s+[\w.~+/=-]{8,}/g,
];

/** Seen anywhere, the whole message goes: what's beside it can't be trusted. */
const withholdAlways: Array<[RegExp, string]> = [
    [/-----\s*(?:BEGIN|END)\b|\bPuTTY-User-Key-File\b/i, 'part of a key file'],
    [/\b(?:AKIA|ASIA)[A-Z0-9]{12,}/, 'a cloud access key'],
    [/\b(?:pass\s?(?:word|code|phrase|wd)s?|pwds?|pw|pass)\b\s*(?:[:=]|\bis\b)/i, 'what looks like a password'],
    [/pass(?:words?|codes?|phrases?|wds?)|\bpwds?\b/i, 'talk of a password'],
    [/\bcred(?:s|entials?)\b|_credentials?\b|\blog-?ins?\s*(?:[:=]|\bis\b|\bare\b|\bwith\b)|\blog ?in (?:with|using|as)\b|\bsign ?in (?:with|using|as)\b/i, 'talk of login details'],
    [/secrets?(?![a-z])/i, 'talk of a secret'],
    // One token is usually a key; "tokens" are usually being counted or discussed.
    [/token(?![a-z])/i, 'talk of a token'],
    [/(?:api|access|private|signing|encryption|ssh|service|license|auth|account|master|secret|client|deploy|public|prod|dev|staging|test|live|sandbox)[\s_-]?keys?(?![a-z])/i, 'talk of a key'],
    [/\b(?:the|new|your|my|this|that|a) keys?\s*(?:[:=]|\bis\b)|\bkeys?\s*[:=]/i, 'talk of a key'],
    [/(?:^|[\s/`"'(<])\.env\b|\benv(?:ironment)? (?:vars?|variables?|file)\b|\.(?:pem|p12|pfx|keystore|jks|kdbx|ovpn)\b|\bid_(?:rsa|ed25519|ecdsa|dsa)\b|\.npmrc\b|\.netrc\b|\bkubeconfig\b/i, 'talk of a file that holds secrets'],
    [/\b(?:otp|2fa|mfa|totp|one[- ]time|verification|security|auth(?:entication|orization)?|backup|recovery|login|access|sms)\s*(?:code|pin|number)s?\b|\bpin\s*(?:[:=]|\bis\b|\bcode\b)|\bcode\s*(?:[:=]|\bis\b)\s*\S*\d/i, 'talk of a login code'],
    [/\b(?:cvv|cvc|card number|sort code|iban|account number)\b/i, 'talk of card or bank details'],
    [/\bauthorization\s*[:=]|\bset-cookie\b|\bcookie\s*[:=]|\bx-[a-z-]*(?:key|auth)[a-z-]*\s*:/i, 'a request header'],
    // NAME=value, as in an .env file or a shell export.
    [/(?:^|[\s`;])(?:export\s+)?[A-Z][A-Z0-9_]{2,}\s*=\s*\S/m, 'what looks like configuration'],
    [/\b(?:AccountKey|SharedAccessKey|SharedAccessSignature|DefaultEndpointsProtocol)\s*=/i, 'a connection string'],
    // scheme://user:pass@host
    [/\b[a-z][a-z0-9+.-]*:\/\/[^\s/@:]*:[^\s@/]+@/i, 'a link with a login in it'],
    [/\b(?:curl|wget|http)\b[^\n]*\s(?:-u|--user|--password|-p)[\s=]?\S+/i, 'a command with a login in it'],
];

/** Services for handing over a secret: the link alone opens it. */
const secretLinkHosts = /(?:onetimesecret|ots\.|privnote|1password|bitwarden|send\.|password\.link|pwpush|yopass|scrt\.link|cryptgeon|safenote|temp\.pm|doppler|lastpass|dashlane|pastebin|hastebin|ghostbin|dpaste|rentry|privatebin|vault\.|hooks\.slack\.com|webhook)/i;

/** Control, zero-width and other unseen characters that could split a key up. */
const unseen = /[\u0000-\u0008\u000b-\u001f\u007f\u00ad\u034f\u061c\u115f\u1160\u17b4\u17b5\u180b-\u180f\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufe00-\ufe0f\ufeff\u{e0000}-\u{e0fff}]/gu;

/**
 * One message's text, made safe. `safeNames`: names that may contain a
 * trigger word without meaning one (the user's own repositories, such as
 * "token-service"). Never throws: any trouble withholds the message.
 */
export function redact(raw: unknown, safeNames: readonly string[] = []): Redacted {
    try {
        if (typeof raw !== 'string') {
            return withhold('something that is not text');
        }
        const text = plain(raw);
        const checked = withoutNames(text, safeNames);
        for (const [pattern, reason] of withholdAlways) {
            if (pattern.test(checked)) {
                return withhold(reason);
            }
        }
        if (looksLikeConfig(checked)) {
            return withhold('what looks like configuration');
        }
        return hide(text);
    } catch {
        return withhold('something that could not be checked');
    }
}

/** For short labels (a person's or channel's name): secrets out, never withheld whole. */
export function redactLabel(raw: string, length = 80): string {
    try {
        return hide(plain(raw)).text.slice(0, length);
    } catch {
        return '';
    }
}

/**
 * Whether a message could be the other half of one that was withheld: "what's
 * the login?", then just "bluehorse42". Few words, or any odd-looking one.
 */
export function couldBeAnswer(text: string): boolean {
    const words = text.replace(/<@[^>]*>|:[\w+-]+:/g, ' ').split(/\s+/).filter(Boolean);
    return words.length <= 3
        || words.some((word) => /[a-z]\d|\d[a-z]/i.test(word) || /[^\s\w.,;:!?'"()/@#<>|&-]/.test(word) || /`/.test(word));
}

function withhold(reason: string): Redacted {
    return { text: '', withheld: true, hidden: 0, reason };
}

/** As a reader would see it: entities decoded, look-alike forms folded, unseen characters gone. */
function plain(raw: string): string {
    return raw
        .replace(/&(?:amp|#38);/g, '&')
        .replace(/&(?:lt|#60);/g, '<')
        .replace(/&(?:gt|#62);/g, '>')
        .replace(/&(?:quot|#34);/g, '"')
        .replace(/&(?:apos|#39);/g, "'")
        .replace(/&nbsp;/g, ' ')
        .normalize('NFKC')
        .replace(unseen, '');
}

function withoutNames(text: string, names: readonly string[]): string {
    let result = text;
    for (const name of names) {
        if (name.length >= 4) {
            const quoted = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
            result = result.replace(new RegExp(`(?<![\\w-])${quoted}(?![\\w-])(?!\\s*[:=])`, 'gi'), 'name');
        }
    }
    return result;
}

/** Two or more lines of `name: value` or `name = value`, or JSON-like pairs. */
function looksLikeConfig(text: string): boolean {
    const pairs = text.split('\n').filter((line) => (
        /^[\s>`]*(?:-\s+)?["']?[A-Za-z][\w.-]*["']?\s*(?::|=>?)\s*["']?[^\s"'/][^\s]*["']?,?\s*`*$/.test(line)
    ));
    const json = text.match(/["'][\w.-]+["']\s*:\s*["'][^"']+["']/g) ?? [];
    return pairs.length >= 2 || json.length >= 2;
}

function hide(text: string): Redacted {
    let hidden = 0;
    const count = (put: string) => {
        hidden += 1;
        return put;
    };
    let result = text;
    for (const pattern of knownSecrets) {
        result = result.replace(pattern, () => count(hiddenKey));
    }
    // Links next, whole, so what's left of one isn't judged as a random string.
    const kept: string[] = [];
    const keep = (value: string) => `\u0001${kept.push(value) - 1}\u0001`;
    // Slack's own references: <@U123|name>, <#C123|name>, <!here>.
    result = result.replace(/<[@#!][A-Za-z0-9^]*(?:\|([^>]*))?>/g, (whole, label?: string) => (
        keep(label === undefined ? whole : whole.replace(`|${label}`, `|${hideRandom(label, count)}`))
    ));
    result = result.replace(/\b[a-z][a-z0-9+.-]*:\/\/[^\s<>|)\]"'`]+/gi, (link) => keep(cleanLink(link, count)));
    result = hideRandom(result, count);
    result = result.replace(/\u0001(\d+)\u0001/g, (_whole, index: string) => kept[Number(index)] ?? hiddenKey);
    return { text: result, withheld: false, hidden, reason: null };
}

/** A link's site and path: never its query, its fragment, or a random-looking part of the path. */
function cleanLink(link: string, count: (put: string) => string): string {
    const parts = /^([a-z][a-z0-9+.-]*:\/\/)([^/?#]*)([^?#]*)([\s\S]*)$/i.exec(link);
    if (!parts) {
        return count(hiddenLink);
    }
    const [, scheme, host, path, rest] = parts;
    if (!/^https?:\/\/$/i.test(scheme!) || host!.includes('@') || secretLinkHosts.test(host!)) {
        return count(hiddenLink);
    }
    let decoded = path!;
    try {
        decoded = decodeURIComponent(path!);
    } catch {
        return count(hiddenLink);
    }
    const cleanHost = host!.split('.').map((part) => (isRandom(part) ? count(hiddenKey) : part)).join('.');
    const cleanPath = decoded.split('/').map((part) => (isRandom(part) ? count(hiddenKey) : hideRandom(part, count))).join('/');
    return `${scheme}${cleanHost}${cleanPath}${rest ? '[...]' : ''}`;
}

function hideRandom(text: string, count: (put: string) => string): string {
    return text
        // Cards, phone and account numbers: 11 or more digits, however they're spaced.
        .replace(/(?<![\w.])\+?\d(?:[ .-]?\d){10,}(?![\w])/g, () => count(hiddenNumber))
        .replace(/[^\s<>|()[\]{},;"'`\u0001]+/g, (word) => {
            const bare = word.replace(/^[*_~:.!?]+|[*_~:.!?]+$/g, '');
            return isRandom(bare) ? word.replace(bare, () => count(hiddenKey)) : word;
        });
}

/** Whether a string looks generated rather than written. */
function isRandom(word: string): boolean {
    if (word.length < 8 || word.startsWith('[hidden') || /^:[\w+-]+:?$/.test(word)) {
        return false;
    }
    const lower = /[a-z]/.test(word);
    const upper = /[A-Z]/.test(word);
    const digit = /\d/.test(word);
    // Any UUID or long hex: some services use them as keys.
    if (/[0-9a-f]{8}-[0-9a-f]{4}-/i.test(word) || /(?<![a-z])(?=[a-f]*\d)[0-9a-f]{12,}(?![a-z])/i.test(word)) {
        return true;
    }
    // Letters and digits that keep swapping: to3gn00gg35. Times (1h30m15s) do too.
    if (word.split(/[^A-Za-z0-9]+/).some((run) => run.length >= 8
        && (run.match(/[a-z](?=\d)|\d(?=[a-z])/gi) ?? []).length >= 3
        && !/^(?:\d+(?:ms|[dhms]))+$/.test(run))) {
        return true;
    }
    // Names made of ordinary pieces: shop-project-v2, src/slack/SlackWatcher.ts, 2026-12-26.
    const pieces = word.split(/[-_./:@#=&+]+/).filter(Boolean);
    if (pieces.every((piece) => /^(?:[A-Za-z]?[a-z]*|(?:[A-Z]{0,4}[a-z]{2,}){1,6}|[A-Z]{1,15}|\d{1,8}|[A-Za-z][a-z]{0,14}\d{1,4}|v?\d+[a-z]{0,3})$/.test(piece))) {
        return false;
    }
    // Password-shaped: small and capital letters with digits or symbols.
    if (lower && upper && digit) {
        return true;
    }
    if ((lower || upper) && /[!$%^&*+=~?\\]/.test(word) && digit) {
        return true;
    }
    if (digit && (lower || upper) && word.length >= 16) {
        return true;
    }
    // Letters alone, in mixed case, that didn't read as words above.
    return (word.length >= 20 && lower && upper) || /[A-Z]{16,}/.test(word);
}
