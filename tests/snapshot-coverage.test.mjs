import assert from 'node:assert/strict';
import test from 'node:test';
import { buildRadar } from '../lib/model.ts';

function protocol(i, tokened) {
  return {
    slug: `protocol-${String(i).padStart(3, '0')}`,
    name: `Protocol ${i}`,
    category: 'Lending',
    chains: ['Ethereum'],
    tvl_usd: tokened ? 100_000_000 + i * 1_000_000 : (i === 0 ? 75_000_000 : 10_000_000 + i),
    change_7d: i % 2 === 0 ? 4.5 : -2.25,
    mcap_usd: tokened ? 10_000_000 + i * 100_000 : null,
    listed_at: '2024-01-01',
    gecko_id: tokened ? `token-${i}` : null,
    symbol: tokened ? `T${i}` : null,
  };
}

test('all snapshot protocols are accounted for across ranked, live and excluded views', () => {
  const excluded = protocol(200, false);
  excluded.name = 'Protocol 200 Bridge';
  excluded.category = 'Bridge';
  const protocols = [
    ...Array.from({ length: 170 }, (_, i) => protocol(i, false)),
    ...Array.from({ length: 30 }, (_, i) => protocol(170 + i, true)),
    excluded,
  ];
  const snapshot = {
    as_of: '2026-11-14',
    source: 'test fixture',
    floor_usd: 50_000_000,
    protocols,
    watchlist: ['protocol-000'],
  };
  const { board, radar } = buildRadar(snapshot);
  const classified = [...board.map((row) => row.slug), ...radar.live.map((row) => row.slug), ...radar.excluded.map((row) => row.slug)];
  assert.equal(board.length, 170);
  assert.equal(radar.live.length, 30);
  assert.equal(radar.excluded.length, 1);
  assert.match(radar.excluded[0].reason, /bridge/i);
  assert.equal(classified.length, protocols.length);
  assert.equal(new Set(classified).size, protocols.length);
  assert.deepEqual(new Set(classified), new Set(protocols.map((row) => row.slug)));
});
