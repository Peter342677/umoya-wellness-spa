// "From Scrubs to CEO" digital book: price, protected files, and email delivery.
// The GitHub repo is public, so the PDF and the flipbook link exist in it only
// inside an AES-256-GCM encrypted bundle. The key is BOOK_DELIVERY_KEY (env).
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const site = require('../data/site');
const { getTransporter, sendNotification } = require('./mailer');

const BOOK = {
  id: 'book-scrubs-to-ceo',
  title: 'From Scrubs to CEO',
  subtitle: "A Nurse's Guide to Building a Profitable Med Spa and Living Life on Your Terms",
  author: 'Cheryl Johnson, RN-BSN, BScBA, FAACM',
  pages: 96,
  priceCents: 999,
  priceFormatted: '$9.99',
  filename: 'From Scrubs to CEO.pdf',
};

const BUNDLE_PATH = path.join(__dirname, '..', 'private', 'book', 'scrubs-to-ceo.bin');
const MAGIC = Buffer.from('UMOYABK1');
const OWNER_ADDRESS = process.env.CONTACT_TO_EMAIL || 'umoyahelp@gmail.com';

let cache = { key: null, bundle: null };

// Returns { flipbookUrl, pdf } or null when the key is missing or wrong.
function loadBundle() {
  const keyB64 = (process.env.BOOK_DELIVERY_KEY || '').trim();
  if (!keyB64) return null;
  if (cache.key === keyB64) return cache.bundle;
  let bundle = null;
  try {
    const raw = fs.readFileSync(BUNDLE_PATH);
    if (!raw.subarray(0, 8).equals(MAGIC)) throw new Error('unrecognised bundle');
    const decipher = crypto.createDecipheriv('aes-256-gcm', Buffer.from(keyB64, 'base64'), raw.subarray(8, 20));
    decipher.setAuthTag(raw.subarray(20, 36));
    const plain = Buffer.concat([decipher.update(raw.subarray(36)), decipher.final()]);
    const headerLength = plain.readUInt32BE(0);
    const header = JSON.parse(plain.subarray(4, 4 + headerLength).toString('utf8'));
    bundle = { flipbookUrl: header.flipbookUrl, pdf: plain.subarray(4 + headerLength) };
  } catch (err) {
    console.error('Book bundle could not be opened (check BOOK_DELIVERY_KEY):', err.message);
  }
  cache = { key: keyB64, bundle };
  return bundle;
}

// Only take money when the book can actually be delivered.
function isReady() {
  return !!(process.env.STRIPE_SECRET_KEY && getTransporter() && loadBundle());
}

function isBookSession(session) {
  return !!(session && session.metadata && session.metadata.product === BOOK.id);
}

const inFlight = new Map();
const sentThisProcess = new Set();

// Emails the book for a paid checkout session. Safe to call from both the
// Stripe webhook and the thank-you page: it sends once per payment.
function deliverBook(stripe, session) {
  if (!inFlight.has(session.id)) {
    inFlight.set(session.id, sendOnce(stripe, session).finally(() => inFlight.delete(session.id)));
  }
  return inFlight.get(session.id);
}

async function sendOnce(stripe, session) {
  const details = session.customer_details || {};
  const email = details.email || session.customer_email;
  const intentId =
    typeof session.payment_intent === 'string' ? session.payment_intent : session.payment_intent && session.payment_intent.id;
  if (!email || !intentId) return { ok: false, email, reason: 'missing-email-or-payment' };
  if (sentThisProcess.has(session.id)) return { ok: true, email, already: true };

  // The "already emailed" marker lives on the Stripe payment, so it survives redeploys.
  const intent = await stripe.paymentIntents.retrieve(intentId);
  if (intent.metadata && intent.metadata.book_emailed_at) return { ok: true, email, already: true };

  const bundle = loadBundle();
  if (!bundle) return { ok: false, email, reason: 'book-unavailable' };

  const firstName = (details.name || '').trim().split(/\s+/)[0];
  const result = await sendNotification({
    to: email,
    replyTo: OWNER_ADDRESS,
    subject: `Your copy of ${BOOK.title}`,
    text:
      `Hi${firstName ? ' ' + firstName : ''},\n\n` +
      `Thank you for buying ${BOOK.title} by ${BOOK.author}.\n\n` +
      `Your book is attached to this email as a PDF.\n\n` +
      `You can also read it online as a flipbook:\n${bundle.flipbookUrl}\n\n` +
      `This copy is for your personal use, so please do not forward the file or the link.\n\n` +
      `Questions? Reply to this email or call ${site.contact.phone}.\n\n` +
      `Umoya Wellness Spa`,
    attachments: [{ filename: BOOK.filename, content: bundle.pdf, contentType: 'application/pdf' }],
  });
  if (!result.sent) return { ok: false, email, reason: result.reason };

  sentThisProcess.add(session.id);
  try {
    await stripe.paymentIntents.update(intentId, { metadata: { book_emailed_at: new Date().toISOString() } });
  } catch (err) {
    console.error('Book emailed but the Stripe marker could not be saved:', session.id, err.message);
  }

  sendNotification({
    to: OWNER_ADDRESS,
    replyTo: email,
    subject: `New book sale: ${BOOK.title} (${BOOK.priceFormatted})`,
    text: `The book was bought and emailed to the buyer.\n\nName: ${details.name || '-'}\nEmail: ${email}\n\nStripe session: ${session.id}`,
  }).catch((err) => console.error('Book sale notification failed:', err.message));

  return { ok: true, email };
}

module.exports = { BOOK, BUNDLE_PATH, MAGIC, loadBundle, isReady, isBookSession, deliverBook };
