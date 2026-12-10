# jiashu-zhu.github.io

The visitor globe reads the total and country breakdown published with the homepage. To refresh them, make a GoatCounter token with the **Read statistics** permission available as `GOATCOUNTER_TOKEN` and run `python3 scripts/refresh-visitor-snapshot.py`. The script reads the `/` path from the `jiashu-zhu` GoatCounter account. For page views that include reloads, turn off **Sessions** under **Settings → Data collection** and keep country collection enabled.

`assets/visitors/legacy.json` holds the final total and country counts from the previous provider. Keep that file fixed. Its `asOf` timestamp supplies the first UTC date for the new account. The script adds the two sets of counts and updates `index.html` and `assets/visitors/snapshot.json` when the total or country breakdown changes. Publish both updated files together.
