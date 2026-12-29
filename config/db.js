const { MongoClient, ServerApiVersion } = require("mongodb");

const client = new MongoClient(process.env.MONGODB_URI, {
  serverApi: {
    version: ServerApiVersion.v1,
    strict: false,
    deprecationErrors: true,
  },
});

const db = client.db(process.env.DB_NAME || "ekota");

// all collections used by the app
const collections = {
  users: db.collection("users"),
  campaigns: db.collection("campaigns"),
  contributions: db.collection("contributions"),
  withdrawals: db.collection("withdrawals"),
  payments: db.collection("payments"),
  notifications: db.collection("notifications"),
  reports: db.collection("reports"),
};

// connect before using the database
// calling connect again re-opens a closed connection (useful on serverless)
async function connectDB() {
  await client.connect();
}

module.exports = { client, db, collections, connectDB };
