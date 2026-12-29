const express = require("express");
const { collections } = require("../config/db");
const verifyToken = require("../middleware/verifyToken");
const { toObjectId } = require("../utils/helpers");

const router = express.Router();
const { notifications } = collections;

// notifications for the logged-in user, newest first
router.get("/notifications", verifyToken, async (req, res) => {
  const query = { toEmail: req.user.email };
  const [list, unread] = await Promise.all([
    notifications.find(query).sort({ time: -1 }).limit(30).toArray(),
    notifications.countDocuments({ ...query, read: false }),
  ]);
  res.send({ notifications: list, unread });
});

// mark everything as read (when the pop-up opens)
router.patch("/notifications/read-all", verifyToken, async (req, res) => {
  await notifications.updateMany(
    { toEmail: req.user.email, read: false },
    { $set: { read: true } }
  );
  res.send({ success: true });
});

// remove one notification
router.delete("/notifications/:id", verifyToken, async (req, res) => {
  const _id = toObjectId(req.params.id);
  if (!_id) return res.status(404).send({ message: "Notification not found" });
  await notifications.deleteOne({ _id, toEmail: req.user.email });
  res.send({ success: true });
});

module.exports = router;
