// Home First payout service: a Cloudflare Worker with one Durable Object.
// It decides which finished games a sponsor pays for, and keeps the shared totals.
// It holds no money, and stores no names, emails or readable network addresses.
import { DurableObject } from 'cloudflare:workers';

const dayNow = () => Math.floor((Date.now() + 8 * 36e5) / 864e5);          // days change at midnight in Malaysia
const weekStart = d => d - (((d - 20788 + 1) % 7) + 7) % 7;               // weeks start on Monday; day 20788 is 1 December 2026
const hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
const enc = s => new TextEncoder().encode(s);
const key = s => crypto.subtle.importKey('raw', enc(s), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
const sign = async (s, m) => hex(await crypto.subtle.sign('HMAC', await key(s), enc(m)));
const check = async (s, m, sig) => typeof sig === 'string' && /^[0-9a-f]{64}$/.test(sig) &&
  crypto.subtle.verify('HMAC', await key(s), Uint8Array.from(sig.match(/../g), h => parseInt(h, 16)), enc(m));

// The first 64 bits of an IPv6 address, written out in full, because one household holds every address below them
const net64 = ip => {
  const [a, b] = ip.split('::'), h = a.split(':').filter(Boolean), t = (b ?? '').split(':').filter(Boolean);
  return (b === undefined ? h : [...h, ...Array(Math.max(0, 8 - h.length - t.length)).fill('0'), ...t]).slice(0, 4).map(x => parseInt(x, 16).toString(16)).join(':');
};
// Stops reading as soon as a body is too long, so a huge upload cannot fill the memory
const read = async req => { let s = ''; const d = new TextDecoder(); for await (const c of req.body ?? []) { s += d.decode(c, { stream: true }); if (s.length > 1000) throw 0; } return s; };

export class Ledger extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec(`CREATE TABLE IF NOT EXISTS game(day INT, player TEXT, net TEXT, team TEXT, start INT, done INT, paid INT, gifts INT, PRIMARY KEY(day, player)) WITHOUT ROWID;
      CREATE TABLE IF NOT EXISTS net(day INT, net TEXT, ids INT, paid INT, gifts INT, PRIMARY KEY(day, net)) WITHOUT ROWID;
      CREATE TABLE IF NOT EXISTS total(day INT PRIMARY KEY, finished INT, paid INT, sen INT, gifts INT);
      CREATE TABLE IF NOT EXISTS team(day INT, team TEXT, n INT, PRIMARY KEY(day, team)) WITHOUT ROWID;
      CREATE TABLE IF NOT EXISTS vote(day INT, q INT, a INT, b INT, PRIMARY KEY(day, q)) WITHOUT ROWID;
      CREATE TABLE IF NOT EXISTS secret(only INT PRIMARY KEY, s TEXT)`);
  }
  // Made once, on the first request, when no SECRET is set. It never leaves the service
  secret() {
    this.sql.exec('INSERT OR IGNORE INTO secret VALUES(1, ?)', hex(crypto.getRandomValues(new Uint8Array(32))));
    return this.one('SELECT s FROM secret').s;
  }
  one(q, ...a) { return this.sql.exec(q, ...a).toArray()[0]; }

  start(day, player, net, team, maxIds) {
    if (!this.one('SELECT 1 FROM total WHERE day=?', day)) {              // first visit of the day: open its row and drop old detail. Answers to each pair stay, to reset the difficulty later
      this.sql.exec('INSERT INTO total VALUES(?,0,0,0,0)', day);
      for (const t of ['game', 'net']) this.sql.exec(`DELETE FROM ${t} WHERE day<?`, day - 2);
      this.sql.exec('DELETE FROM team WHERE day<?', day - 14);
    }
    this.sql.exec('INSERT OR IGNORE INTO net VALUES(?,?,0,0,0)', day, net);
    if (!this.one('SELECT 1 FROM game WHERE day=? AND player=?', day, player)) {
      // A network may bring a limited number of players a day, whether their ids are new or were made earlier
      if (this.one('SELECT ids FROM net WHERE day=? AND net=?', day, net).ids >= maxIds) return { error: 'too many players on this network' };
      this.sql.exec('UPDATE net SET ids=ids+1 WHERE day=? AND net=?', day, net);
      this.sql.exec('INSERT INTO game VALUES(?,?,?,?,?,NULL,0,0)', day, player, net, team, Date.now());
    } else if (team) this.sql.exec('UPDATE game SET team=? WHERE day=? AND player=? AND done IS NULL', team, day, player);
    return this.state(day);
  }

  // A Durable Object runs these statements without interruption, so two requests cannot both take the last payment
  finish(day, player, picks, c) {
    const g = this.one('SELECT * FROM game WHERE day=? AND player=?', day, player);
    if (!g) return { error: 'not started' };
    if (g.done) return { paid: !!g.paid, again: true, reason: g.paid ? null : 'a limit was reached', ...this.state(day) };
    if (Date.now() - g.start < c.minMs) return { error: 'too fast', waitMs: c.minMs - (Date.now() - g.start) };
    const spent = this.one('SELECT sen FROM total WHERE day=?', day).sen, used = this.one('SELECT paid FROM net WHERE day=? AND net=?', day, g.net).paid;
    const reason = spent + c.sen > c.capSen ? "the sponsor's limit for today was reached" : used >= c.perNet ? 'too many games came from this network today' : null, paid = reason ? 0 : 1;
    this.sql.exec('UPDATE game SET done=?, paid=? WHERE day=? AND player=?', Date.now(), paid, day, player);
    this.sql.exec('UPDATE total SET finished=finished+1, paid=paid+?, sen=sen+? WHERE day=?', paid, paid * c.sen, day);
    if (paid) {                                                            // only paid games count towards shelters and player votes
      this.sql.exec('UPDATE net SET paid=paid+1 WHERE day=? AND net=?', day, g.net);
      if (g.team) this.sql.exec('INSERT INTO team VALUES(?,?,1) ON CONFLICT(day, team) DO UPDATE SET n=n+1', day, g.team);
      picks.forEach((p, q) => this.sql.exec('INSERT INTO vote VALUES(?,?,?,?) ON CONFLICT(day, q) DO UPDATE SET a=a+excluded.a, b=b+excluded.b', day, q, p ? 0 : 1, p ? 1 : 0));
    }
    return { paid: !!paid, reason, ...this.state(day) };
  }

  // Sandbox gifts: no money moves, so a few per player are enough to show the shared total
  gift(day, player, ringgit, perNet) {
    const g = this.one('SELECT * FROM game WHERE day=? AND player=?', day, player);
    if (!g) return { error: 'not started' };
    if (g.gifts >= 3 || this.one('SELECT gifts FROM net WHERE day=? AND net=?', day, g.net).gifts >= perNet) return { error: 'gift limit' };
    this.sql.exec('UPDATE game SET gifts=gifts+1 WHERE day=? AND player=?', day, player);
    this.sql.exec('UPDATE net SET gifts=gifts+1 WHERE day=? AND net=?', day, g.net);
    this.sql.exec('UPDATE total SET gifts=gifts+? WHERE day=?', ringgit, day);
    return this.state(day);
  }

  state(day) {
    const from = weekStart(day), t = this.one('SELECT finished, sen FROM total WHERE day=?', day) || { finished: 0, sen: 0 };
    return {
      day, finished: t.finished, raisedSen: t.sen,
      week: this.one('SELECT COALESCE(SUM(finished),0) games, COALESCE(SUM(sen),0) sen, COALESCE(SUM(gifts),0) gifts FROM total WHERE day BETWEEN ? AND ?', from, day),
      teams: this.sql.exec('SELECT team, SUM(n) n FROM team WHERE day BETWEEN ? AND ? GROUP BY team', from, day).toArray().map(r => [r.team, r.n]),
      votes: this.sql.exec('SELECT a, b FROM vote WHERE day=? ORDER BY q', day).toArray().map(v => [v.a, v.b])
    };
  }
}

let made;                                                                  // the service's own secret, remembered between requests
export default {
  async fetch(req, env) {
    let site = ''; try { site = new URL(env.SITE).origin; } catch {}
    const cors = { 'access-control-allow-origin': site || 'null', 'access-control-allow-headers': 'content-type', 'access-control-allow-methods': 'GET, POST', 'access-control-max-age': '86400', vary: 'origin' };
    const out = (o, status = 200) => Response.json(o, { status, headers: { ...cors, 'cache-control': 'no-store' } });
    try {
      if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
      // A missing or mistyped setting must stop payments, not remove a limit
      const whole = [env.SEN_PER_GAME, env.DAILY_CAP_SEN, env.PAID_PER_NETWORK, env.PLAYERS_PER_NETWORK, env.MIN_SECONDS].every(v => /^\d+$/.test(v));
      if (!whole || !site || +env.SEN_PER_GAME < 1 || (env.SECRET !== undefined && env.SECRET.length < 16)) return out({ error: 'the payout service is not set up' }, 503);
      const c = { sen: +env.SEN_PER_GAME, capSen: +env.DAILY_CAP_SEN, perNet: +env.PAID_PER_NETWORK, minMs: +env.MIN_SECONDS * 1000, ids: +env.PLAYERS_PER_NETWORK };
      const day = dayNow(), path = new URL(req.url).pathname, db = env.LEDGER.get(env.LEDGER.idFromName('main')), SECRET = env.SECRET ?? (made ??= await db.secret()), teams = (env.TEAMS || '').split(',').map(t => t.trim());
      const full = s => ({ ...s, teams: teams.filter(Boolean).map(t => [t, (s.teams.find(x => x[0] === t) || [0, 0])[1]]) });
      const reply = r => r.error ? out(r, r.error === 'gift limit' || r.error.startsWith('too many') ? 429 : 409) : out(full(r));

      if (req.method === 'GET' && path === '/today') return out(full(await db.state(day)));
      if (req.method !== 'POST' || !['/start', '/finish', '/gift'].includes(path)) return out({ error: 'not found' }, 404);
      // Browsers name the page that sends a POST, so another site cannot spend its visitors' networks here
      const from = req.headers.get('origin'); if (from && from !== site) return out({ error: 'wrong site' }, 403);
      let b; try { b = JSON.parse(await read(req)); } catch { return out({ error: 'bad request' }, 400); }
      if (!b || typeof b !== 'object' || Array.isArray(b)) return out({ error: 'bad request' }, 400);
      const known = typeof b.id === 'string' && b.id.length === 36 && await check(SECRET, `id|${b.id}`, b.sig);

      if (path === '/start') {
        // Only a keyed hash of the address and the date is kept, for two days. Without the secret it cannot be read back or followed from day to day
        const ip = req.headers.get('cf-connecting-ip') || 'none', part = ip.includes(':') && !ip.includes('.') ? net64(ip) : ip;
        const net = (await sign(SECRET, `net|${day}|${part}`)).slice(0, 20), id = known ? b.id : crypto.randomUUID();
        const r = await db.start(day, id, net, teams.includes(b.team) && b.team ? b.team : null, c.ids);
        return r.error ? reply(r) : out({ id, sig: known ? b.sig : await sign(SECRET, `id|${id}`), ...full(r) });
      }
      if (!known) return out({ error: 'unknown player' }, 403);
      if (path === '/gift') return [5, 10, 25, 50].includes(b.ringgit) ? reply(await db.gift(day, b.id, b.ringgit, c.perNet)) : out({ error: 'bad request' }, 400);
      if (!Array.isArray(b.picks) || b.picks.length !== 5 || b.picks.some(p => p !== 0 && p !== 1)) return out({ error: 'bad request' }, 400);
      // A game begun before midnight may finish in the hour after it, and counts for the day it began
      const d = b.day ?? day;
      if (d !== day && !(d === day - 1 && (Date.now() + 8 * 36e5) % 864e5 < 36e5)) return out({ error: 'this game belongs to another day' }, 409);
      return reply(await db.finish(d, b.id, b.picks, c));
    } catch (e) {
      console.error(e);
      return out({ error: 'something went wrong' }, 500);
    }
  }
};
