const express = require("express");
const { collections } = require("../config/db");
const verifyToken = require("../middleware/verifyToken");
const { verifyAdmin } = require("../middleware/verifyRole");
const { ROLES } = require("../utils/constants");
const { toObjectId, getPagination, escapeRegex, notify } = require("../utils/helpers");
const { deleteCampaignWithRefunds } = require("../utils/campaignHelpers");

const router = express.Router();
const { users, campaigns, withdrawals, payments, reports } = collections;

// every admin route needs a valid token and the admin role
router.use("/admin", verifyToken, verifyAdmin);

// last six month names with a zero count
function lastSixMonths() {
  const months = [];
  const now = new Date();
  for (let i = 5; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    months.push({ key: `${d.getFullYear()}-${d.getMonth() + 1}`, month: d.toLocaleString("en", { month: "short" }) });
  }
  return months;
}

// admin home numbers
router.get("/admin/stats", async (req, res) => {
  const [supporters, creators, creditRow, paymentRow, paymentsCount, pendingCampaigns, pendingWithdrawals, openReports] =
    await Promise.all([
      users.countDocuments({ role: "supporter" }),
      users.countDocuments({ role: "creator" }),
      users.aggregate([{ $group: { _id: null, total: { $sum: "$credits" } } }]).toArray(),
      payments.aggregate([{ $group: { _id: null, total: { $sum: "$amount" } } }]).toArray(),
      payments.countDocuments(),
      campaigns.countDocuments({ status: "pending" }),
      withdrawals.countDocuments({ status: "pending" }),
      reports.countDocuments({ status: "open" }),
    ]);

  // payments per month for the chart
  const months = lastSixMonths();
  const since = new Date();
  since.setMonth(since.getMonth() - 5, 1);
  since.setHours(0, 0, 0, 0);
  const recent = await payments
    .find({ date: { $gte: since } }, { projection: { amount: 1, date: 1 } })
    .toArray();
  const monthMap = {};
  for (const p of recent) {
    const d = new Date(p.date);
    const key = `${d.getFullYear()}-${d.getMonth() + 1}`;
    monthMap[key] = (monthMap[key] || 0) + p.amount;
  }

  const byCategory = await campaigns
    .aggregate([
      { $match: { status: "approved" } },
      { $group: { _id: "$category", raised: { $sum: "$amount_raised" } } },
      { $sort: { raised: -1 } },
    ])
    .toArray();

  res.send({
    supporters,
    creators,
    totalCredits: creditRow[0]?.total || 0,
    paymentsAmount: paymentRow[0]?.total || 0,
    paymentsCount,
    pendingCampaigns,
    pendingWithdrawals,
    openReports,
    revenue: months.map((m) => ({ month: m.month, amount: monthMap[m.key] || 0 })),
    byCategory: byCategory.map((c) => ({ name: c._id, raised: c.raised })),
  });
});

// ---------- users ----------

router.get("/admin/users", async (req, res) => {
  const { search, role } = req.query;
  const { page, limit, skip } = getPagination(req.query, 10);
  const query = {};
  if (search) {
    const pattern = { $regex: escapeRegex(search.trim()), $options: "i" };
    query.$or = [{ name: pattern }, { email: pattern }];
  }
  if (ROLES.includes(role)) query.role = role;

  const [list, total] = await Promise.all([
    users
      .find(query, { projection: { password: 0 } })
      .sort({ created_at: -1 })
      .skip(skip)
      .limit(limit)
      .toArray(),
    users.countDocuments(query),
  ]);
  res.send({ users: list, total, page, totalPages: Math.max(Math.ceil(total / limit), 1) });
});

router.patch("/admin/users/:id/role", async (req, res) => {
  const { role } = req.body;
  const _id = toObjectId(req.params.id);
  if (!_id || !ROLES.includes(role)) {
    return res.status(400).send({ message: "Invalid role" });
  }
  if (req.user._id.equals(_id)) {
    return res.status(400).send({ message: "You cannot change your own role" });
  }
  const result = await users.updateOne({ _id }, { $set: { role } });
  if (result.matchedCount === 0) return res.status(404).send({ message: "User not found" });
  res.send({ success: true });
});

router.delete("/admin/users/:id", async (req, res) => {
  const _id = toObjectId(req.params.id);
  if (!_id) return res.status(404).send({ message: "User not found" });
  if (req.user._id.equals(_id)) {
    return res.status(400).send({ message: "You cannot remove your own account" });
  }
  const result = await users.deleteOne({ _id });
  if (result.deletedCount === 0) return res.status(404).send({ message: "User not found" });
  res.send({ success: true });
});

// ---------- campaigns ----------

router.get("/admin/campaigns", async (req, res) => {
  const { status, search } = req.query;
  const { page, limit, skip } = getPagination(req.query, 10);
  const query = {};
  if (["pending", "approved", "rejected", "suspended"].includes(status)) query.status = status;
  if (search) {
    const pattern = { $regex: escapeRegex(search.trim()), $options: "i" };
    query.$or = [{ title: pattern }, { creator_name: pattern }];
  }

  const [list, total] = await Promise.all([
    campaigns
      .find(query, { projection: { story: 0 } })
      .sort({ created_at: -1 })
      .skip(skip)
      .limit(limit)
      .toArray(),
    campaigns.countDocuments(query),
  ]);
  res.send({ campaigns: list, total, page, totalPages: Math.max(Math.ceil(total / limit), 1) });
});

// approve, reject or suspend a campaign and tell the creator
router.patch("/admin/campaigns/:id/status", async (req, res) => {
  const { status } = req.body;
  if (!["approved", "rejected", "suspended"].includes(status)) {
    return res.status(400).send({ message: "Invalid status" });
  }
  const _id = toObjectId(req.params.id);
  const campaign = _id && (await campaigns.findOne({ _id }));
  if (!campaign) return res.status(404).send({ message: "Campaign not found" });

  await campaigns.updateOne({ _id }, { $set: { status, reviewed_at: new Date() } });

  const messages = {
    approved: `Your campaign "${campaign.title}" was approved and is now live`,
    rejected: `Your campaign "${campaign.title}" was rejected by the admin`,
    suspended: `Your campaign "${campaign.title}" was suspended after a report`,
  };
  await notify(campaign.creator_email, messages[status], "/dashboard/creator/campaigns");

  if (status === "suspended") {
    await reports.updateMany(
      { campaign_id: req.params.id, status: "open" },
      { $set: { status: "suspended" } }
    );
  }
  res.send({ success: true });
});

// delete a campaign - supporters get their credits back
router.delete("/admin/campaigns/:id", async (req, res) => {
  const _id = toObjectId(req.params.id);
  const campaign = _id && (await campaigns.findOne({ _id }));
  if (!campaign) return res.status(404).send({ message: "Campaign not found" });

  const result = await deleteCampaignWithRefunds(campaign, "removed by the admin");
  await notify(
    campaign.creator_email,
    `Your campaign "${campaign.title}" was removed by the admin`,
    "/dashboard/creator/campaigns"
  );
  res.send({ success: true, ...result });
});

// ---------- withdrawals ----------

router.get("/admin/withdrawals", async (req, res) => {
  const status = ["pending", "approved"].includes(req.query.status) ? req.query.status : "pending";
  const list = await withdrawals.find({ status }).sort({ withdraw_date: -1 }).toArray();
  res.send(list);
});

// Payment Success: mark paid and take the credits out of the creator's raised credits
router.patch("/admin/withdrawals/:id/approve", async (req, res) => {
  const _id = toObjectId(req.params.id);
  const item = _id && (await withdrawals.findOne({ _id }));
  if (!item) return res.status(404).send({ message: "Withdrawal not found" });

  const changed = await withdrawals.updateOne(
    { _id, status: "pending" },
    { $set: { status: "approved", paid_at: new Date() } }
  );
  if (changed.modifiedCount === 0) {
    return res.status(400).send({ message: "This withdrawal was already paid" });
  }

  await users.updateOne(
    { email: item.creator_email },
    { $inc: { raised_credits: -item.withdrawal_credit } }
  );
  await notify(
    item.creator_email,
    `Your withdrawal of $${item.withdrawal_amount} (${item.withdrawal_credit} credits) was paid via ${item.payment_system}`,
    "/dashboard/creator/payments"
  );
  res.send({ success: true });
});

// ---------- reports ----------

router.get("/admin/reports", async (req, res) => {
  const query = {};
  if (["open", "suspended", "deleted", "dismissed"].includes(req.query.status)) {
    query.status = req.query.status;
  }
  const list = await reports.find(query).sort({ date: -1 }).toArray();

  // add the current campaign status to each report
  const ids = [...new Set(list.map((r) => r.campaign_id))].map(toObjectId).filter(Boolean);
  const found = await campaigns
    .find({ _id: { $in: ids } }, { projection: { status: 1 } })
    .toArray();
  const statusMap = Object.fromEntries(found.map((c) => [c._id.toString(), c.status]));

  res.send(
    list.map((r) => ({ ...r, campaign_status: statusMap[r.campaign_id] || "deleted" }))
  );
});

router.patch("/admin/reports/:id/dismiss", async (req, res) => {
  const _id = toObjectId(req.params.id);
  if (!_id) return res.status(404).send({ message: "Report not found" });
  await reports.updateOne({ _id }, { $set: { status: "dismissed" } });
  res.send({ success: true });
});

module.exports = router;
