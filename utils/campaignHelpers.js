const { collections } = require("../config/db");
const { notify } = require("./helpers");

const { users, contributions, campaigns, reports } = collections;

// a campaign is open while it is approved and the deadline has not passed
function isOpen(campaign) {
  return campaign.status === "approved" && new Date(campaign.deadline) >= startOfToday();
}

function startOfToday() {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return today;
}

// remove a campaign and give every supporter their credits back
// pending contributions were already taken from supporters, so they are refunded too
async function deleteCampaignWithRefunds(campaign, reason) {
  const id = campaign._id.toString();
  const list = await contributions
    .find({ campaign_id: id, status: { $in: ["approved", "pending"] } })
    .toArray();

  for (const item of list) {
    await users.updateOne({ email: item.supporter_email }, { $inc: { credits: item.amount } });
    await notify(
      item.supporter_email,
      `${item.amount} credits were refunded because "${campaign.title}" was ${reason}`,
      "/dashboard/supporter/contributions"
    );
  }

  // approved money was counted in the creator's raised credits - take it back out
  const approvedTotal = list
    .filter((item) => item.status === "approved")
    .reduce((sum, item) => sum + item.amount, 0);
  if (approvedTotal > 0) {
    const creator = await users.findOne({ email: campaign.creator_email });
    if (creator) {
      const next = Math.max((creator.raised_credits || 0) - approvedTotal, 0);
      await users.updateOne({ _id: creator._id }, { $set: { raised_credits: next } });
    }
  }

  await contributions.updateMany(
    { campaign_id: id, status: { $in: ["approved", "pending"] } },
    { $set: { status: "refunded", refunded_at: new Date() } }
  );
  await reports.updateMany({ campaign_id: id }, { $set: { status: "deleted" } });
  await campaigns.deleteOne({ _id: campaign._id });

  return { refunded: list.length };
}

module.exports = { isOpen, startOfToday, deleteCampaignWithRefunds };
