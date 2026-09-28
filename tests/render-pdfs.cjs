// Desktop QA only; the mobile app uses expo-print.
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const dir = path.resolve('tmp/pdfs');
async function render(name) {
  const output = path.join(dir, `${name}.pdf`);
  const child = spawn(chrome, ['--headless', '--no-pdf-header-footer', '--disable-gpu', '--disable-background-networking', '--disable-component-update', '--no-first-run', `--user-data-dir=/tmp/invoxa-qa-${name}`, `--print-to-pdf=${output}`, pathToFileURL(path.join(dir, `${name}.html`)).href], { stdio: 'ignore' });
  const timeout = setTimeout(() => child.kill('SIGTERM'), 15000);
  const ready = setInterval(() => { if (fs.existsSync(output) && fs.statSync(output).mtimeMs > started) child.kill('SIGTERM'); }, 1000);
  const started = Date.now();
  await new Promise((resolve, reject) => { child.once('close', resolve); child.once('error', reject); });
  clearTimeout(timeout);
  clearInterval(ready);
  if (!fs.existsSync(output)) throw new Error(`${name}: PDF missing`);
  console.log(`${name}: ${fs.statSync(output).size} bytes`);
}
(async () => { for (const name of (process.argv.length > 2 ? process.argv.slice(2) : ['simple', 'modern', 'professional', 'minimal', 'elegant', 'corporate', 'creative', 'bold', 'service', 'product', 'long', 'paid'])) { if (!/^[a-z]+$/.test(name)) throw new Error('Invalid fixture name'); await render(name); } })().catch(e => { console.error(e); process.exitCode = 1; });
