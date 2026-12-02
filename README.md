# Kokareko MVP v2

A mobile-first Progressive Web App prototype with a live headline feed powered by a Netlify Function that reads Google News RSS category feeds. It displays headlines, RSS excerpts where available, publisher attribution, and links to the original story. It does not republish full articles.

## Run locally

This project needs the Netlify Functions runtime for the live feed:

1. Install Node.js and the Netlify CLI.
2. From this folder run `npx netlify dev`.
3. Open the local URL shown by Netlify.

A plain static file server will display the app shell, but `/.netlify/functions/news` will not work without the function runtime.

## Deploy free on Netlify

1. Create a GitHub repository and upload the contents of this folder.
2. Import the repository into Netlify.
3. Build command: leave blank. Publish directory: `.`
4. Netlify detects `netlify/functions` from `netlify.toml`.
5. Deploy. The feed endpoint will be `https://YOUR-SITE.netlify.app/.netlify/functions/news?category=For%20You`.

## Current limitations

- Headlines and descriptions come from Google News RSS. Full articles remain on publisher websites.
- The app does not currently generate AI summaries; when an RSS description is absent it asks the reader to open the publisher's story rather than inventing a summary.
- The rooster alert is a browser-generated sound preview and a test notification. Remote breaking-news push and scheduled notifications while the app is closed require a push service, server-side subscription storage, and VAPID credentials.
- No user accounts, analytics, moderation console, or native iOS/Android packages yet.

## Important before public launch

Review publisher feed terms and attribution requirements, add privacy/terms pages, test all feed categories, and complete security/accessibility checks. Store submission requires developer accounts and their registration fees.


## Optional AI article summaries

Kokareko can generate short article-grounded summaries for the first stories in each category when a Gemini API key is configured:

1. Create an API key in Google AI Studio: https://aistudio.google.com/app/apikey
2. In Netlify, open the Kokareko project → Environment variables.
3. Add `GEMINI_API_KEY` with the key as its value.
4. Trigger a new deploy so the function receives the variable.

The key must remain in Netlify environment variables; never commit it to GitHub or place it in frontend code. This integration uses Gemini URL Context to read public publisher pages and only writes a summary when the URL retrieval metadata indicates success. Paywalled, blocked, or unavailable articles will continue to use publisher RSS excerpts where available, or display a notice that no reliable summary is available. The free Gemini tier has usage limits and its pricing page states that free-tier submitted content may be used to improve Google products; review Google's current terms before using it for a public commercial service.


## Deploy on Cloudflare Pages (recommended migration path)

The repository now includes a Cloudflare Pages Function at `functions/api/news.js`, served at `/api/news`. The frontend calls this route first and retains the Netlify Function route as a temporary fallback.

1. In Cloudflare, open **Workers & Pages** and choose **Create application** → **Pages** → **Connect to Git**.
2. Connect GitHub and select `kokareko/kokareko`.
3. Use production branch `main`, root directory blank, build command `exit 0`, and build output directory `.`.
4. Deploy the project. Pages Functions are discovered from the top-level `functions/` folder; do not upload only the static files or use dashboard Direct Upload.
5. In the Pages project, open **Settings → Variables and Secrets** and add an encrypted secret named `GEMINI_API_KEY` for Production (and Preview if you want preview deployments to use summaries).
6. Trigger a new deployment after adding the secret.

Keep the existing Netlify project and custom domain unchanged until the Pages deployment, category feeds, images, and summaries have been tested. Do not add the Gemini key to GitHub. The current frontend requests `/api/news` first and uses `/.netlify/functions/news` only as a temporary fallback.


## News discovery provider

Kokareko's Cloudflare Pages API uses the GDELT DOC 2.0 API for article discovery instead of Google News RSS. Google News RSS returned HTTP 503 from the Cloudflare function runtime in this deployment, so the application now requests publisher article metadata through GDELT's public DOC API.

GDELT's published terms permit academic, commercial, and government use without fee, provided use/redistribution includes citation and a link to the GDELT Project: https://www.gdeltproject.org/. Original publisher articles, headlines, excerpts, and photographs remain subject to each publisher's own copyright and reuse terms. Linking to a publisher does not itself grant image or article redistribution rights. Use only source material whose display/reuse is permitted, and obtain licences where required.

The feed uses the latest 7-day window and category-focused English-language queries. Article \`seendate\` is the time GDELT observed the article, not necessarily the publisher's original publication time. The app's relative timestamp should therefore be understood as an observed/updated time until a source publication timestamp is available.
