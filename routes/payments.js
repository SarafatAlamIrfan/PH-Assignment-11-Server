const express = require("express");
const Stripe = require("stripe");
const { collections } = require("../config/db");
const verifyToken = require("../middleware/verifyToken");
const { verifySupporter } = require("../middleware/verifyRole");
const { CREDIT_PACKAGES } = require("../utils/constants");
const { notify } = require("../utils/helpers");

const router = express.Router();
const { users, payments } = collections;

function getStripe() {
  return new Stripe(process.env.STRIPE_SECRET_KEY);
}

function clientUrl(req) {
  return process.env.CLIENT_URL || req.headers.origin || "http://localhost:3000";
}

// credit packages shown on the Purchase Credit page
router.get("/payments/packages", (req, res) => {
  res.send(CREDIT_PACKAGES);
});

// supporter: start a Stripe Checkout session for one package
router.post("/payments/checkout", verifyToken, verifySupporter, async (req, res) => {
  const pack = CREDIT_PACKAGES.find((p) => p.id === req.body.packageId);
  if (!pack) {
    return res.status(400).send({ message: "Please choose a credit package" });
  }

  const session = await getStripe().checkout.sessions.create({
    mode: "payment",
    customer_email: req.user.email,
    line_items: [
      {
        quantity: 1,
        price_data: {
          currency: "usd",
          unit_amount: pack.price * 100,
          product_data: {
            name: `${pack.credits} Ekota credits`,
            description: "Credits you can contribute to any campaign on Ekota",
          },
        },
      },
    ],
    metadata: { email: req.user.email, packageId: pack.id, credits: String(pack.credits) },
    success_url: `${clientUrl(req)}/payment/success?session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${clientUrl(req)}/dashboard/supporter/purchase?canceled=true`,
  });

  res.send({ url: session.url });
});

// after Stripe sends the user back: check the payment, save it once and add credits
router.post("/payments/confirm", verifyToken, async (req, res) => {
  const { sessionId } = req.body;
  if (!sessionId) {
    return res.status(400).send({ message: "Session id is required" });
  }

  const session = await getStripe().checkout.sessions.retrieve(sessionId);
  if (session.metadata?.email !== req.user.email) {
    return res.status(403).send({ message: "This payment does not belong to you" });
  }
  if (session.payment_status !== "paid") {
    return res.status(400).send({ message: "Payment is not completed" });
  }

  const transactionId = session.payment_intent || session.id;
  const credits = Number(session.metadata.credits);

  // a page reload must not add the credits twice
  const existing = await payments.findOne({ transaction_id: transactionId });
  if (existing) {
    const user = await users.findOne({ email: req.user.email });
    return res.send({ payment: existing, credits: user.credits, alreadySaved: true });
  }

  const payment = {
    email: req.user.email,
    name: req.user.name,
    credits,
    amount: session.amount_total / 100,
    currency: session.currency,
    package_id: session.metadata.packageId,
    transaction_id: transactionId,
    date: new Date(),
  };
  await payments.insertOne(payment);
  await users.updateOne({ email: req.user.email }, { $inc: { credits } });
  await notify(
    req.user.email,
    `Payment received - ${credits} credits were added to your account`,
    "/dashboard/supporter/payments"
  );

  const user = await users.findOne({ email: req.user.email });
  res.send({ payment, credits: user.credits });
});

// supporter: own payment history
router.get("/payments/mine", verifyToken, async (req, res) => {
  const list = await payments.find({ email: req.user.email }).sort({ date: -1 }).toArray();
  res.send(list);
});

module.exports = router;
