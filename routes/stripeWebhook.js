// Stripe webhook: the source of truth for a booking deposit actually being
// paid (the /book/success page is just a courtesy redirect - a closed tab
// or flaky connection there must not be able to skip this). Mounted in
// server.js with express.raw() BEFORE the global express.json() parser,
// because signature verification needs the exact raw request bytes.
const express = require('express');
const router = express.Router();
const path = require('path');

const { DateTime } = require('luxon');

const site = require('../data/site');
const { sendNotification } = require('../lib/mailer');
const { appendJsonEntry } = require('../lib/jsonStore');
const { createAppointmentEvent } = require('../lib/googleCalendar');
const { TIME_ZONE } = require('../lib/availability');
const { isBookSession, deliverBook } = require('../lib/book');

const BOOKINGS_FILE = path.join(__dirname, '..', 'data', 'submissions', 'bookings.json');
const NOTIFY_ADDRESS = process.env.CONTACT_TO_EMAIL || 'umoyahelp@gmail.com';

function getStripe() {
  if (!process.env.STRIPE_SECRET_KEY) return null;
  const Stripe = require('stripe');
  return new Stripe(process.env.STRIPE_SECRET_KEY);
}

router.post('/webhooks/stripe', async (req, res) => {
  const stripe = getStripe();
  const signature = req.headers['stripe-signature'];
  const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;

  if (!stripe || !webhookSecret) {
    console.error('Stripe webhook received but STRIPE_SECRET_KEY/STRIPE_WEBHOOK_SECRET are not configured.');
    return res.status(500).send('Webhook not configured.');
  }

  let event;
  try {
    event = stripe.webhooks.constructEvent(req.body, signature, webhookSecret);
  } catch (err) {
    console.error('Stripe webhook signature verification failed:', err.message);
    return res.status(400).send(`Webhook Error: ${err.message}`);
  }

  // Book sales share this endpoint but are not appointments.
  if (event.type === 'checkout.session.completed' && isBookSession(event.data.object)) {
    const session = event.data.object;
    if (session.payment_status !== 'paid') return res.json({ received: true });
    const result = await deliverBook(stripe, session).catch((err) => ({ ok: false, reason: err.message }));
    if (result.ok) return res.json({ received: true });
    console.error('Book delivery failed:', session.id, result.reason);
    return res.status(500).send('Book delivery failed; please retry.');
  }

  if (event.type === 'checkout.session.completed') {
    const session = event.data.object;
    const meta = session.metadata || {};

    const booking = {
      serviceSlug: meta.serviceSlug || '',
      serviceName: meta.serviceName || '',
      name: meta.name || '',
      email: meta.email || session.customer_email || '',
      phone: meta.phone || '',
      preferredDate: meta.preferredDate || '',
      preferredTime: meta.preferredTime || '',
      notes: meta.notes || '',
      slotStart: meta.slotStart || '',
      slotEnd: meta.slotEnd || '',
      depositPaid: ((session.amount_total || 0) / 100).toFixed(2),
      stripeSessionId: session.id,
      paidAt: new Date().toISOString(),
    };

    const appointmentLabel = booking.slotStart
      ? DateTime.fromISO(booking.slotStart, { zone: 'utc' }).setZone(TIME_ZONE).toFormat("cccc, LLLL d 'at' h:mm a")
      : '';

    // Persist first, unconditionally - this record must exist regardless of
    // whether the notification email or calendar sync below succeed.
    appendJsonEntry(BOOKINGS_FILE, booking);

    // Adds the confirmed appointment straight to Cheryl's Google Calendar.
    // Best-effort: a calendar hiccup shouldn't fail the webhook or block the
    // notification emails below, since the booking record is already saved.
    if (booking.slotStart && booking.slotEnd) {
      try {
        await createAppointmentEvent({
          summary: `Umoya Wellness Spa - ${booking.serviceName} - ${booking.name}`,
          description:
            `Umoya Wellness Spa booking - $${booking.depositPaid} deposit paid online.\n\n` +
            `Service: ${booking.serviceName}\n` +
            `Client: ${booking.name}\n` +
            `Email: ${booking.email}\n` +
            `Phone: ${booking.phone}\n` +
            `Notes: ${booking.notes || '-'}\n\n` +
            `Stripe session: ${booking.stripeSessionId}`,
          startISO: booking.slotStart,
          endISO: booking.slotEnd,
        });
      } catch (err) {
        console.error('Failed to create Google Calendar event for booking:', err.message);
      }
    }

    await sendNotification({
      to: NOTIFY_ADDRESS,
      replyTo: booking.email,
      subject: `New booking deposit paid: ${booking.serviceName} (${booking.name})`,
      text:
        `A $${booking.depositPaid} deposit has been paid` +
        (appointmentLabel
          ? ` and the appointment is confirmed for ${appointmentLabel} (already added to your Google Calendar).\n\n`
          : ` and a new appointment needs to be confirmed.\n\n`) +
        `Service: ${booking.serviceName}\n` +
        `Name: ${booking.name}\n` +
        `Email: ${booking.email}\n` +
        `Phone: ${booking.phone}\n` +
        (appointmentLabel
          ? ''
          : `Preferred date: ${booking.preferredDate || '-'}\n` + `Preferred time: ${booking.preferredTime || '-'}\n`) +
        `Notes: ${booking.notes || '-'}\n\n` +
        `Stripe session: ${booking.stripeSessionId}`,
    });

    // Best-effort confirmation to the customer - failure here shouldn't fail the webhook.
    if (booking.email) {
      sendNotification({
        to: booking.email,
        subject: `Your Umoya Wellness Spa deposit is confirmed`,
        text:
          `Hi ${booking.name},\n\n` +
          `We've received your $${booking.depositPaid} deposit for ${booking.serviceName}. ` +
          `The remaining balance will be due at the time of your visit.\n\n` +
          (appointmentLabel
            ? `Your appointment is confirmed for ${appointmentLabel}.`
            : `We'll be in touch shortly to confirm your exact appointment time` +
              (booking.preferredDate ? ` (you requested ${booking.preferredDate}${booking.preferredTime ? ' at ' + booking.preferredTime : ''}).` : '.')) +
          `\n\nQuestions in the meantime? Call us at ${site.contact.phone}.\n\n- Umoya Wellness Spa`,
      }).catch((err) => console.error('Customer confirmation email failed:', err.message));
    }
  }

  res.json({ received: true });
});

module.exports = router;
