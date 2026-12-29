const jwt = require("jsonwebtoken");
const { collections } = require("../config/db");

// read "Authorization: Bearer <token>" sent from the client
// then load the latest user from the database (role and credits can change)
async function verifyToken(req, res, next) {
  const header = req.headers.authorization || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : null;
  if (!token) {
    return res.status(401).send({ message: "Unauthorized access" });
  }

  let decoded;
  try {
    decoded = jwt.verify(token, process.env.JWT_SECRET);
  } catch (error) {
    return res.status(401).send({ message: "Unauthorized access" });
  }

  const user = await collections.users.findOne({ email: decoded.email });
  if (!user) {
    return res.status(401).send({ message: "Unauthorized access" });
  }

  req.user = user;
  next();
}

module.exports = verifyToken;
