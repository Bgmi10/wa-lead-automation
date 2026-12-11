// Usage:
//   npm install whatsapp-web.js qrcode-terminal
//   node send_dental.js                 -> DRY RUN: logs in, checks numbers, prints messages, sends nothing
//   node send_dental.js --send          -> actually sends (default 15 per run, hard cap 30)
//   node send_dental.js --send --max 20 -> change the per-run count
//   node send_dental.js --file leads_dental.json (default). Run once a day: sent.json remembers who is done.
//
// First run: scan the QR code with WhatsApp > Linked devices. The session is saved in .wwebjs_auth.
// Safety built in: dry run by default, one message per business ever (sent.json),
// skips anyone who replied "stop" (optout.json), skips numbers not on WhatsApp.
const fs = require('fs');
const qrcode = require('qrcode-terminal');
const { Client, LocalAuth } = require('whatsapp-web.js');

const arg = (n, d) => { const i = process.argv.indexOf(n); return i > -1 ? process.argv[i + 1] : d; };
const LEADS_FILE = arg('--file', 'leads_batch2.json');
const SENT_FILE = 'sent.json';
const OPTOUT_FILE = 'optout.json';
const MAX_PER_RUN = Math.min(parseInt(arg('--max', '50'), 10) || 15, 30); // default 15 per run, hard cap 30
const MIN_GAP_MS = 60_000;   // pacing between messages: 60-120 seconds
const MAX_GAP_MS = 120_000;
const SEND = process.argv.includes('--send');

const YOU = 'Subash';
const PRICE = '₹6,000'; // change to your price
const OPT_OUT_EN = ' If you are not interested, just reply "stop" and I won\'t message again.';
const en = (b) =>
`Hi ${b.name} team, I'm ${YOU}, a freelance web developer. I found ${b.name} on Google Maps, but I couldn't find a website of your own${b.social ? ' (only a social page)' : ''}. Many patients search "dentist in ${b.area}" on Google before choosing a clinic, and a simple mobile-friendly one-page site (doctor profile, services, timings, clinic photos, location map, a call/WhatsApp appointment button) helps them find you and book directly. I can build one for ${PRICE}, ready in 3 days, and send a free preview first. I can also share a sample dental clinic site. Interested?${OPT_OUT_EN}`;

const load = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };
const save = (f, v) => fs.writeFileSync(f, JSON.stringify(v, null, 2));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const rand = (a, b) => a + Math.floor(Math.random() * (b - a));

const leads = load(LEADS_FILE, []);
const sent = load(SENT_FILE, {});      // { phone: isoTime }
const optout = load(OPTOUT_FILE, []);  // [phone, ...]

// Windows quirk: when WhatsApp logs the session out, the library tries to delete the session folder
// while Chrome still holds files in it (EBUSY). Catch it so the real reason is shown instead of a crash.
process.on('uncaughtException', (e) => {
  console.error('\nSession was logged out or got locked:', e.message);
  console.error('Fix: close all Chrome/Chromium windows, delete the .wwebjs_auth folder, run again and rescan the QR.');
  process.exit(1);
});
const client = new Client({
  authStrategy: new LocalAuth(),
  puppeteer: { headless: true, args: ['--no-sandbox'] },
});

client.on('qr', (qr) => { console.log('Scan this QR with WhatsApp > Linked devices:'); qrcode.generate(qr, { small: true }); });

// Record "stop" replies so they are never messaged again.
client.on('message', async (msg) => {
  if (msg.fromMe || !/^\s*stop\s*$/i.test(msg.body || '')) return;
  const phone = msg.from.replace(/@.*/, '');
  if (!optout.includes(phone)) { optout.push(phone); save(OPTOUT_FILE, optout); console.log('Opt-out recorded:', phone); }
});

client.on('disconnected', (reason) => console.log('Disconnected:', reason));

client.on('ready', async () => {
  console.log(SEND ? 'LIVE RUN' : 'DRY RUN (add --send to really send)');
  let count = 0;
  for (const b of leads) {
    if (count >= MAX_PER_RUN) break;
    if (sent[b.phone]) { console.log('skip (already sent):', b.name); continue; }
    if (optout.includes(b.phone)) { console.log('skip (opted out):', b.name); continue; }
    const id = await client.getNumberId(b.phone);
    if (!id) { console.log('skip (not on WhatsApp):', b.name, b.phone); continue; }
    count++;
    if (!SEND) { console.log(`\n[${count}] would send to ${b.name} (${b.phone}):\n${en(b)}`); continue; }
    try {
      await client.sendMessage(id._serialized, en(b));
      sent[b.phone] = new Date().toISOString(); save(SENT_FILE, sent);
      console.log(`[${count}] sent to ${b.name}`);
    } catch (e) { console.log('failed:', b.name, e.message); }
    if (count < MAX_PER_RUN) { const gap = rand(MIN_GAP_MS, MAX_GAP_MS); console.log(`waiting ${Math.round(gap / 1000)}s...`); await sleep(gap); }
  }
  console.log('\nDone. Keep this running a while if you want opt-out replies recorded, then Ctrl+C.');
  if (!SEND) { await client.destroy(); process.exit(0); }
});

client.initialize();