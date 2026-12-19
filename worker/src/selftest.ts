// 네트워크 없이 돌아가는 기본 점검: npm test
import assert from 'node:assert/strict';

process.env.SUPABASE_URL ||= 'https://example.supabase.co';
process.env.SUPABASE_SERVICE_ROLE_KEY ||= 'test';

const { evidenceIn, dedupeKeyFor, normalizeUrl } = await import('./text.js');
const { parseArxivFeed } = await import('./academic.js');

assert.equal(dedupeKeyFor({ doi: 'https://doi.org/10.1016/J.X.2020', url: 'x' }), 'doi:10.1016/j.x.2020');
assert.equal(dedupeKeyFor({ url: 'https://arxiv.org/abs/2401.01234v2' }), 'arxiv:2401.01234');
assert.equal(normalizeUrl('http://a.com/p/?utm_source=x&id=3#top'), 'https://a.com/p?id=3');

const page = 'The stockyard  stores blocks.  “Blocks are placed” according to the erection sequence to reduce rehandling.';
assert.ok(evidenceIn('Blocks are placed according to the erection sequence', page) === false); // 따옴표 때문에 다른 문장
assert.ok(evidenceIn('according to the erection sequence to reduce rehandling', page));
assert.ok(!evidenceIn('blocks are stacked by weight to save space', page));
assert.ok(!evidenceIn('short', page));

const feed = `<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns="http://www.w3.org/2005/Atom" xmlns:arxiv="http://arxiv.org/schemas/atom">
  <entry>
    <id>http://arxiv.org/abs/2403.00001v1</id>
    <published>2024-03-01T00:00:00Z</published>
    <title>Deep RL for
      block stacking</title>
    <summary>We study a yard.</summary>
    <author><name>A Kim</name></author>
    <author><name>B Lee</name></author>
    <arxiv:doi>10.1000/xyz</arxiv:doi>
  </entry>
  <entry>
    <id>http://arxiv.org/abs/2001.00002v3</id>
    <published>2020-01-01T00:00:00Z</published>
    <title>Old paper</title>
    <summary>Old.</summary>
    <author><name>C Park</name></author>
  </entry>
</feed>`;
const all = parseArxivFeed(feed, null);
assert.equal(all.length, 2);
assert.equal(all[0].title, 'Deep RL for block stacking');
assert.deepEqual(all[0].authors, ['A Kim', 'B Lee']);
assert.equal(all[0].dedupeKey, 'doi:10.1000/xyz');
assert.equal(all[1].dedupeKey, 'arxiv:2001.00002');
assert.equal(all[1].url, 'https://arxiv.org/abs/2001.00002v3');
assert.equal(parseArxivFeed(feed, new Date('2023-01-01')).length, 1);

const { pastEndDate } = await import('./config.js');
assert.equal(pastEndDate(new Date('2026-12-23T14:59:00Z')), false); // 12/23 23:59 KST
assert.equal(pastEndDate(new Date('2026-12-23T15:00:00Z')), true);  // 12/24 00:00 KST

console.log('selftest ok');
