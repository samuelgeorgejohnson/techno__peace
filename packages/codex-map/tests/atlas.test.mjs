import { test } from "node:test";
import assert from "node:assert/strict";
import { atlasRoute, atlasPlaces, atlasDoves, placePath, dovePath, ritualPath, findAtlasPlace, findAtlasDove } from "../src/atlas.ts";

test("atlas routes are distinct from instrument and other site routes", () => {
  assert.deepEqual(atlasRoute("/map"), {kind:"map"});
  assert.deepEqual(atlasRoute(placePath("test-only")), {kind:"place", id:"test-only"});
  assert.deepEqual(atlasRoute(dovePath("0001")), {kind:"dove", id:"0001"});
  for (const path of ["/sky", "/instrument", "/app/chaos", "/about", "/field-recordings", "/"]) assert.equal(atlasRoute(path), null);
  assert.deepEqual(atlasRoute("/dove/%2F"), {kind:"dove", id:""});
  assert.equal(ritualPath("test-only"), "/sky?atlasPlace=test-only");
});
test("catalog IDs and links are valid, unique, and refer to published records", () => {
  const ids = /^[a-z0-9][a-z0-9-]{0,79}$/;
  assert.equal(findAtlasPlace("unknown-test-only"), undefined);
  assert.equal(findAtlasDove("unknown-test-only"), undefined);
  assert.equal(new Set(atlasPlaces.map(p=>p.id)).size, atlasPlaces.length);
  assert.equal(new Set(atlasDoves.map(p=>p.id)).size, atlasDoves.length);
  for (const p of atlasPlaces) {
    assert.match(p.id, ids);
    assert.ok(p.name.trim() && p.description.trim());
    assert.ok(Number.isFinite(p.lat) && Math.abs(p.lat)<=85 && Number.isFinite(p.lon) && Math.abs(p.lon)<=180);
    assert.doesNotThrow(()=>new Intl.DateTimeFormat("en",{timeZone:p.timezone}));
    for (const items of [p.compositions, p.recordings]) {
      assert.equal(new Set(items.map(m=>m.id)).size, items.length);
      for (const m of items) {
        assert.ok(m.title.trim() && m.creator.trim());
        assert.match(m.href,/^(https:\/\/[^/]|\/(?![\/\\]))/);
      }
    }
  }
  for (const d of atlasDoves) {
    assert.match(d.id, ids);
    assert.ok(findAtlasPlace(d.placeId));
    assert.ok(["placed","retired"].includes(d.status));
  }
});
