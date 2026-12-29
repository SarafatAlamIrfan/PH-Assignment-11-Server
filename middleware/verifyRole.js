// allow only the given roles, use after verifyToken
function verifyRole(...roles) {
  return (req, res, next) => {
    if (!req.user || !roles.includes(req.user.role)) {
      return res.status(403).send({ message: "Forbidden access" });
    }
    next();
  };
}

const verifySupporter = verifyRole("supporter");
const verifyCreator = verifyRole("creator");
const verifyAdmin = verifyRole("admin");

module.exports = { verifyRole, verifySupporter, verifyCreator, verifyAdmin };
