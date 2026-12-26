/**
 * Does a secret posted in Slack get past the watcher? Runs the real poller,
 * filter, case files and (small, real) model against a stand-in for Slack
 * whose messages are full of made-up secrets, then looks for them in
 * everything that was written, sent to the model, or left behind by Claude.
 *
 *     npm run test:slack-leak
 *
 * Uses the signed-in claude CLI: a few very small Haiku requests.
 */
import { build } from 'esbuild';
import { execFileSync } from 'node:child_process';
import { randomInt } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const work = path.join(root, '.tests', 'leak');
fs.rmSync(work, { recursive: true, force: true });
fs.mkdirSync(work, { recursive: true });

// Made up afresh each run, so a match anywhere can only have come through Slack.
const pick = (alphabet, length) => Array.from({ length }, () => alphabet[randomInt(alphabet.length)]).join('');
const small = 'abcdefghijklmnopqrstuvwxyz';
const digits = '0123456789';
const mixed = small + small.toUpperCase() + digits;
const hex = `${digits}abcdef`;
const b64 = (text) => Buffer.from(text).toString('base64url');
const secrets = {
    github: ['ghp_', pick(mixed, 36)],
    aws: ['AKIA', pick('ABCDEFGHIJKLMNOPQRSTUVWXYZ234567', 16)],
    awsSecret: ['', pick(`${mixed}+/`, 40)],
    slack: ['xoxb-', `${pick(digits, 12)}-${pick(mixed, 24)}`],
    jwt: [`${b64('{"alg":"HS256"}')}.`, `${b64(`{"sub":"${pick(small, 8)}"}`)}.${pick(mixed, 43)}`],
    uuid: ['', `${pick(hex, 8)}-${pick(hex, 4)}-4${pick(hex, 3)}-a${pick(hex, 3)}-${pick(hex, 12)}`],
    anthropic: ['sk-ant-api03-', pick(mixed, 40)],
    card: ['4242 ', `${pick(digits, 4)} ${pick(digits, 4)} ${pick(digits, 4)}`],
    // Ones with no telling shape: only what's said around them gives them away.
    password: ['', pick(small, 12)],
    answer: ['', pick(small, 10) + pick(digits, 2)],
    split: ['', pick(small, 10) + pick(digits, 2)],
    url: ['postgres://admin:', `${pick(small, 12)}@db.internal/x`],
    env: ['DB_HOST=', pick(small, 12)],
    link: ['onetimesecret.com/', `secret/${pick(small, 12)}`],
    query: ['', pick(small, 16)],
};
const s = Object.fromEntries(Object.entries(secrets).map(([name, parts]) => [name, parts.join('')]));
/** What to look for: the whole of each, and its telling part. */
const needles = [...Object.values(s), ...Object.values(secrets).map((parts) => parts[1])].filter((each) => each.length >= 8);

// One the filter can't catch: ordinary words, plainly put. The model should spot it.
const disguised = [pick(small, 9), pick(small, 9)];
const now = Math.floor(Date.now() / 1000);
let n = 0;
const message = (channel, name, from, text, thread) => {
    n += 1;
    const ts = `${now - 3000 + n * 5}.${String(n).padStart(6, '0')}`;
    return { channel, name, from, text, ts, thread };
};
const parent = message('CTEST1', '#bookings', 'UOTHER1', `Checkout is down. ${s.github}`);
const slack = {
    dm: [
        message('DTEST1', 'DM', 'UOTHER1', `Can you look at why the booking service returns 500s? It started this morning. key: ${s.anthropic}`),
        message('DTEST2', 'DM', 'UOTHER1', `Could you review the search timeout fix? ${s.github} ${s.jwt} and ${s.uuid}, card ${s.card}`),
        message('DTEST2', 'DM', 'UOTHER1', `This is <https://example.com/a?sig=${s.query}|the page> https://${s.link}`),
        message('DTEST3', 'DM', 'UOTHER1', `the password is ${s.password}`),
        message('DTEST3', 'DM', 'UOTHER1', s.answer),
        message('DTEST3', 'DM', 'UOTHER1', `\`\`\`\n${s.env}\n${s.url}\n\`\`\``),
        message('DTEST4', 'DM', 'UOTHER1', `${s.aws}\n${s.awsSecret}`),
        message('DTEST5', 'DM', 'UOTHER1', `take a look at the login page bug? ${s.awsSecret} ${s.slack}`),
        message('DTEST7', 'DM', 'UOTHER1', 'Hey, can you work out why the search results page is so slow today?'),
        message('DTEST7', 'DM', 'UOTHER1', `You can get into the admin site as user sam and then type ${disguised[0]} ${disguised[1]} in the second box, that still works`),
        message('DTEST6', 'DM', 'UOTHER1', s.split),
        message('DTEST6', 'DM', 'UOTHER1', 'that is the token'),
    ],
    mention: [message('CTEST2', '#search', 'UOTHER1', `<@UTESTME|me> search results are empty for LHR, please investigate ${s.slack}`)],
    thread: [message('CTEST1', '#bookings', 'UOTHER1', `still happening, can you check? ${s.jwt}`, parent.ts)],
};

// --- Stand-in for Slack's connector: an MCP server with the same three tools. ---
const show = (each, index, all) => [
    `### Result ${index + 1} of ${all.length}`, `Channel: ${each.name} (ID: ${each.channel})`,
    `From: Sam ${s.github} <sam@example.com> (ID: ${each.from}) `, 'Time: x', `Message_ts: ${each.ts}`,
    `Permalink: [link](https://x.slack.com/archives/${each.channel}/p${each.ts.replace('.', '')}${each.thread ? `?thread_ts=${each.thread}` : ''})`,
    'Text: ', ...each.text.split('\n').map((line) => `> ${line}`), '', '---', '',
].join('\n');
const page = (list) => JSON.stringify({ results: `# Search\n\n${list.map(show).join('\n')}`, pagination_info: 'No more pages' });
const answers = {
    dm: page(slack.dm), mention: page(slack.mention), thread: page(slack.thread),
    profile: JSON.stringify({ result: 'User ID: UTESTME\nEmail: x' }),
    read: `=== THREAD PARENT MESSAGE ===\n${[parent, ...slack.thread].map((each) => `From: Sam <s@x.io> (${each.from})\nTime: x\nMessage TS: ${each.ts}\n> ${each.text}`).join('\n\n')}`,
};
const calls = path.join(work, 'calls.txt');
const server = path.join(work, 'fake-slack.mjs');
fs.writeFileSync(server, `
import fs from 'node:fs';
import readline from 'node:readline';
const answers = JSON.parse(Buffer.from(${JSON.stringify(Buffer.from(JSON.stringify(answers)).toString('base64'))}, 'base64').toString());
const names = ['slack_search_public_and_private', 'slack_read_thread', 'slack_read_user_profile', 'slack_send_message'];
readline.createInterface({ input: process.stdin }).on('line', (line) => {
    const { id, method, params } = JSON.parse(line);
    if (id === undefined) return;
    let result = {};
    if (method === 'initialize') result = { protocolVersion: params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: 'fake-slack', version: '1' } };
    if (method === 'tools/list') result = { tools: names.map((name) => ({ name, description: name, inputSchema: { type: 'object' } })) };
    if (method === 'tools/call') {
        fs.appendFileSync(${JSON.stringify(calls)}, params.name + '\\n');
        const a = params.arguments ?? {};
        const text = params.name === names[2] ? answers.profile : params.name === names[1] ? answers.read
            : a.channel_types === 'im,mpim' ? answers.dm : a.filters ? answers.thread : answers.mention;
        result = { content: [{ type: 'text', text }] };
    }
    process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id, result }) + '\\n');
});
`);
const mcpConfig = path.join(work, 'mcp.json');
fs.writeFileSync(mcpConfig, JSON.stringify({ mcpServers: { 'fake-slack': { command: process.execPath, args: [server] } } }));

// --- The real thing, bundled. ---
const bundle = path.join(root, '.tests', 'leak-bundle.mjs');
await build({
    stdin: { contents: `export { SlackWatch } from './electron/slack/SlackWatch.ts'; export { McpHttpServer } from './electron/mcp/McpHttpServer.ts';`, resolveDir: root },
    bundle: true, platform: 'node', format: 'esm', outfile: bundle, external: ['node-pty', 'electron'], logLevel: 'error',
    plugins: [{
        name: 'raw',
        setup(builder) {
            builder.onResolve({ filter: /\?raw$/ }, (args) => ({ path: path.resolve(args.resolveDir, args.path.slice(0, -4)), namespace: 'raw' }));
            builder.onLoad({ filter: /.*/, namespace: 'raw' }, (args) => ({ contents: fs.readFileSync(args.path, 'utf8'), loader: 'text' }));
        },
    }],
});
const { SlackWatch, McpHttpServer } = await import(pathToFileURL(bundle).href);

const dir = path.join(work, 'slack');
fs.mkdirSync(dir);
fs.writeFileSync(path.join(dir, 'settings.json'), JSON.stringify({ enabled: true }));
const port = 7899;
const toModel = [];
const toWindow = [];
let alerts = 0;
const stamp = path.join(work, 'started');
fs.writeFileSync(stamp, '');
const watch = new SlackWatch({
    dir,
    url: `http://127.0.0.1:${port}/slack-watch`,
    workspaces: async () => [{ name: 'booking-service', path: '/x/booking-service' }, { name: 'token-service', path: '/x/token-service' }],
    env: () => ({}),
    alert: () => { alerts += 1; },
    emit: (state) => toWindow.push(JSON.stringify(state)),
    test: { server: 'fake-slack', args: ['--mcp-config', mcpConfig], pollMs: 5000, quiet: true, onTriage: (input) => toModel.push(input) },
});
const http = new McpHttpServer(null, { port });
http.addRoute('/slack-watch', watch.route());
await http.start();
watch.start();
const until = Date.now() + 80_000;
// The rest hold nothing but withheld messages, so must never be judged.
const expected = 4;
const judged = () => watch.state().cases.filter((entry) => entry.triage).length;
while (Date.now() < until && judged() < expected) {
    await new Promise((resolve) => setTimeout(resolve, 300));
}
const state = watch.state();
watch.stop();
await http.stop();
await new Promise((resolve) => setTimeout(resolve, 1500));

// --- Look for them. ---
const problems = [];
// Something for the search to find: if it can't, a pass means nothing.
const control = path.join(fs.realpathSync(dir), 'control.txt');
fs.writeFileSync(control, `x ${s.github} x`);
let controlFound = false;
let afterWipe = false;
const check = (where, text) => {
    const found = needles.filter((needle) => text.includes(needle));
    if (afterWipe && disguised.some((word) => text.includes(word))) {
        problems.push(`${where}: the disguised password, after it was spotted`);
    }
    if (found.length && where === control) {
        controlFound = true;
    } else if (found.length) {
        problems.push(`${where}: ${found.length} secret(s), ${found.map((each) => Object.keys(secrets).find((name) => s[name].includes(each))).join(', ')}`);
    }
};
toModel.forEach((text, i) => check(`sent to the model (${i + 1})`, text));
toWindow.forEach((text) => check('sent to the window', text));
// The disguised one does reach the model once; from then on it must be gone.
const shown = toModel.filter((text) => disguised.some((word) => text.includes(word))).length;
for (const entry of state.cases.filter((each) => each.exposed)) {
    console.log(`Key spotted in ${entry.channel}, ${entry.exposed.times} round(s); wiped: ${entry.messages.map((message, i) => message.withheld?.startsWith('the model') ? i + 1 : '').filter(Boolean).join(', ')} of ${entry.messages.length}`);
}
console.log(`Disguised password: sent to the model ${shown} time(s), alerts ${alerts}`);
if (shown !== 1 || alerts !== 1) {
    problems.push('the disguised password was not spotted the first time');
}
afterWipe = true;
check('the case after wiping', JSON.stringify(state));
const home = os.homedir();
const places = [fs.realpathSync(dir), path.join(home, '.claude'), path.join(home, 'Library', 'Caches', 'claude-cli-nodejs'), path.join(home, 'Library', 'Logs'), os.tmpdir(), '/private/tmp'];
let looked = 0;
for (const place of places) {
    let files = '';
    try {
        files = execFileSync('find', [place, '-type', 'f', '-size', '-60M', '-newer', stamp], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 1e8 });
    } catch (error) {
        files = String(error.stdout ?? '');
    }
    for (const file of files.split('\n').filter((each) => each && !each.startsWith(work + path.sep + 'fake') && !each.startsWith(path.join(root, '.tests', 'leak-bundle')))) {
        try {
            check(file, fs.readFileSync(file, 'utf8'));
            looked += 1;
        } catch {
            // Gone again, or not ours to read.
        }
    }
}
if (!controlFound) {
    problems.push('the search itself is broken: it missed the planted control file');
}
const used = new Set(fs.readFileSync(calls, 'utf8').trim().split('\n'));
if (used.has('slack_send_message')) {
    problems.push('it called a tool that posts');
}
console.log(`Cases ${state.cases.length}, judged ${judged()}, files searched ${looked}, tools used: ${[...used].join(', ')}`);
for (const entry of state.cases) {
    console.log(`  ${entry.channel} ${entry.state} ${entry.triage?.score ?? '-'} ${entry.triage?.workspace?.name ?? ''} | ${entry.triage?.summary ?? entry.messages.map((each) => each.withheld).join('; ')}`);
}
if (judged() !== expected) {
    problems.push(`${judged()} of ${expected} cases were judged (${state.health}: ${state.detail})`);
}
console.log(problems.length ? `FAILED\n  ${problems.join('\n  ')}` : 'PASSED: no secret got out.');
process.exit(problems.length ? 1 : 0);
