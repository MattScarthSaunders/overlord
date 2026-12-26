import assert from 'node:assert/strict';
import test from 'node:test';
import { Cases, caseState, type IncomingMessage } from './Cases.js';
import { parseSearch, parseThread } from './plugin/parse.js';
import { ravenCounts } from './ravenCounts.js';
import { readSecrets, readTriage, triageInput } from './Triage.js';

const minute = 60_000;
const start = 1_790_000_000;
const at = (seconds: number) => `${start + seconds}.000100`;
const say = (over: Partial<IncomingMessage> = {}): IncomingMessage => ({
    channel: 'C1', channelName: '#bookings', root: at(0), ts: at(0), link: '', from: 'Sam', mine: false,
    kind: 'mention', text: 'the page is broken', withheld: null, hidden: 0, ...over,
});
const verdict = (score: number, over = {}) => ({
    at: 1, score, kind: 'bug' as const, summary: 's', reason: 'r', workspace: { name: 'x', path: '/x' }, sameAs: null, ...over,
});

test('a busy thread is one case, judged once it settles, then ever less often', () => {
    const cases = new Cases(Cases.empty());
    let now = 0;
    cases.ingest([say()], now);
    for (let i = 1; i <= 5; i += 1) {
        now += 30_000;
        cases.ingest([say({ ts: at(i * 30), kind: 'thread' })], now);
        assert.equal(cases.due(now).length, 0);
    }
    assert.equal(cases.data.cases.length, 1);
    now += 90_000;
    const [entry] = cases.due(now);
    assert.equal(entry!.messages.length, 6);
    cases.judged(entry!.id, { ...verdict(80), at: now }, entry!.updatedAt);
    assert.equal(cases.due(now + 60 * minute).length, 0, 'nothing new, nothing to judge');
    cases.ingest([say({ ts: at(400), kind: 'thread' })], now + minute);
    assert.equal(cases.due(now + 5 * minute).length, 0, 'too soon after the last time');
    assert.equal(cases.due(now + 11 * minute).length, 1);
});

test('a thread that never goes quiet is still judged', () => {
    const cases = new Cases(Cases.empty());
    for (let i = 0; i <= 11; i += 1) {
        cases.ingest([say({ ts: at(i * 60), kind: i ? 'thread' : 'mention' })], i * minute);
    }
    assert.equal(cases.due(11 * minute).length, 1);
});

test('the same message twice counts once; the user\'s own never opens or wakes a case', () => {
    const cases = new Cases(Cases.empty());
    cases.ingest([say({ mine: true, kind: 'dm', channel: 'D9' })], 0);
    assert.equal(cases.data.cases.length, 0);
    cases.ingest([say(), say()], 0);
    cases.ingest([say()], minute);
    const entry = cases.data.cases[0]!;
    assert.equal(entry.messages.length, 1);
    cases.judged(entry.id, verdict(80), entry.updatedAt);
    cases.ingest([say({ ts: at(60), mine: true, kind: 'thread' })], 2 * minute);
    assert.equal(entry.waitingSince, null);
    assert.equal(entry.messages.length, 2);
});

test('DMs split into cases by long silences', () => {
    const cases = new Cases(Cases.empty());
    const dm = (seconds: number) => say({ channel: 'D1', kind: 'dm', ts: at(seconds), root: at(seconds) });
    cases.ingest([dm(0), dm(600), dm(6 * 3600)], 0);
    assert.equal(cases.data.cases.length, 2);
});

test('a reply in an unknown thread asks for what came before', () => {
    const cases = new Cases(Cases.empty());
    const { wanted } = cases.ingest([say({ ts: at(50), kind: 'thread' })], 0);
    assert.deepEqual(wanted, [{ channel: 'C1', root: at(0) }]);
    cases.addContext('C1', at(0), [say({ kind: 'context' }), say({ ts: at(50), kind: 'context' })], 0);
    assert.deepEqual(cases.data.cases[0]!.messages.map((message) => message.ts), [at(0), at(50)]);
});

test('withheld: never judged alone, and text kept earlier is dropped', () => {
    const cases = new Cases(Cases.empty());
    cases.ingest([say()], 0);
    assert.equal(cases.data.cases[0]!.messages[0]!.text, 'the page is broken');
    cases.ingest([say({ text: '', withheld: 'beside one' })], minute);
    assert.equal(cases.data.cases[0]!.messages[0]!.text, '');
    assert.equal(cases.due(60 * minute).length, 0);
    assert.equal(caseState(cases.data.cases[0]!, 70), 'withheld');
});

test('the app filters again whatever the poller sent', () => {
    const cases = new Cases(Cases.empty());
    cases.ingest([say({ text: 'the password is horse' }), say({ ts: at(5), root: at(5), text: `use ${'gh'}p_16C7e42F292c6912E7710c838347` })], 0);
    assert.ok(!/horse|16C7e/.test(JSON.stringify(cases.data)));
});

test('gives up after three failures, until something new is said', () => {
    const cases = new Cases(Cases.empty());
    cases.ingest([say()], 0);
    const id = cases.data.cases[0]!.id;
    for (let i = 0; i < 3; i += 1) {
        assert.equal(cases.due(60 * minute).length, 1);
        cases.failed(id, 0);
    }
    assert.equal(cases.due(60 * minute).length, 0);
    assert.equal(caseState(cases.get(id)!, 70), 'failed');
    cases.ingest([say({ ts: at(9), kind: 'thread' })], 60 * minute);
    assert.equal(cases.due(70 * minute).length, 1);
});

test('states follow the threshold, the workspace and duplicates', () => {
    const cases = new Cases(Cases.empty());
    cases.ingest([say()], 0);
    const entry = cases.data.cases[0]!;
    const state = (triage: ReturnType<typeof verdict>, threshold = 70) => caseState({ ...entry, triage }, threshold);
    assert.equal(state(verdict(70)), 'would-start');
    assert.equal(state(verdict(69)), 'not-started');
    assert.equal(state(verdict(90, { workspace: null })), 'would-ask');
    assert.equal(state(verdict(90, { sameAs: 'other' })), 'same-as');
});

test('a Slack link says whether its message was seen', () => {
    const cases = new Cases(Cases.empty());
    cases.ingest([say()], 0);
    const link = (ts: string) => `https://x.slack.com/archives/C1/p${ts.replace('.', '')}`;
    assert.equal(cases.checkLink(link(at(0)), 0).result, 'case');
    assert.equal(cases.checkLink(`${link(at(7))}?thread_ts=1`, 0).result, 'missed');
    assert.equal(cases.data.missed.length, 1);
    assert.throws(() => cases.checkLink('https://example.com', 0));
});

test('the model\'s answer only counts where it names real things', () => {
    const workspaces = [{ name: 'service-api', path: '/s' }];
    const answer = readTriage({ score: 400, kind: 'nonsense', summary: 'x', reason: 'y', workspace: '../../etc', sameAs: 'made-up' }, [], workspaces, 5);
    assert.deepEqual(answer, { at: 5, score: 100, kind: 'other', summary: 'x', reason: 'y', workspace: null, sameAs: null });
    assert.throws(() => readTriage(null, [], [], 0));
    assert.throws(() => readTriage({ score: 'high', summary: 'x' }, [], [], 0));
});

test('withheld messages reach the model only as a mark', () => {
    const cases = new Cases(Cases.empty());
    cases.ingest([say(), say({ ts: at(9), kind: 'thread', text: '', withheld: 'talk of a password' })], 0);
    const input = triageInput(cases.data.cases[0]!, [], []);
    assert.ok(input.includes('"withheld": true') && !input.includes('talk of a password'));
});

test('a key the model spots is wiped everywhere, and the case judged again without it', () => {
    const cases = new Cases(Cases.empty());
    const secret = 'get in as sam with marigold pelican, it still works for the admin page';
    cases.ingest([
        say(), say({ ts: at(5), kind: 'thread', text: secret, link: 'https://x.slack.com/archives/C1/p5' }),
        say({ ts: at(9), kind: 'thread', text: 'marigold pelican' }),
        say({ channel: 'C2', text: secret }),
    ], 0);
    const [entry, other] = cases.data.cases;
    cases.judged(entry!.id, verdict(80, { summary: 'marigold pelican' }), 0);
    cases.judged(other!.id, verdict(80, { summary: 'marigold pelican' }), 0);
    cases.exposed(entry!.id, [at(5)], 1);
    assert.ok(!/marigold|pelican/.test(JSON.stringify(cases.data)));
    assert.equal(entry!.messages[0]!.text, 'the page is broken');
    assert.deepEqual(entry!.exposed, { at: 1, links: ['https://x.slack.com/archives/C1/p5'], times: 1, dealtWith: false });
    assert.ok(cases.due(10 * minute).includes(entry!));
    // Slack is polled again: the wiped text must not come back.
    cases.ingest([say({ ts: at(5), kind: 'thread', text: secret })], minute);
    cases.addContext('C1', at(0), [say({ ts: at(5), kind: 'context', text: secret })], minute);
    assert.ok(!/marigold/.test(JSON.stringify(cases.data)));
});

test('keys found over and over hold the whole conversation back', () => {
    const cases = new Cases(Cases.empty());
    cases.ingest([0, 1, 2, 3, 4].map((i) => say({ ts: at(i * 1000), kind: i ? 'thread' : 'mention', text: `an ordinary enough message, the one numbered ${i} here` })), 0);
    const entry = cases.data.cases[0]!;
    for (let i = 0; i < 3; i += 1) {
        cases.exposed(entry.id, [at(i * 1000)], i);
    }
    assert.ok(entry.messages.every((message) => message.withheld && !message.text));
    assert.equal(cases.due(60 * minute).length, 0);
});

test('spotted keys are named by number, and an answer that names none that exist is refused', () => {
    assert.deepEqual(readSecrets({ secrets: [2, 9] }, ['a', 'b']), ['b']);
    assert.deepEqual(readSecrets({ secrets: [] }, ['a']), []);
    assert.throws(() => readSecrets({ secrets: [9] }, ['a']));
    assert.throws(() => readSecrets({}, ['a']));
});

test('the raven counts what is on the go, and what needs the user', () => {
    const one = (state: string, more = {}) => ({ state, verdict: null, ...more });
    const state = (enabled: boolean, ...cases: object[]) => ({ settings: { enabled }, cases }) as never;
    const key = { exposed: { dealtWith: false } };
    assert.deepEqual(ravenCounts(state(true, one('would-start'), one('would-start'), one('would-ask'), one('not-started'), one('withheld'))), { working: 2, needsYou: 1 });
    // Marked: done with. A key counts until it's dealt with, once, even marked or with the watcher off.
    assert.deepEqual(ravenCounts(state(true, one('would-start', { verdict: { call: 'right' } }))), { working: 0, needsYou: 0 });
    assert.deepEqual(ravenCounts(state(true, one('would-start', key))), { working: 0, needsYou: 1 });
    assert.deepEqual(ravenCounts(state(false, one('would-start'), one('not-started', key))), { working: 0, needsYou: 1 });
    assert.deepEqual(ravenCounts(state(true, one('not-started', { exposed: { dealtWith: true } }))), { working: 0, needsYou: 0 });
});

test('reads Slack\'s layouts', () => {
    const block = (n: number, extra: string) => `### Result ${n} of 2\nChannel: #a-b (ID: C0AB)\nFrom: Sam O'Neil <s@x.io> (ID: U0AB) \nTime: 2026-12-26 10:00:00 GMT\nMessage_ts: 1790000000.00010${n}\nPermalink: [link](https://x.slack.com/archives/C0AB/p179000000000010${n}${extra})\nText: \n> line one\n>\n> > quoted: Message_ts: 1.1\n\n---\n\n`;
    const page = parseSearch(JSON.stringify({ results: `# Search\n\n${block(1, '')}${block(2, '?thread_ts=1789999999.000100&cid=C0AB')}`, pagination_info: 'cursor: `abcDEF123456==`' }));
    assert.equal(page.listed, 2);
    assert.equal(page.cursor, 'abcDEF123456==');
    assert.deepEqual(page.messages[0], {
        channel: 'C0AB', channelName: '#a-b', from: 'U0AB', fromName: 'Sam O\'Neil', ts: '1790000000.000101',
        root: '1790000000.000101', link: 'https://x.slack.com/archives/C0AB/p1790000000000101', text: 'line one\n\n> quoted: Message_ts: 1.1',
    });
    assert.equal(page.messages[1]!.root, '1789999999.000100');
    assert.equal(parseSearch('### Result 1 of 1\nsomething new').listed, 1);
    const thread = parseThread('Channel: #a (C0AB)\n\n=== THREAD PARENT MESSAGE ===\nFrom: Sam <s@x.io> (U0AB)\nTime: x\nMessage TS: 1.000001\n> hello\n\n--- Reply 1 of 1 ---\nFrom: Bot (ID: B0AB)\nTime: x\nMessage TS: 2.000001\n> there', 'C0AB', '1.000001');
    assert.deepEqual(thread.map(({ from, ts, text }) => [from, ts, text]), [['U0AB', '1.000001', 'hello'], ['B0AB', '2.000001', 'there']]);
});
