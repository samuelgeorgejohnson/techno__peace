# TechnoPeace integration review — December 2026

## Review scope
- Homepage: preserve the illustrated field/rings/person, remove the extra landing-page card section, and connect navigation to Atlas, Field Labs and artist statement.
- Tuning ritual: short skippable introduction, serialized AudioContext starts, retry on failed resume, same pitch derivation and existing Sky/Chaos controls.
- Meter: per-bus analyser reads actual post-fader relative RMS activity, zero for quiet/inactive channels; humidity/Sun/Moon are modulation controls rather than standalone audio buses. Geological source data is reported magnitude/count/distance, not a percent. Procedural thunder/lightning are silent between events; not direct lightning sensing.
- Sun/Moon: Astronomy Engine computes apparent altitude/azimuth and moon illumination from UTC + selected location; shared panorama projection, no body below the horizon. The visual design is not a directional camera or precise lunar image.
- Atlas: Henry Hudson Park public water trail access coordinate (source links in catalog); a newly authored coordinate-tuned 28-second procedural sound study, not an actual field recording or measured resonance. The physical dove ID hhp-001 is reserved, not installed. Existing Leaflet picker remains; lazy MapLibre public map uses attributed OpenStreetMap raster tiles for review, subject to production traffic/license/provider review.
- Field Labs journal and artist statement are drafts based on project history; no original recording was found or published. User should review factual details and wording.
- Chaos mixer: opening Mixer in Chaos selects a dedicated bank of vertical faders (kick, bass, hi-hat, noise texture, place tones, rhythm master). Kick/bass and hat/hiss have independent buses and actual post-fader activity meters. Rhythm master attenuates all four rhythmic layers, including a held rhythm in Sky. Place tones trim applies in Chaos only; existing environmental faders and tuning remain available. All new faders start at unity and range from mute to original gain, without extra boost. Hardware listening and touch tests still required.
- Chaos generation: pure mapping in experimental/chaosEnvironment.ts. Default false, no call from current instrument or audible graph, no public controls.
- Offline: extracted shared tuning and portable snapshot contract; no persistent GPS history, no offline service worker or hardware build activated.
- Historical archive: timezone-aware six-window planning and source checksum-based manifest ID. No ingestion of invented historical data; no render worker scheduled or API for paid/long renders.
- Transport: no verified rail/vessel feed; disabled channels show zero. Aircraft and road audio gated on real provider payload, transport status, and trim. Traffic now sparse and based on provider proxy; Chaos rhythm is independently mixed. Current branch does not configure external live API origin.

## Environment and deployment
- Keep existing web on Vercel. For a separate FastAPI deployment set public VITE_SIGNALS_API_ORIGIN to the validated URL; set TECHNOPEACE_WEB_ORIGINS on the server to the exact approved origins. Keep service keys server-side. Default same-origin route returns unavailable rather than interpreting HTML as JSON; no production backend or DNS configuration changed.
- Future rail: evaluate agency GTFS-Realtime feeds with geographic overlap, coverage, attribution, limits and credentials; do not turn schedules into real movement.
- Future vessels: evaluate authorized AIS coverage and permitted aggregate use; keep silent when inland or not verified.
- Private Desk/CRM/Cyberdeck: no confidential app, contacts, draft locations or user data in the public Git repository. Migrate privately after source/app/database/auth inventory, owner approval, backup and tested server-side auth. Existing sites remain intact. Public curated Field Labs only; Piano Live remains independent until verified integration.
- Release checklist: build and all tests, direct URL and mobile viewport, actual user-gesture audio on iPad/iPhone, test full pitch transitions and mixer mute levels, provider availability and privacy, verify render study preview, confirm physical site/recording permission, approve artist statement, check production Vercel alias and rollback. No production merge until review and live browser/device verification.

## Verification (review branch)
- All upstream 90 blobs matched baseline c629c352.
- Baseline 15 Node tests; with this branch, 23 Node tests and two archive-planner tests, including Chaos fader math and graph routing.
- npm build passes; MapLibre chunk is large but lazy loaded only for Atlas.
- Python syntax checked. Local Chromium executable unavailable; browser/device, live feeds and preview deployment require follow-up. Test fixtures are not evidence of real provider operation or hardware audio.
