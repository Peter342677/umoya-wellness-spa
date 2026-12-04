// Seals the book PDF and its flipbook link into private/book/*.bin.
// Usage: node scripts/pack-book.js "<path to pdf>" "<flipbook url>"
// Uses BOOK_DELIVERY_KEY from .env, creating one there on first run. The same
// value must be set in the hosting environment variables. Never commit it.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ENV_PATH = path.join(__dirname, '..', '.env');
require('dotenv').config({ path: ENV_PATH });
const { BUNDLE_PATH, MAGIC, loadBundle } = require('../lib/book');

const [pdfPath, flipbookUrl] = process.argv.slice(2);
if (!pdfPath || !/^https:\/\//.test(flipbookUrl || '')) {
  console.error('Usage: node scripts/pack-book.js "<path to pdf>" "<https flipbook url>"');
  process.exit(1);
}

if (!process.env.BOOK_DELIVERY_KEY) {
  const key = crypto.randomBytes(32).toString('base64');
  const existing = fs.existsSync(ENV_PATH) ? fs.readFileSync(ENV_PATH, 'utf8') : '';
  const cleaned = existing.replace(/^BOOK_DELIVERY_KEY=.*\r?\n?/m, '');
  fs.writeFileSync(ENV_PATH, `${cleaned}${cleaned && !cleaned.endsWith('\n') ? '\n' : ''}BOOK_DELIVERY_KEY=${key}\n`);
  process.env.BOOK_DELIVERY_KEY = key;
  console.log('Created a new BOOK_DELIVERY_KEY in .env (not shown). Add the same value to the hosting environment variables.');
}

const pdf = fs.readFileSync(pdfPath);
if (!pdf.subarray(0, 5).equals(Buffer.from('%PDF-'))) throw new Error('That file is not a PDF.');
const header = Buffer.from(JSON.stringify({ flipbookUrl }), 'utf8');
const length = Buffer.alloc(4);
length.writeUInt32BE(header.length);

const iv = crypto.randomBytes(12);
const cipher = crypto.createCipheriv('aes-256-gcm', Buffer.from(process.env.BOOK_DELIVERY_KEY.trim(), 'base64'), iv);
const body = Buffer.concat([cipher.update(Buffer.concat([length, header, pdf])), cipher.final()]);

fs.mkdirSync(path.dirname(BUNDLE_PATH), { recursive: true });
fs.writeFileSync(BUNDLE_PATH, Buffer.concat([MAGIC, iv, cipher.getAuthTag(), body]));

const check = loadBundle();
if (!check || !check.pdf.equals(pdf) || check.flipbookUrl !== flipbookUrl) throw new Error('Verification failed.');
console.log(`Sealed and verified: ${path.relative(process.cwd(), BUNDLE_PATH)} (${pdf.length} byte PDF)`);
