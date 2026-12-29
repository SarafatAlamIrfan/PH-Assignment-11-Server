const express = require("express");
const { collections } = require("../config/db");
const verifyToken = require("../middleware/verifyToken");
const { verifySupporter } = require("../middleware/verifyRole");
const { toObjectId, getPagination, notify } = require("../utils/helpers");
const { isOpen } = require("../utils/campaignHelpers");

const router = express.Router();
const { contributions, campaigns, users } = collections;

// supporter: contribute credits to a campaign
// credits leave the supporter right away and wait for the creator's review
router.post("/contributions", verifyToken, verifySupporter, async (req, res) => {
  const { campaign_id, message } = req.body;
  const amount = Number(req.body.amount);

  const _id = toObjectId(campaign_id);
  const campaign = _id && (await campaigns.findOne({ _id }));
  if (!campaign || !isOpen(campaign)) {
    return res.status(400).send({ message: "This campaign is not accepting contributions" });
  }
  if (!Number.isInteger(amount) || amount < campaign.minimum_contribution) {
    return res.status(400).send({
      message: `Minimum contribution is ${campaign.minimum_contribution} credits`,
    });
  }

  // take the credits only if the supporter still has enough
  const taken = await users.updateOne(
    { _id: req.user._id, credits: { $gte: amount } },
    { $inc: { credits: -amount } }
  );
  if (taken.modifiedCount === 0) {
    return res.status(400).send({ message: "You do not have enough credits" });
  }

  const contribution = {
    campaign_id,
    campaign_title: campaign.title,
    campaign_image: campaign.image,
    amount,
    message: (message || "").trim().slice(0, 500),
    supporter_email: req.user.email,
    supporter_name: req.user.name,
    supporter_photo: req.user.photo,
    creator_name: campaign.creator_name,
    creator_email: campaign.creator_email,
    date: new Date(),
    status: "pending",
  };
  const result = await contributions.insertOne(contribution);

  await notify(
    campaign.creator_email,
    `${req.user.name} contributed ${amount} credits to ${campaign.title}`,
    "/dashboard/creator"
  );

  res.status(201).send({ insertedId: result.insertedId, credits: req.user.credits - amount });
});

// supporter: all own contributions with pagination
router.get("/contributions/mine", verifyToken, verifySupporter, async (req, res) => {
  const { page, limit, skip } = getPagination(req.query, 8);
  const query = { supporter_email: req.user.email };
  if (["pending", "approved", "rejected", "refunded"].includes(req.query.status)) {
    query.status = req.query.status;
  }

  const [items, total] = await Promise.all([
    contributions.find(query).sort({ date: -1 }).skip(skip).limit(limit).toArray(),
    contributions.countDocuments(query),
  ]);
  res.send({
    contributions: items,
    total,
    page,
    totalPages: Math.max(Math.ceil(total / limit), 1),
  });
});

// supporter home: numbers and approved contributions
router.get("/supporter/stats", verifyToken, verifySupporter, async (req, res) => {
  const email = req.user.email;
  const [totalContributions, pending, approvedList] = await Promise.all([
    contributions.countDocuments({ supporter_email: email }),
    contributions.countDocuments({ supporter_email: email, status: "pending" }),
    contributions.find({ supporter_email: email, status: "approved" }).sort({ date: -1 }).toArray(),
  ]);
  const totalContributed = approvedList.reduce((sum, item) => sum + item.amount, 0);
  const campaignsBacked = new Set(approvedList.map((item) => item.campaign_id)).size;

  res.send({
    totalContributions,
    pending,
    totalContributed,
    campaignsBacked,
    credits: req.user.credits,
    approved: approvedList,
  });
});

module.exports = router;
