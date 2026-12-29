const express = require("express");
const jwt = require("jsonwebtoken");
const { collections } = require("../config/db");
const verifyToken = require("../middleware/verifyToken");
const { verifyCreator } = require("../middleware/verifyRole");
const { CATEGORIES } = require("../utils/constants");
const { toObjectId, getPagination, escapeRegex } = require("../utils/helpers");
const { startOfToday, deleteCampaignWithRefunds } = require("../utils/campaignHelpers");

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
// search, category, goal range, sort and pagination run in one aggregation
router.get("/campaigns", async (req, res) => {
  const { search, category, minGoal, maxGoal, sort, ending } = req.query;
  const { page, limit, skip } = getPagination(req.query, 9);

  const match = { status: "approved", deadline: { $gte: startOfToday() } };
  if (search) {
    const pattern = { $regex: escapeRegex(search.trim()), $options: "i" };
    match.$or = [{ title: pattern }, { creator_name: pattern }, { category: pattern }];
  }
  if (category) {
    match.category = { $in: category.split(",").filter((c) => CATEGORIES.includes(c)) };
  }
  if (minGoal || maxGoal) {
    match.funding_goal = {};
    if (minGoal) match.funding_goal.$gte = Number(minGoal);
    if (maxGoal) match.funding_goal.$lte = Number(maxGoal);
  }
  if (ending === "week") {
    const nextWeek = new Date(startOfToday());
    nextWeek.setDate(nextWeek.getDate() + 7);
    match.deadline.$lte = nextWeek;
  }

  const sortOptions = {
    newest: { created_at: -1 },
    deadline: { deadline: 1 },
    funded: { amount_raised: -1 },
    goal: { funding_goal: 1 },
    progress: { progress: -1 },
  };

  // aggregation: filter, add a progress field, sort, then cut out one page
  const [items, total] = await Promise.all([
    campaigns
      .aggregate([
        { $match: match },
        { $addFields: { progress: { $divide: ["$amount_raised", "$funding_goal"] } } },
        { $sort: sortOptions[sort] || sortOptions.newest },
        { $skip: skip },
        { $limit: limit },
        { $project: { story: 0 } },
      ])
      .toArray(),
    campaigns.countDocuments(match),
  ]);

  res.send({
    campaigns: items,
    total,
    page,
    totalPages: Math.max(Math.ceil(total / limit), 1),
  });
});

// top 6 campaigns that raised the most credits
router.get("/campaigns/top", async (req, res) => {
  const list = await campaigns
    .find({ status: "approved" }, { projection: { story: 0 } })
    .sort({ amount_raised: -1 })
    .limit(6)
    .toArray();
  res.send(list);
});

// numbers for the home page
router.get("/campaigns/impact", async (req, res) => {
  const approved = await campaigns
    .find({ status: "approved" }, { projection: { amount_raised: 1, funding_goal: 1 } })
    .toArray();
  const creditsRaised = approved.reduce((sum, c) => sum + (c.amount_raised || 0), 0);
  const fullyFunded = approved.filter((c) => c.amount_raised >= c.funding_goal).length;
  const supporters = await users.countDocuments({ role: "supporter" });
  const contributionCount = await contributions.countDocuments({ status: "approved" });

  res.send({
    creditsRaised,
    campaigns: approved.length,
    fullyFunded,
    supporters,
    contributions: contributionCount,
  });
});

// open campaign count for every category
router.get("/campaigns/categories", async (req, res) => {
  const counts = await campaigns
    .aggregate([
      { $match: { status: "approved", deadline: { $gte: startOfToday() } } },
      { $group: { _id: "$category", count: { $sum: 1 } } },
    ])
    .toArray();
  const map = Object.fromEntries(counts.map((c) => [c._id, c.count]));
  res.send(CATEGORIES.map((name) => ({ name, count: map[name] || 0 })));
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

// creator: update title, story and reward info only
router.patch("/campaigns/:id", verifyToken, verifyCreator, async (req, res) => {
  const _id = toObjectId(req.params.id);
  const campaign = _id && (await campaigns.findOne({ _id }));
  if (!campaign || campaign.creator_email !== req.user.email) {
    return res.status(404).send({ message: "Campaign not found" });
  }

  const { title, story, reward_info } = req.body;
  if (!title?.trim() || !story?.trim() || !reward_info?.trim()) {
    return res.status(400).send({ message: "Title, story and reward info are required" });
  }

  await campaigns.updateOne(
    { _id },
    { $set: { title: title.trim(), story: story.trim(), reward_info: reward_info.trim() } }
  );
  // keep the saved title in contributions up to date
  await contributions.updateMany(
    { campaign_id: req.params.id },
    { $set: { campaign_title: title.trim() } }
  );
  res.send({ success: true });
});

// creator: delete a campaign and refund the supporters
router.delete("/campaigns/:id", verifyToken, verifyCreator, async (req, res) => {
  const _id = toObjectId(req.params.id);
  const campaign = _id && (await campaigns.findOne({ _id }));
  if (!campaign || campaign.creator_email !== req.user.email) {
    return res.status(404).send({ message: "Campaign not found" });
  }

  const result = await deleteCampaignWithRefunds(campaign, "deleted by its creator");
  res.send({ success: true, ...result });
});

module.exports = router;
