# Ekota Server

REST API for **Ekota**, a community crowdfunding platform where creators raise credits for their projects and supporters back the campaigns they believe in.

- **Live API:** https://ph-assignment-11-server-two.vercel.app
- **Live site:** https://ph-assignment-11-client.vercel.app
- **Client repository:** https://github.com/SarafatAlamIrfan/PH-Assignment-11-Client

## Tech stack

Node.js, Express 5, MongoDB (native driver), JSON Web Token, bcryptjs, Google Auth Library, Stripe

## Features

- Email and password registration with email format and password strength checks
- Google sign in by verifying the Google ID token on the server
- Signup credits given exactly once: 50 for supporters, 20 for creators
- JWT access token sent as a Bearer token and checked by `verifyToken`
- Role based middleware for supporter, creator and admin routes
- Campaigns are saved as pending and only shown to supporters after admin approval
- Explore endpoint built with a MongoDB aggregation pipeline: search, category `$in` filter, goal range, ending soon, sorting and pagination
- Contributions take credits from the supporter at once; approving adds them to the campaign, rejecting refunds them
- Deleting a campaign refunds every supporter automatically
- Creator withdrawals at 20 credits = $1, from a minimum of 200 raised credits
- Stripe Checkout for credit packages (100, 300, 800 and 1500 credits), saved once per transaction
- Notifications for contributions, approvals, rejections, campaign reviews and paid withdrawals
- Report system for suspicious campaigns with suspend, delete or dismiss actions for admins
- Admin statistics: supporters, creators, total credits and payments processed

## Main endpoints

| Method | Endpoint | Access |
| --- | --- | --- |
| POST | `/auth/register`, `/auth/login`, `/auth/google` | Public |
| GET / PATCH | `/auth/me` | Logged in |
| GET | `/campaigns`, `/campaigns/top`, `/campaigns/impact`, `/campaigns/categories`, `/campaigns/:id` | Public |
| GET / POST / PATCH / DELETE | `/campaigns/mine`, `/campaigns`, `/campaigns/:id` | Creator |
| POST / GET | `/contributions`, `/contributions/mine`, `/supporter/stats` | Supporter |
| GET / PATCH | `/creator/contributions`, `/contributions/:id/status` | Creator |
| GET / POST | `/creator/stats`, `/creator/earnings`, `/withdrawals`, `/withdrawals/mine` | Creator |
| GET / POST | `/payments/packages`, `/payments/checkout`, `/payments/confirm`, `/payments/mine` | Supporter |
| GET / PATCH | `/notifications`, `/notifications/read-all` | Logged in |
| POST | `/reports` | Supporter |
| GET / PATCH / DELETE | `/admin/*` | Admin |

## Run locally

```bash
npm install
cp .env.example .env   # then fill in the values
npm run dev
```

Environment variables: `MONGODB_URI`, `DB_NAME`, `JWT_SECRET`, `CLIENT_URL`, `GOOGLE_CLIENT_ID`, `STRIPE_SECRET_KEY`, `ADMIN_EMAIL`.
