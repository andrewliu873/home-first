// Runs the service on this computer for trying the connected site: node dev.mjs
import { Miniflare } from 'miniflare'; import { readFileSync } from 'node:fs';
const mf = new Miniflare({ modules: true, script: readFileSync(new URL('src/index.js', import.meta.url), 'utf8'), compatibilityDate: '2026-04-01', port: +(process.env.PORT || 8788), durableObjects: { LEDGER: { className: 'Ledger', useSQLite: true } },
  bindings: { SECRET: 'local-test-only-secret', SITE: 'http://localhost:8125', SEN_PER_GAME: '3', DAILY_CAP_SEN: '3000', PAID_PER_NETWORK: '40', PLAYERS_PER_NETWORK: '60', MIN_SECONDS: process.env.MIN_SECONDS || '0', TEAMS: 'klang-paws,ipoh-cat-home,penang-strays,jb-second-chance' } });
await mf.ready; console.log('payout service is running');
