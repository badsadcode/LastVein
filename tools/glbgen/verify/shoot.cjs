// node shoot.cjs <glbDir> <outDir> [file:clip:t ...]
const { chromium } = require('playwright');
const http = require('http'); const fs = require('fs'); const path = require('path');
const [dir, outDir, ...specs] = process.argv.slice(2);
fs.mkdirSync(outDir, { recursive: true });
const srv = http.createServer((req, res) => {
  const u = decodeURIComponent(req.url.split('?')[0]);
  let f = u === '/' ? null : u.startsWith('/m/') ? path.join(dir, u.slice(3)) : path.join(__dirname, u);
  if (!f) { res.end('<html><body style="margin:0"><canvas id="c" width="480" height="560"></canvas><script src="/bundle.js"></script></body></html>'); return; }
  fs.readFile(f, (e, d) => { if (e) { res.statusCode = 404; res.end(); } else res.end(d); });
}).listen(0, async () => {
  const port = srv.address().port;
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const files = specs.length ? specs : fs.readdirSync(dir).filter((f) => f.endsWith('.glb')).map((f) => `${f}:Idle:0.3`);
  const results = {};
  for (const spec of files) {
    const [file, clip, t] = spec.split(':');
    const page = await browser.newPage({ viewport: { width: 480, height: 560 } });
    page.on('pageerror', (e) => console.log('pageerror', e.message));
    await page.goto(`http://localhost:${port}/`);
    const r = await page.evaluate(([f, c, t]) => window.loadGlb('/m/' + f, c, +t), [file, clip, t ?? '0.3']);
    await page.locator('#c').screenshot({ path: path.join(outDir, `${file.replace('.glb', '')}_${clip}.png`) });
    results[file] = r;
    console.log(file, clip, 'tris', r.tris, 'h', (r.max[1] - r.min[1]).toFixed(2), 'clips', r.names.length);
    await page.close();
  }
  fs.writeFileSync(path.join(outDir, 'babylon.json'), JSON.stringify(results, null, 1));
  await browser.close(); srv.close();
});
