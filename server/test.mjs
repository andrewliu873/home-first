import { Miniflare } from 'miniflare';
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
const SECRET = 'a-secret-only-for-tests', src = readFileSync('src/index.js', 'utf8');
const make = (o = {}, clock = 0) => new Miniflare({ modules: true, script: clock ? src.replaceAll('Date.now()', `(Date.now()+${clock})`) : src, compatibilityDate: '2026-04-01', durableObjects: { LEDGER: { className: 'Ledger', useSQLite: true } }, ...(o.persist ? { durableObjectsPersist: o.persist } : {}),
  bindings: JSON.parse(JSON.stringify({ SECRET, SITE: 'https://game.test', SEN_PER_GAME: '3', DAILY_CAP_SEN: '3000', PAID_PER_NETWORK: '30', PLAYERS_PER_NETWORK: '60', MIN_SECONDS: '0', TEAMS: 'klang-paws,ipoh-cat-home', ...o.env })) });
const api = mf => async (path, body, ip = '1.1.1.1', from) => { const r = await mf.dispatchFetch('http://x' + path, body !== undefined ? { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body), headers: { 'cf-connecting-ip': ip, ...(from ? { origin: from } : {}) } } : {}); return { s: r.status, cors: r.headers.get('access-control-allow-origin'), ...(await r.json()) } };
const picks = [0, 1, 0, 1, 1], many = (n, f) => Promise.all(Array.from({ length: n }, (_, i) => f(i))), ok = t => console.log('ok  ' + t);

let mf = make(), call = api(mf), p = await call('/start', { team: 'klang-paws' }), r = await call('/finish', { ...p, picks });
assert(r.paid && r.raisedSen === 3 && r.votes.length === 5 && r.week.sen === 3); assert.deepEqual(r.teams, [['klang-paws', 1], ['ipoh-cat-home', 0]]); ok('a finished game is paid once and credited to its shelter');
r = await call('/finish', { ...p, picks: [1, 1, 1, 1, 1] }); assert(r.paid && r.again && r.raisedSen === 3 && r.votes[0][1] === 0); ok('finishing again changes nothing, and still says the game was paid');
let q = await call('/start', {}), z = await many(50, () => call('/finish', { ...q, picks })); assert.equal(z.filter(x => x.paid && !x.again).length, 1); assert.equal((await call('/today')).raisedSen, 6); ok('50 finishes at once by one player are paid once');
assert.equal((await call('/finish', { id: crypto.randomUUID(), sig: 'a'.repeat(64), picks })).s, 403); assert.equal((await call('/finish', { ...q, sig: p.sig, picks })).s, 403); ok('invented and borrowed player ids are refused');
for (const bad of [[], [0, 1, 0, 1, 2], 'x', null, [0, 1, 0, 1, '1'], { length: 5 }]) assert.equal((await call('/finish', { ...q, picks: bad })).s, 400);
for (const bad of ['', 'null', '[]', '7', '"x"', '{', 'x'.repeat(5000)]) { const x = await call('/start', bad); assert.equal(x.s, 400); assert.equal(x.cors, 'https://game.test'); }
for (const g of [0, -5, 1e9, 7, '5', null, NaN]) assert.equal((await call('/gift', { ...p, ringgit: g })).s, 400); assert.equal((await call('/nowhere', {})).s, 404); ok('malformed requests are refused, with an answer the site can read');
r = await call('/start', { team: "x'); DROP TABLE game;--" }); assert.equal(r.s, 200); await call('/finish', { ...r, picks }); assert.equal((await call('/today')).teams.length, 2); ok('an unknown shelter name is ignored');
z = await many(6, () => call('/gift', { ...p, ringgit: 10 })); assert.equal(z.filter(x => x.s === 200).length, 3); assert.equal((await call('/today')).week.gifts, 30); ok('a player can make three test gifts a day');
await mf.dispose();

mf = make(); call = api(mf); let ids = await many(200, () => call('/start', {}, '2.2.2.2')); ids = ids.filter(x => x.s === 200); assert.equal(ids.length, 60);
assert.equal((await many(60, i => call('/finish', { ...ids[i], picks }, '9.9.9.' + i))).filter(x => x.paid).length, 30); ok('one network gets 60 players and 30 paid games a day, even if they finish from elsewhere');
z = await many(80, i => call('/start', {}, `2001:db8:1:2:${i.toString(16)}::1`)); assert.equal(z.filter(x => x.s === 200).length, 60); ok('changing addresses inside one IPv6 network does not help');
z = await many(80, i => call('/start', {}, `2001:db9::${(i + 1).toString(16)}`)); assert.equal(z.filter(x => x.s === 200).length, 60); ok('nor does the short way of writing an IPv6 address');
assert.equal((await call('/start', {}, '3.3.3.3', 'https://evil.test')).s, 403); assert.equal((await call('/start', {}, '3.3.3.3', 'https://game.test')).s, 200); ok('another website cannot start games for its visitors');
await mf.dispose();

mf = make({ env: { DAILY_CAP_SEN: '300' } }); call = api(mf);
z = await many(400, async i => { const ip = `10.0.${i >> 8}.${i & 255}`, x = await call('/start', {}, ip); return call('/finish', { ...x, picks }, ip) });
r = await call('/today'); assert.equal(z.filter(x => x.paid).length, 100); assert.equal(r.raisedSen, 300); assert.equal(r.votes[0][0] + r.votes[0][1], 100); ok('400 bots on 400 networks cannot spend past the sponsor limit or sway the votes further');
await mf.dispose();

mf = make({ env: { MIN_SECONDS: '8' } }); call = api(mf); p = await call('/start', {}); assert.equal((await call('/finish', { ...p, picks })).error, 'too fast'); ok('an instant finish is refused'); await mf.dispose();
for (const env of [{ SECRET: '' }, { DAILY_CAP_SEN: '5,000' }, { DAILY_CAP_SEN: '' }, { PAID_PER_NETWORK: 'ten' }, { SEN_PER_GAME: '0' }, { MIN_SECONDS: '-1' }, { SITE: '' }]) { mf = make({ env }); r = await api(mf)('/start', {}); assert.equal(r.s, 503); assert(!r.id && r.cors); await mf.dispose(); } ok('a missing or mistyped setting stops the service instead of lifting a limit');
mf = make({ env: { SITE: 'https://game.test/home-first/' } }); assert.equal((await api(mf)('/today')).cors, 'https://game.test'); await mf.dispose(); ok('a site address with a path still works');

const { mkdtempSync } = await import('node:fs'), { tmpdir } = await import('node:os'), dir = mkdtempSync(tmpdir() + '/hf-');
mf = make({ persist: dir }); call = api(mf); p = await call('/start', {}); await call('/finish', { ...p, picks }); await mf.dispose();
mf = make({ persist: dir }, 864e5); call = api(mf); assert.equal((await call('/finish', { id: p.id, sig: p.sig, picks })).error, 'not started'); q = await call('/start', p); assert.equal(q.id, p.id); r = await call('/finish', { ...q, picks }); assert(r.paid && r.raisedSen === 3); ok('the same player can be paid again the next day, after starting again'); await mf.dispose();
mf = make({ persist: dir }, 30 * 864e5); call = api(mf); r = await call('/start', p); assert.equal(r.week.games, 0); r = await call('/finish', { ...r, picks }); assert(r.paid && r.week.games === 1); ok('a month later the old detail is gone and the week starts from zero'); await mf.dispose();
const d3 = mkdtempSync(tmpdir() + '/hf-'), bare = { persist: d3, env: { SECRET: undefined } };
mf = make(bare); call = api(mf); p = await call('/start', {}); q = await call('/start', {}, '4.4.4.4'); assert(p.s === 200 && q.s === 200 && p.sig !== q.sig); assert.equal((await call('/finish', { ...p, sig: q.sig, picks })).s, 403); assert(!JSON.stringify(p).includes('secret')); await mf.dispose();
mf = make(bare); call = api(mf); r = await call('/finish', { ...p, picks }); assert(r.paid); await mf.dispose(); ok('without a SECRET the service makes one, keeps it, and still refuses borrowed ids');
// Midnight in Malaysia: a game begun at 23:58 can finish at 00:02, but not at 01:05
const mid = 864e5 - (Date.now() + 288e5) % 864e5, d2 = mkdtempSync(tmpdir() + '/hf-'), D = Math.floor((Date.now() + 288e5) / 864e5);
mf = make({ persist: d2 }, mid - 12e4); call = api(mf); p = await call('/start', {}); q = await call('/start', {}); await mf.dispose();
mf = make({ persist: d2 }, mid + 12e4); call = api(mf); r = await call('/finish', { ...p, picks, day: D }); assert(r.paid && r.day === D); assert.equal((await call('/today')).finished, 0); await mf.dispose();
mf = make({ persist: d2 }, mid + 39e5); call = api(mf); assert.equal((await call('/finish', { ...q, picks, day: D })).s, 409); for (const day of [D + 9, 'x', D - 5]) assert.equal((await call('/finish', { ...q, picks, day })).s, 409); await mf.dispose(); ok('a game begun before midnight counts for the day it began');
console.log('all passed');
