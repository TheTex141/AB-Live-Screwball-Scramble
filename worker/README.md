# vMix feed Worker (Cloudflare)

Firebase always returns columns in alphabetical order. This Worker gives vMix the feed with exact column names in the controller's order: `LB_Position`, `LB_BestTime`, `LB_Name`, then the current-player columns.

- **vMix URL:** `https://ablive-scramble-feed.rexbloch.workers.dev/output.json`
- **Updating:** open the Worker in Cloudflare, choose **Edit code**, paste in `feed-worker.js`, and press **Deploy**. It has no settings or secrets.
