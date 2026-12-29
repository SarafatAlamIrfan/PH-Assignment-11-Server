const express = require("express");
const jwt = require("jsonwebtoken");
const { collections } = require("../config/db");
const verifyToken = require("../middleware/verifyToken");
const { verifyCreator } = require("../middleware/verifyRole");
const { CATEGORIES } = require("../utils/constants");
const { toObjectId, getPagination } = require("../utils/helpers");
const { startOfToday } = require("../utils/campaignHelpers");

const router = express.Router();
const { campaigns, contributions, users } = collections;

// read the token if there is one, but do not require it
async function optionalUser(req) {
  const header = req.headers.authorization || "";
  if (!header.startsWith("Bearer ")) return null;
  try {
    const decoded = jwt.verify(header.slice(7), process.env.JWT_SECRET);
    return await users.findOne({ email: decoded.email });
  } catch (error) {
    return null;
  }
}

// explore campaigns: approved and deadline not passed
router.get("/campaigns", async (req, res) => {
  const { page, limit, skip } = getPagination(req.query, 9);
  const query = { status: "approved", deadline: { $gte: startOfToday() } };
  const [items, total] = await Promise.all([
    campaigns.find(query, { projection: { story: 0 } }).sort({ created_at: -1 }).skip(skip).limit(limit).toArray(),
    campaigns.countDocuments(query),
  ]);
  res.send({ campaigns: items, total, page, totalPages: Math.max(Math.ceil(total / limit), 1) });
});

// creator: own campaigns, latest deadline first
router.get("/campaigns/mine", verifyToken, verifyCreator, async (req, res) => {
  const list = await campaigns
    .find({ creator_email: req.user.email })
    .sort({ deadline: -1 })
    .toArray();
  res.send(list);
});

// one campaign with recent approved supporters
// pending or rejected campaigns are only visible to their creator and admins
router.get("/campaigns/:id", async (req, res) => {
  const _id = toObjectId(req.params.id);
  if (!_id) return res.status(404).send({ message: "Campaign not found" });

  const campaign = await campaigns.findOne({ _id });
  if (!campaign) return res.status(404).send({ message: "Campaign not found" });

  if (campaign.status !== "approved") {
    const viewer = await optionalUser(req);
    const allowed =
      viewer && (viewer.role === "admin" || viewer.email === campaign.creator_email);
    if (!allowed) return res.status(404).send({ message: "Campaign not found" });
  }

  const supporters = await contributions
    .find(
      { campaign_id: req.params.id, status: "approved" },
      { projection: { supporter_name: 1, amount: 1, date: 1 } }
    )
    .sort({ date: -1 })
    .limit(8)
    .toArray();
  const supporterCount = await contributions.countDocuments({
    campaign_id: req.params.id,
    status: "approved",
  });

  res.send({ ...campaign, supporters, supporterCount });
});

// creator: add a campaign - it waits for admin approval
router.post("/campaigns", verifyToken, verifyCreator, async (req, res) => {
  const {
    title,
    story,
    category,
    funding_goal,
    minimum_contribution,
    deadline,
    reward_info,
    image,
  } = req.body;

  const goal = Number(funding_goal);
  const minimum = Number(minimum_contribution);
  const end = new Date(deadline);

  if (!title?.trim() || !story?.trim() || !reward_info?.trim() || !image) {
    return res.status(400).send({ message: "Please fill in every field" });
  }
  if (!CATEGORIES.includes(category)) {
    return res.status(400).send({ message: "Please choose a category" });
  }
  if (!Number.isInteger(goal) || goal < 100) {
    return res.status(400).send({ message: "Funding goal must be at least 100 credits" });
  }
  if (!Number.isInteger(minimum) || minimum < 1 || minimum > goal) {
    return res.status(400).send({ message: "Minimum contribution must be between 1 and the goal" });
  }
  if (isNaN(end) || end < startOfToday()) {
    return res.status(400).send({ message: "Deadline must be today or later" });
  }

  const campaign = {
    title: title.trim(),
    story: story.trim(),
    category,
    funding_goal: goal,
    minimum_contribution: minimum,
    deadline: end,
    reward_info: reward_info.trim(),
    image,
    amount_raised: 0,
    creator_name: req.user.name,
    creator_email: req.user.email,
    creator_photo: req.user.photo,
    status: "pending",
    created_at: new Date(),
  };
  const result = await campaigns.insertOne(campaign);
  res.status(201).send({ insertedId: result.insertedId });
});

module.exports = router;
