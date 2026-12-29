const express = require("express");
const { collections } = require("../config/db");
const verifyToken = require("../middleware/verifyToken");
const { verifySupporter } = require("../middleware/verifyRole");
const { toObjectId } = require("../utils/helpers");

const router = express.Router();
const { reports, campaigns } = collections;

const REASONS = [
  "Looks like a scam",
  "Misleading information",
  "Creator is not who they claim",
  "Inappropriate content",
  "Other",
];

router.get("/reports/reasons", (req, res) => {
  res.send(REASONS);
});

// supporter: report a suspicious campaign (once per campaign)
router.post("/reports", verifyToken, verifySupporter, async (req, res) => {
  const { campaign_id, reason, details } = req.body;

  const _id = toObjectId(campaign_id);
  const campaign = _id && (await campaigns.findOne({ _id }));
  if (!campaign) {
    return res.status(404).send({ message: "Campaign not found" });
  }
  if (!REASONS.includes(reason)) {
    return res.status(400).send({ message: "Please choose a reason" });
  }

  const already = await reports.findOne({ campaign_id, reporter_email: req.user.email });
  if (already) {
    return res.status(409).send({ message: "You have already reported this campaign" });
  }

  await reports.insertOne({
    campaign_id,
    campaign_title: campaign.title,
    creator_email: campaign.creator_email,
    creator_name: campaign.creator_name,
    reporter_name: req.user.name,
    reporter_email: req.user.email,
    reason,
    details: (details || "").trim().slice(0, 500),
    date: new Date(),
    status: "open",
  });
  res.status(201).send({ success: true });
});

// supporter: has this campaign been reported by me?
router.get("/reports/check/:campaignId", verifyToken, async (req, res) => {
  const found = await reports.findOne({
    campaign_id: req.params.campaignId,
    reporter_email: req.user.email,
  });
  res.send({ reported: !!found });
});

module.exports = router;
