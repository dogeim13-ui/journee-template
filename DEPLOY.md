# Deploying `journee-template` (the empty / "product" build)

This folder is a **clean, shareable copy of the Journee app** — blank profile, one generic
"Weekend in Lisbon" sample trip, no secrets, no git history from your personal build. It's the
"product" front door from your two-versions plan: hand anyone this URL with **zero personal data**.

It's a **no-build static PWA**, deployed exactly like `atlas` — Cloudflare connected to a GitHub
repo, no build step.

## One-time setup (~5 min · needs your GitHub + Cloudflare login)

1. **Create a new, empty GitHub repo** — e.g. `journee-template` under your `dogeim13-ui` account
   (no README/.gitignore — this folder already has them).
2. **Push this folder** (it's already a local git repo with an initial commit):
   ```bash
   cd journee-template
   git remote add origin https://github.com/dogeim13-ui/journee-template.git
   git push -u origin main
   ```
3. **Connect Cloudflare:** dashboard → **Workers & Pages → Create → Pages → Connect to Git** →
   pick the new repo. **Build command: _none_. Output directory: `/` (root).** Deploy.
   *(This mirrors how `atlas` is wired — a static PWA served straight from the repo root.)*
4. You'll get a `*.pages.dev` URL. Add a custom domain later if you want one.

## Keeping it in sync

You chose **separate folders** (not the single-repo build-flag in `two-versions.md`), so this
template is a **snapshot**. When you ship features in `atlas`, copy the changed app files here and
re-push to keep the demo current. *(If the drift gets annoying, the build-flag approach in one repo
removes it — but that means editing `atlas`, which we're keeping untouched for now.)*

## What's already clean

- `data/trips.js` → blank profile + one generic sample trip.
- No `agent/` (Firebase secrets), no `.git` from the personal build, no business docs.
- Verified: zero "Dylan" / "Zak" anywhere; NZ cities removed from the coordinate table.
