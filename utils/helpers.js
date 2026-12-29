const { ObjectId } = require("mongodb");
const jwt = require("jsonwebtoken");
const { collections } = require("../config/db");

// turn a string id into an ObjectId (null when the id is not valid)
function toObjectId(id) {
  return ObjectId.isValid(id) ? new ObjectId(id) : null;
}

// read page and limit from the query string
function getPagination(query, defaultLimit = 10) {
  const page = Math.max(parseInt(query.page) || 1, 1);
  const limit = Math.min(Math.max(parseInt(query.limit) || defaultLimit, 1), 50);
  return { page, limit, skip: (page - 1) * limit };
}

// escape special characters before using user text inside $regex
function escapeRegex(text = "") {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// sign the access token the client keeps in localStorage
function createToken(user) {
  return jwt.sign({ email: user.email, role: user.role }, process.env.JWT_SECRET, {
    expiresIn: "7d",
  });
}

// remove private fields before sending a user to the client
function publicUser(user) {
  if (!user) return null;
  const { password, ...rest } = user;
  return rest;
}

// save a notification for one user
async function notify(toEmail, message, actionRoute) {
  await collections.notifications.insertOne({
    message,
    toEmail,
    actionRoute,
    time: new Date(),
    read: false,
  });
}

module.exports = { toObjectId, getPagination, escapeRegex, createToken, publicUser, notify };
