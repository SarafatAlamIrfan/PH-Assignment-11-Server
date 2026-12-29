// credits every new user gets once, on registration
const SIGNUP_CREDITS = {
  supporter: 50,
  creator: 20,
  admin: 0,
};

// supporters buy credits: 10 credits = 1 dollar (packages below)
const CREDIT_PACKAGES = [
  { id: "starter", credits: 100, price: 10 },
  { id: "builder", credits: 300, price: 25 },
  { id: "champion", credits: 800, price: 60 },
  { id: "patron", credits: 1500, price: 110 },
];

// creators withdraw 1 dollar for every 20 credits raised
const CREDITS_PER_DOLLAR = 20;
const MIN_WITHDRAW_CREDITS = 200;

const CATEGORIES = [
  "Technology",
  "Health",
  "Education",
  "Community",
  "Environment",
  "Art",
  "Food",
  "Emergency",
];

const ROLES = ["supporter", "creator", "admin"];

module.exports = {
  SIGNUP_CREDITS,
  CREDIT_PACKAGES,
  CREDITS_PER_DOLLAR,
  MIN_WITHDRAW_CREDITS,
  CATEGORIES,
  ROLES,
};
