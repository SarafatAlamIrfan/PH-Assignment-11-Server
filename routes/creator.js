const express = require("express");
const { collections } = require("../config/db");
const verifyToken = require("../middleware/verifyToken");
const { verifyCreator } = require("../middleware/verifyRole");
const { CREDITS_PER_DOLLAR, MIN_WITHDRAW_CREDITS } = require("../utils/constants");
const { startOfToday } = require("../utils/campaignHelpers");

const router = express.Router();
const { campaigns, withdrawals, contributions } = collections;

const PAYMENT_SYSTEMS = ["Stripe", "bKash", "Nagad", "Rocket", "Bank transfer"];

// credits already asked for but not paid yet
async function pendingWithdrawCredits(email) {
  const [row] = await withdrawals
    .aggregate([
      { $match: { creator_email: email, status: "pending" } },
      { $group: { _id: null, total: { $sum: "$withdrawal_credit" } } },
    ])
    .toArray();
  return row?.total || 0;
}

function toDollars(credits) {
  return Math.round((credits / CREDITS_PER_DOLLAR) * 100) / 100;
}

// creator home numbers and a per-campaign chart
router.get("/creator/stats", verifyToken, verifyCreator, async (req, res) => {
  const email = req.user.email;
  const list = await campaigns
    .find({ creator_email: email }, { projection: { story: 0 } })
    .toArray();

  const today = startOfToday();
  const active = list.filter((c) => c.status === "approved" && new Date(c.deadline) >= today);
  const totalRaised = list.reduce((sum, c) => sum + (c.amount_raised || 0), 0);
  const pendingReview = await contributions.countDocuments({
    creator_email: email,
    status: "pending",
  });

  res.send({
    totalCampaigns: list.length,
    activeCampaigns: active.length,
    totalRaised,
    pendingReview,
    chart: list.map((c) => ({
      title: c.title,
      raised: c.amount_raised || 0,
      goal: c.funding_goal,
    })),
  });
});

// creator earnings: raised credits and how much can be withdrawn
router.get("/creator/earnings", verifyToken, verifyCreator, async (req, res) => {
  const raised = req.user.raised_credits || 0;
  const pending = await pendingWithdrawCredits(req.user.email);
  const available = Math.max(raised - pending, 0);

  res.send({
    raisedCredits: raised,
    raisedDollars: toDollars(raised),
    pendingCredits: pending,
    availableCredits: available,
    availableDollars: toDollars(available),
    minimumCredits: MIN_WITHDRAW_CREDITS,
    creditsPerDollar: CREDITS_PER_DOLLAR,
    canWithdraw: available >= MIN_WITHDRAW_CREDITS,
    paymentSystems: PAYMENT_SYSTEMS,
  });
});

// creator: ask for a withdrawal (20 credits = 1 dollar)
router.post("/withdrawals", verifyToken, verifyCreator, async (req, res) => {
  const credits = Number(req.body.withdrawal_credit);
  const { payment_system, account_number } = req.body;

  const raised = req.user.raised_credits || 0;
  const available = raised - (await pendingWithdrawCredits(req.user.email));

  if (available < MIN_WITHDRAW_CREDITS) {
    return res.status(400).send({
      message: `You need at least ${MIN_WITHDRAW_CREDITS} raised credits to withdraw`,
    });
  }
  if (!Number.isInteger(credits) || credits < MIN_WITHDRAW_CREDITS) {
    return res.status(400).send({
      message: `You can withdraw ${MIN_WITHDRAW_CREDITS} credits or more at a time`,
    });
  }
  if (credits > available) {
    return res.status(400).send({ message: "Insufficient credit" });
  }
  if (!PAYMENT_SYSTEMS.includes(payment_system)) {
    return res.status(400).send({ message: "Please choose a payment system" });
  }
  if (!account_number || String(account_number).trim().length < 4) {
    return res.status(400).send({ message: "Please enter your account number" });
  }

  const withdrawal = {
    creator_email: req.user.email,
    creator_name: req.user.name,
    withdrawal_credit: credits,
    withdrawal_amount: toDollars(credits),
    payment_system,
    account_number: String(account_number).trim(),
    withdraw_date: new Date(),
    status: "pending",
  };
  const result = await withdrawals.insertOne(withdrawal);
  res.status(201).send({ insertedId: result.insertedId });
});

// creator: all own withdrawal requests
router.get("/withdrawals/mine", verifyToken, verifyCreator, async (req, res) => {
  const list = await withdrawals
    .find({ creator_email: req.user.email })
    .sort({ withdraw_date: -1 })
    .toArray();
  res.send(list);
});

module.exports = router;
