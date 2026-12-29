const express = require("express");
const cors = require("cors");
require("dotenv").config();

const { connectDB } = require("./config/db");
const authRoutes = require("./routes/auth");
const campaignRoutes = require("./routes/campaigns");
const contributionRoutes = require("./routes/contributions");
const creatorRoutes = require("./routes/creator");
const paymentRoutes = require("./routes/payments");
const notificationRoutes = require("./routes/notifications");
const reportRoutes = require("./routes/reports");
const adminRoutes = require("./routes/admin");

const app = express();
const port = process.env.PORT || 5000;

// middleware
app.use(
  cors({
    origin: [process.env.CLIENT_URL, "http://localhost:3000"].filter(Boolean),
  })
);
app.use(express.json());

// make sure MongoDB is connected before every request
app.use(async (req, res, next) => {
  try {
    await connectDB();
    next();
  } catch (error) {
    console.error("MongoDB connection error:", error.message);
    res.status(500).send({ message: "Database connection failed" });
  }
});

app.get("/", (req, res) => {
  res.send({ message: "Ekota server is running" });
});

// routes
app.use(authRoutes);
app.use(campaignRoutes);
app.use(contributionRoutes);
app.use(creatorRoutes);
app.use(paymentRoutes);
app.use(notificationRoutes);
app.use(reportRoutes);
app.use(adminRoutes);

// unknown routes
app.use((req, res) => {
  res.status(404).send({ message: "Route not found" });
});

// error handler - express 5 sends async errors here
app.use((err, req, res, next) => {
  console.error(err);
  res.status(err.status || 500).send({ message: err.message || "Something went wrong" });
});

// run locally (Vercel uses the exported app)
if (!process.env.VERCEL) {
  app.listen(port, () => {
    console.log(`Ekota server is running on port ${port}`);
  });
}

module.exports = app;
