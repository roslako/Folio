import { build } from 'esbuild'
import fs from 'node:fs'
const result = await build({
  loader: { '.svg': 'dataurl' },
  plugins: [
    {
      name: 'snapshot',
      setup(b) {
        b.onLoad({ filter: /market[.]json$/ }, () => ({
          loader: 'js',
          contents: 'export default JSON.parse(document.getElementById("market").textContent)',
        }))
      },
    },
  ],
  entryPoints: ['src/main.tsx'],
  bundle: true,
  write: false,
  format: 'iife',
  target: 'es2021',
  jsx: 'automatic',
  minify: true,
  legalComments: 'none',
  define: { 'process.env.NODE_ENV': '"production"' },
})
const code = result.outputFiles[0].text.replaceAll(/<\/script/gi, '<\\/script')
const sheet = ['style.css', 'simple.css', 'markets.css']
  .map((f) => fs.readFileSync('src/' + f, 'utf8'))
  .join('\n')
const legal = fs.readFileSync('THIRD_PARTY_NOTICES.txt', 'utf8').replaceAll('-->', '—>')
const snapshot = fs.readFileSync('data/market.json', 'utf8').replaceAll('<', '\\u003c')
JSON.parse(snapshot)
const html =
  '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover"><meta name="theme-color" content="#f7f7f3"><title>Folio · 投资组合</title><!--' +
  legal +
  '--><style>' +
  sheet +
  '</style></head><body><div id="app"></div><script id="market" type="application/json">' +
  snapshot +
  '</script><script>' +
  code +
  '</script></body></html>'
fs.mkdirSync('dist', { recursive: true })
fs.writeFileSync('dist/index.html', html)
console.log('Folio offline, ' + Buffer.byteLength(html) + ' bytes')

if (!fs.existsSync('dist/status.js')) fs.writeFileSync('dist/status.js', '// Monitor inactive.\n')
