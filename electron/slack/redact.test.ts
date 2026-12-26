import assert from 'node:assert/strict';
import { randomInt } from 'node:crypto';
import test from 'node:test';
import { hiddenKey, couldBeAnswer, redact, redactLabel } from './plugin/redact.js';

// Every key below is made up. They're put together from parts so that secret
// scanners don't mistake this file for a leak.
const j = (...parts: string[]) => parts.join('');
const random40 = 'wJalrXUtnFEMIK7MDENGbPxRfiCYzzFAKEKEY12a';
const fakes: Record<string, string> = {
    'AWS id': j('AKIA', 'IOSFODNN7FAKE123'),
    'AWS secret': random40,
    'Google API key': j('AIza', 'SyA1234567890abcdefghijklmnopqrstuv'),
    'Google OAuth': j('ya29', '.a0AfH6SMBfakefakefake-fake_fake'),
    'Google client': j('GOCSPX', '-abcDEFghiJKLmnoPQR'),
    'GitHub': j('ghp', '_16C7e42F292c6912E7710c838347Ae178B4a'),
    'GitHub fine-grained': j('github', '_pat_11ABCDEFG0abcdefghijkl_mnopqrstuvwxyz'),
    'GitLab': j('glpat', '-abcdefghij1234567890'),
    'Slack bot': j('xoxb', '-123456789012-abcdefABCDEF'),
    'Slack app': j('xapp', '-1-A0123-456-abcdef'),
    'Anthropic': j('sk', '-ant-api03-abcdefghijklmnop'),
    'OpenAI': j('sk', '-proj-abcdefghijklmnop'),
    'Stripe': j('sk', '_live_abcdefghijklmnop'),
    'npm': j('npm', '_abcdefghijklmnopqrstuvwxyz0123456789'),
    'SendGrid': j('SG', '.abcdefghijklmnop.qrstuvwxyzabcdef'),
    'Vault': j('hvs', '.CAESIabcdefghijkl'),
    'Grafana': j('glsa', '_abcdefghijklmnop_12345678'),
    'JWT': j('eyJhbGciOiJIUzI1NiJ9', '.eyJzdWIiOiIxMjM0In0', '.abcDEF123_-x'),
    'JWT cut short': 'eyJhbGciOiJIUzI1NiJ9',
    'UUID': '3f2504e0-4f89-41d3-9a0c-0305e82c3301',
    'hex': 'd41d8cd98f00b204e9800998ecf8427e',
    'letters only': 'qWeRtYuIoPaSdFgHjKlZxCvBnM',
    'password-shaped': 'Tr0ub4dor',
    'card': '4242 4242 4242 4242',
    'Telegram': '123456789:AAFakeFakeFakeFakeFakeFakeFakeFake12',
};

for (const [name, secret] of Object.entries(fakes)) {
    test(`never lets through: ${name}`, () => {
        for (const message of [
            secret,
            `can you use ${secret} for this please`,
            `here:\`${secret}\``,
            `\`\`\`\n${secret}\n\`\`\``,
            `*${secret}*, thanks`,
            `<https://example.com/a?x=${encodeURIComponent(secret)}|${secret}>`,
            `https://example.com/${encodeURIComponent(secret)}/view`,
            `split ${secret.slice(0, 6)}\u200b${secret.slice(6)}`,
            `"${secret}"`,
        ]) {
            const out = redact(message);
            assert.ok(!out.text.includes(secret), `${name} in: ${message.slice(0, 20)}…`);
            assert.ok(!out.text.includes(secret.slice(4)), `${name}, all but its start`);
            assert.ok(out.withheld || out.hidden > 0);
        }
    });
}

test('withholds messages that may hold a secret in some other form', () => {
    for (const message of [
        'the password is bluehorse42', 'pw: bluehorse', 'Password - hunter2', 'creds are sam / horse',
        'log in with bluehorse42', 'new token incoming', 'here is the api key', 'API_KEY', 'apiKey stuff',
        'secret=abc', 'client_secret below', 'check the .env', 'DB_HOST=localhost', 'export FOO=bar',
        'your verification code is 123456', 'code: 991823', 'pin is 1234', 'the key is horse',
        'postgres://admin:horse@db.internal/prod', 'mongodb+srv://u:p@cluster0.abc.mongodb.net',
        j('-----BEGIN RSA ', 'PRIVATE KEY-----\nMIIE'), 'Authorization: horse', 'curl -u admin:horse https://x.io',
        'host: db.internal\nuser: admin', '{"user": "admin", "host": "db"}', 'cvv 123',
        'pass\u200bword is horse', 'ｐａｓｓｗｏｒｄ horse', 'AccountKey=horse', 'DB_PASSWORD', 'dbPassword',
        'accessToken', 'x-api-key: horse',
    ]) {
        const out = redact(message);
        assert.equal(out.withheld, true, message);
        assert.equal(out.text, '');
        assert.ok(out.reason && !/horse|hunter/.test(out.reason));
    }
});

test('hides links that open a secret, and what a link can carry', () => {
    assert.ok(!redact('see https://onetimesecret.com/abc').text.includes('onetimesecret'));
    assert.ok(!redact(j('https://hooks.slack', '.com/services/T0/B0/horse')).text.includes('horse'));
    assert.equal(redact('https://github.com/example/thing/pull/123?sig=horse#frag').text, 'https://github.com/example/thing/pull/123[...]');
    assert.ok(!redact('ftp://files.example.com/horse').text.includes('horse'));
});

test('leaves ordinary work messages alone', () => {
    for (const message of [
        '<@U0EXAMPLE1|sam> the booking page is throwing 500s since this morning, can you take a look?',
        'https://github.com/example/booking-service/pull/123',
        'v2-project-search-application is failing in getWorkspaceHoverSummary',
        'Deployed v1.24.3 at 2026-12-26 14:05, p95 is 230ms',
        'it breaks in src/main/services/BookingService.ts:142 :thinking_face:',
        'can you review by 3pm? the keyboard shortcut thing', 'monkeys and donkeys', 'compass bypass',
    ]) {
        assert.deepEqual(redact(message), { text: message, withheld: false, hidden: 0, reason: null });
    }
});

test('a repository name may contain a trigger word, but only as the name', () => {
    const names = ['token-service'];
    assert.equal(redact('token-service is down', names).withheld, false);
    assert.equal(redact('token-service is down').withheld, true);
    assert.equal(redact('token-service token is horse', names).withheld, true);
    assert.equal(redact('token-service: horse', names).withheld, true);
});

test('"tokens" is ordinary talk, but a key among them is still hidden', () => {
    for (const message of ['we used 40k tokens on that run', 'Tokens are expiring too early', 'refresh tokens fail on staging']) {
        assert.deepEqual(redact(message), { text: message, withheld: false, hidden: 0, reason: null });
    }
    for (const message of ['the token is horse', 'accessToken', 'tokens: one token is horse']) {
        assert.equal(redact(message).withheld, true, message);
    }
    for (const secret of Object.values(fakes)) {
        assert.ok(!redact(`new tokens: ${secret}`).text.includes(secret));
    }
});

test('hides every service key with a short prefix, however plain the rest looks', () => {
    const letters = 'abcdefghijklmnopqrstuvwxyz';
    const kinds = [letters, `${letters}0123456789`, `${letters}${letters.toUpperCase()}0123456789`, '0123456789abcdef'];
    for (const prefix of ['sk', 'tk', 'pk', 'rk', 'ak', 'sk1', 'sk2', 'tk1', 'tk2', 'SK', 'TK1']) {
        for (const separator of ['.', '-', '_']) {
            for (const kind of kinds) {
                for (let length = 6; length <= 40; length += 1) {
                    const rest = Array.from({ length }, () => kind[Math.floor(Math.random() * kind.length)]).join('');
                    const { text } = redact(`new tokens: ${prefix}${separator}${rest}, try it`);
                    assert.ok(!text.includes(rest), `${prefix}${separator} and ${length} characters`);
                }
            }
        }
    }
});

test('hides short strings of mixed letters and digits, but not times and names', () => {
    for (const secret of ['to3gn00gg35oun', 'to3gn00g', 'x9k2m4p7']) {
        assert.equal(redact(`try ${secret} now`).text, `try ${hiddenKey} now`);
    }
    for (const fine of ['it took 1h30m15s', 'the risk-based and task_runner checks', 'desk.booking page', 'booking-service-v2 on node20']) {
        assert.equal(redact(fine).text, fine);
    }
});

test('fails closed', () => {
    for (const odd of [undefined, null, 4, {}, ['x']]) {
        assert.equal(redact(odd).withheld, true);
    }
});

test('the reply to a withheld message is suspect too', () => {
    assert.equal(couldBeAnswer('bluehorse42'), true);
    assert.equal(couldBeAnswer('it is bluehorse42 I think, try that one'), true);
    assert.equal(couldBeAnswer('correct horse battery'), true);
    assert.equal(couldBeAnswer('sure, I will take a look at that this afternoon'), false);
});

test('labels are cleaned but kept', () => {
    assert.equal(redactLabel('team-token-service'), 'team-token-service');
    assert.ok(!redactLabel(`x ${fakes.GitHub}`).includes(fakes.GitHub!));
});

test('hides nearly every random string, of any common kind', () => {
    const alphabets = {
        base62: 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789',
        base64: 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/',
        base64url: 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_',
        lower: 'abcdefghijklmnopqrstuvwxyz0123456789',
        hex: '0123456789abcdef',
        base32: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567',
    };
    for (const [name, alphabet] of Object.entries(alphabets)) {
        for (const length of [20, 32, 40, 64]) {
            let through = 0;
            for (let i = 0; i < 2000; i += 1) {
                const secret = Array.from({ length }, () => alphabet[randomInt(alphabet.length)]).join('');
                through += redact(`try ${secret} ok`).text.includes(secret) ? 1 : 0;
            }
            assert.ok(through <= 12, `${name} ${length}: ${through} of 2000 got through`);
        }
    }
});

test('checking twice changes nothing', () => {
    for (const message of [...Object.values(fakes), 'https://onetimesecret.com/abc', 'https://a.com/b?c=d', 'card 4242424242424242']) {
        const once = redact(`please look at ${message} today`);
        if (!once.withheld) {
            assert.deepEqual(redact(once.text), { ...once, hidden: 0 });
        }
    }
});
