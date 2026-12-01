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
