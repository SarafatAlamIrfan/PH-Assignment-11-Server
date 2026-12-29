const express = require("express");
const bcrypt = require("bcryptjs");
const { OAuth2Client } = require("google-auth-library");
const { collections } = require("../config/db");
const verifyToken = require("../middleware/verifyToken");
const { SIGNUP_CREDITS } = require("../utils/constants");
const { createToken, publicUser } = require("../utils/helpers");

const router = express.Router();
const { users } = collections;
const googleClient = new OAuth2Client();

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// at least 6 characters with one uppercase and one lowercase letter
function isStrongPassword(password = "") {
  return password.length >= 6 && /[A-Z]/.test(password) && /[a-z]/.test(password);
}

// only supporter and creator can be picked at registration
// the email in ADMIN_EMAIL becomes the first admin
function pickRole(email, role) {
  if (process.env.ADMIN_EMAIL && email === process.env.ADMIN_EMAIL.toLowerCase()) {
    return "admin";
  }
  return role === "creator" ? "creator" : "supporter";
}

// build a new user document - credits are given only here, once
function newUser({ name, email, photo, role, password, provider }) {
  return {
    name: name.trim(),
    email,
    photo: photo || "",
    role,
    credits: SIGNUP_CREDITS[role],
    raised_credits: 0,
    password: password || null,
    provider,
    created_at: new Date(),
  };
}

// register with name, email, photo url and password
router.post("/auth/register", async (req, res) => {
  const { name, photo, password, role } = req.body;
  const email = (req.body.email || "").trim().toLowerCase();

  if (!name || !name.trim()) {
    return res.status(400).send({ message: "Name is required" });
  }
  if (!EMAIL_PATTERN.test(email)) {
    return res.status(400).send({ message: "Please enter a valid email" });
  }
  if (!isStrongPassword(password)) {
    return res.status(400).send({
      message: "Password needs 6+ characters with an uppercase and a lowercase letter",
    });
  }

  const exists = await users.findOne({ email });
  if (exists) {
    return res.status(409).send({ message: "An account with this email already exists" });
  }

  const user = newUser({
    name,
    email,
    photo,
    role: pickRole(email, role),
    password: await bcrypt.hash(password, 10),
    provider: "password",
  });
  const result = await users.insertOne(user);
  user._id = result.insertedId;

  res.status(201).send({ token: createToken(user), user: publicUser(user) });
});

// login with email and password
router.post("/auth/login", async (req, res) => {
  const email = (req.body.email || "").trim().toLowerCase();
  const { password } = req.body;

  const user = await users.findOne({ email });
  if (!user || !user.password) {
    return res.status(401).send({ message: "No account found with this email" });
  }

  const match = await bcrypt.compare(password || "", user.password);
  if (!match) {
    return res.status(401).send({ message: "Incorrect password" });
  }

  res.send({ token: createToken(user), user: publicUser(user) });
});

// Google sign in - the client sends the Google ID token
// a new Google user is created once with the role they picked (supporter by default)
router.post("/auth/google", async (req, res) => {
  const { credential, role } = req.body;
  if (!credential) {
    return res.status(400).send({ message: "Google credential is missing" });
  }

  let payload;
  try {
    const ticket = await googleClient.verifyIdToken({
      idToken: credential,
      audience: process.env.GOOGLE_CLIENT_ID,
    });
    payload = ticket.getPayload();
  } catch (error) {
    return res.status(401).send({ message: "Google sign in failed" });
  }

  const email = payload.email.toLowerCase();
  let user = await users.findOne({ email });
  let isNew = false;

  if (!user) {
    user = newUser({
      name: payload.name || email.split("@")[0],
      email,
      photo: payload.picture,
      role: pickRole(email, role),
      provider: "google",
    });
    const result = await users.insertOne(user);
    user._id = result.insertedId;
    isNew = true;
  }

  res.send({ token: createToken(user), user: publicUser(user), isNew });
});

// current user (with fresh credits)
router.get("/auth/me", verifyToken, (req, res) => {
  res.send(publicUser(req.user));
});

// update own name and photo
router.patch("/auth/me", verifyToken, async (req, res) => {
  const { name, photo } = req.body;
  const update = {};
  if (name && name.trim()) update.name = name.trim();
  if (typeof photo === "string") update.photo = photo;

  await users.updateOne({ _id: req.user._id }, { $set: update });
  const user = await users.findOne({ _id: req.user._id });
  res.send(publicUser(user));
});

module.exports = router;
