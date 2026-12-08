# Nikal Admin (web panel)

Browser admin panel for Nikal: dashboard, KYC review, driver documents
(licence, RC, insurance), users, rides, bookings, reports and payouts. It
talks to the same backend as the app (`/admin/*` routes) and only lets in
users with `isAdmin: true`.

## Run locally

```sh
npm install
npm run dev          # http://localhost:19006
```

Point it at another backend with `VITE_API_URL=http://localhost:4000 npm run dev`
(default: https://nikal-lapx.onrender.com).

## Deploy (Render static site)

- Root directory: `admin`
- Build command: `npm install && npm run build`
- Publish directory: `dist`

Routing uses `#/…` URLs, so no rewrite rules are needed.

After the first deploy, add the site's domain (e.g. `nikal-admin.onrender.com`)
in Firebase Console → Authentication → Settings → **Authorized domains**, or
Google / phone login will fail with `auth/unauthorized-domain`.
