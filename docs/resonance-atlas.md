# Resonance Atlas — initial public infrastructure

## Architecture

Keep the existing Vite/React web app and npm workspace monorepo. The existing
Leaflet location picker remains unchanged; MapLibre GL JS 5 is lazy-loaded
only for Atlas routes. Vercel's existing SPA rewrite supports direct links.

- `/map` — browsable public map and accessible list, with filters for placed
  doves, compositions, and field recordings.
- `/map/place/<id>` — stable location page for an approved place.
- `/dove/<id>` — permanent QR destination, linked to a place by a separate
  identifier. Unknown/retired identifiers have an explicit unavailable page
  and still offer the general ritual.
- `/sky?atlasPlace=<id>` — existing Sky Mode, using the published place location
  for this page visit. Does not overwrite saved manual coordinates.
- Existing routes, instrument and audio engine unchanged otherwise.

The default map viewport is the Hudson Valley; it represents no observation.
The basemap uses OpenFreeMap Liberty (automatic attribution); override with
`VITE_ATLAS_MAP_STYLE_URL` before building. This is a public client-side URL,
not a place for secret keys. Provider docs: https://openfreemap.org/quick_start/
The free public tile endpoint has no SLA. Verify provider terms and performance
before expanding deployment. A basemap outage does not remove the directory.

## Publishing data

The curated public catalog is `packages/codex-map/src/atlas.ts`. It is empty
on purpose. Do not store drafts, private coordinates, unpublished personal
info, unlicensed audio or unapproved placements in this public repository.

1. Confirm a location's public coordinates, timezone, title and description.
2. Add a stable URL-safe ID to atlasPlaces; never rename it.
3. Add only rights-cleared, published composition/recording links with credit.
4. If a physical marker is authorized and installed, assign a unique durable
   lowercase identifier (e.g. a zero-padded serial format). Add it to atlasDoves
   with status placed. Keep the ID forever; mark retired rather than reusing it.
5. After production deployment and direct-link testing, create an actual QR
   from `https://technopeace.org/dove/<id>` and test on a physical phone.
   Do not print a production QR for an unregistered identifier.

No database or authentication is required for this read-only MVP. A future
private editing service should use authenticated writes, review/publish states,
durable IDs and rights-cleared object storage. Do not place credentials in Vite
environment variables. A future forecast should separate measured acoustics,
scheduled events and subjective reports, with timestamp and confidence.
Calendar integration must be opt-in and private by default.

## Review

`npm install`, `npm run build`, `node --test packages/codex-map/tests/atlas.test.mjs`
(Node 22.18+ or Node 24). Run `npm run dev` and open /map, /dove/unknown,
/map/place/unknown and /sky. Check iPad touch/portrait layout, direct refresh
and external map tile loading before production. Do not merge automatically.
