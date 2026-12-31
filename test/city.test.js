import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildCity } from '../src/city.js';
import { isGenerated } from '../src/generated.js';
import { planCity } from '../src/layout.js';
import { embedJson, renderPage } from '../src/page.js';

const file = (path, peak, events = [0, peak]) => ({ path, peak, events, binary: false, authors: events.filter((_, i) => i % 2).map(() => 'A') });
const files = Array.from({ length: 300 }, (_, i) => file(`${['src', 'src/deep/er', 'docs', 'test'][i % 4]}/f${i}.js`, (i * 37) % 900));

test('no two buildings overlap, and all stay inside the city', () => {
  const { lots, side } = planCity(files);
  lots.forEach(([x, z, w, d], i) => {
    assert.ok(w > 0 && d > 0);
    assert.ok(Math.abs(x) + w / 2 <= side / 2 && Math.abs(z) + d / 2 <= side / 2);
    for (const [x2, z2, w2, d2] of lots.slice(i + 1)) {
      assert.ok(Math.abs(x - x2) >= (w + w2) / 2 - 0.02 || Math.abs(z - z2) >= (d + d2) / 2 - 0.02);
    }
  });
});

test('folders holding only one folder share a district', () => {
  const { districts } = planCity([file('src/main/java/A.java', 5), file('src/main/java/B.java', 5), file('README.md', 5)]);
  assert.deepEqual(districts.map((d) => d.path), ['', 'src/main/java']);
});

test('over the limit, standing files win over deleted ones', () => {
  const history = {
    commits: [{ hash: 'abc1234', time: 0, author: 'A', subject: 'x', changed: 1 }],
    files: [file('gone.js', 9000, [0, -1]), file('small.js', 1), file('big.js', 100)],
  };
  const city = buildCity('demo', history, { maxFiles: 2 });
  assert.deepEqual(city.files.map((f) => f.path), ['big.js', 'small.js']);
  assert.equal(city.hidden, 1);
});

test('hostile names cannot break out of the page', async () => {
  const history = {
    commits: [{ hash: 'abc1234', time: 0, author: '</script><script>alert(1)', subject: '$& {{STYLE}}', changed: 1 }],
    files: [file('a.js', 1)],
  };
  const page = await renderPage(buildCity('<img src=x>', history));
  assert.ok(!page.includes('<script>alert') && !page.includes('<img'));
  const data = page.match(/id="city-data">(.*?)<\/script>/s)[1];
  assert.equal(JSON.parse(data).commits[0][3], '$& {{STYLE}}');
  assert.equal(JSON.parse(embedJson('</a>')), '</a>');
});

test('generated files are recognised, and handwritten ones are not', () => {
  for (const path of ['yarn.lock', 'app/package-lock.json', 'lib/vendor/x.rb', 'a.min.js', 'b.js.map']) assert.ok(isGenerated(path), path);
  for (const path of ['src/vendor.js', 'lock.js', 'docs/map.md', 'admin.js', 'package.json']) assert.ok(!isGenerated(path), path);
});
