// Buying the "From Scrubs to CEO" book from the /academy landing page.
// /academy (form) -> Stripe Checkout -> /academy/book/thank-you, which confirms
// the payment with Stripe, emails the book, and offers a direct download.
// The Stripe webhook delivers too, in case the buyer never returns to the site.
const express = require('express');
const router = express.Router();

const { BOOK, loadBundle, isReady, isBookSession, deliverBook } = require('../lib/book');

function getStripe() {
  if (!process.env.STRIPE_SECRET_KEY) return null;
  const Stripe = require('stripe');
  return new Stripe(process.env.STRIPE_SECRET_KEY);
}

// Returns the session only if Stripe says it is a paid book purchase.
async function findPaidBookOrder(stripe, sessionId) {
  if (!stripe || typeof sessionId !== 'string' || !/^cs_[A-Za-z0-9_]+$/.test(sessionId)) return null;
  try {
    const session = await stripe.checkout.sessions.retrieve(sessionId);
    return isBookSession(session) && session.payment_status === 'paid' ? session : null;
  } catch (err) {
    console.error('Could not look up book order:', err.message);
    return null;
  }
}

router.post('/academy/book/checkout', async (req, res) => {
  if (!isReady()) return res.redirect(303, '/academy?book=unavailable#book');
  const origin = `${req.protocol}://${req.get('host')}`;
  try {
    const session = await getStripe().checkout.sessions.create({
      mode: 'payment',
      payment_method_types: ['card'],
      line_items: [
        {
          price_data: {
            currency: 'usd',
            product_data: {
              name: `${BOOK.title} (digital book)`,
              description: 'PDF and online flipbook link, emailed to you right after payment.',
              images: [`${origin}/assets/images/academy/scrubs-to-ceo-cover.jpg`],
            },
            unit_amount: BOOK.priceCents,
          },
          quantity: 1,
        },
      ],
      metadata: { product: BOOK.id },
      payment_intent_data: { description: `${BOOK.title} (digital book)`, metadata: { product: BOOK.id } },
      success_url: `${origin}/academy/book/thank-you?session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${origin}/academy?book=canceled#book`,
    });
    return res.redirect(303, session.url);
  } catch (err) {
    console.error('Book checkout could not be started:', err.message);
    return res.redirect(303, '/academy?book=error#book');
  }
});

router.get('/academy/book/thank-you', async (req, res) => {
  res.set('Cache-Control', 'no-store');
  const stripe = getStripe();
  const session = await findPaidBookOrder(stripe, req.query.session_id);
  if (!session) return res.status(404).render('pages/book-order', { layout: false, book: BOOK, order: null });

  let delivery;
  try {
    delivery = await deliverBook(stripe, session);
  } catch (err) {
    console.error('Book delivery failed:', session.id, err.message);
    delivery = { ok: false, email: session.customer_details && session.customer_details.email };
  }
  const bundle = loadBundle();
  return res.render('pages/book-order', {
    layout: false,
    book: BOOK,
    order: {
      email: delivery.email,
      emailed: delivery.ok,
      flipbookUrl: bundle ? bundle.flipbookUrl : null,
      downloadUrl: bundle ? `/academy/book/download?session_id=${encodeURIComponent(session.id)}` : null,
    },
  });
});

router.get('/academy/book/download', async (req, res) => {
  res.set('Cache-Control', 'private, no-store');
  const session = await findPaidBookOrder(getStripe(), req.query.session_id);
  const bundle = session && loadBundle();
  if (!bundle) return res.status(404).render('pages/book-order', { layout: false, book: BOOK, order: null });
  res.attachment(BOOK.filename);
  return res.send(bundle.pdf);
});

module.exports = router;
