// a campaign is open while it is approved and the deadline has not passed
function isOpen(campaign) {
  return campaign.status === "approved" && new Date(campaign.deadline) >= startOfToday();
}

function startOfToday() {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return today;
}

module.exports = { isOpen, startOfToday };
