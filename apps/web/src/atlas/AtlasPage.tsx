import { lazy, Suspense, useMemo, useState } from "react";
import {
  atlasDoves, atlasPlaces, atlasRoute, dovePath, findAtlasDove, findAtlasPlace,
  placePath, ritualPath, type AtlasMedia, type AtlasPlace,
} from "../../../../packages/codex-map/src/atlas";
import SiteLayout from "../site/SiteLayout";
const AtlasMap = lazy(() => import("./AtlasMap"));
import "./atlas.css";

type Filter = "all" | "doves" | "compositions" | "recordings";
const filters: { id: Filter; label: string }[] = [
  { id: "all", label: "All places" },
  { id: "doves", label: "Atlas doves" },
  { id: "compositions", label: "Compositions" },
  { id: "recordings", label: "Field recordings" },
];

function MediaList({ title, items }: { title: string; items: readonly AtlasMedia[] }) {
  return (
    <section className="tp-atlas-section">
      <h2>{title}</h2>
      {items.length === 0 ? <p className="tp-atlas-muted">Nothing published here yet.</p> : (
        <ul className="tp-atlas-list">
          {items.map(item => <li key={item.id}><a href={item.href}>{item.title}</a><span>{item.creator}</span></li>)}
        </ul>
      )}
    </section>
  );
}

function PlacePage({ place, doveId }: { place: AtlasPlace; doveId?: string }) {
  const doves = atlasDoves.filter(dove => dove.placeId === place.id && dove.status === "placed");
  return (
    <SiteLayout title={place.name} description={place.description} compact>
      <div className="tp-atlas-content">
        <a href="/map" className="tp-atlas-back">← Resonance Atlas</a>
        {doveId && <p className="tp-atlas-muted">Atlas dove · {doveId}</p>}
        <section className="tp-atlas-section">
          <h2>Listen to this place</h2>
          <p>Take a moment to listen to your surroundings before opening the instrument.</p>
          <a className="tp-site-primary" href={ritualPath(place.id)}>Begin tuning ritual</a>
          <p className="tp-atlas-muted">Sky Mode will use this place's coordinates for this visit.</p>
        </section>
        <MediaList title="Compositions" items={place.compositions} />
        <MediaList title="Field recordings" items={place.recordings} />
        {doves.length > 0 && <section className="tp-atlas-section">
          <h2>Atlas doves</h2>
          <ul className="tp-atlas-list">{doves.map(dove => <li key={dove.id}><a href={dovePath(dove.id)}>{dove.id}</a></li>)}</ul>
        </section>}
      </div>
    </SiteLayout>
  );
}

function MissingPage({ retired }: { retired?: boolean }) {
  return (
    <SiteLayout compact title={retired ? "Dove retired" : "Listening place unavailable"} description={retired ? "This physical marker is no longer active." : "This identifier has no published location yet."}>
      <div className="tp-atlas-content tp-atlas-section">
        <p>The tuning ritual is still open to everyone.</p>
        <div className="tp-site-actions"><a className="tp-site-primary" href="/sky">Begin tuning ritual</a><a className="tp-site-secondary" href="/map">Explore the Atlas</a></div>
      </div>
    </SiteLayout>
  );
}

function MapPage() {
  const [filter, setFilter] = useState<Filter>("all");
  const visible = useMemo(() => atlasPlaces.filter(place => filter === "all" ||
    (filter === "doves" && atlasDoves.some(dove => dove.placeId === place.id && dove.status === "placed")) ||
    (filter === "compositions" && place.compositions.length > 0) ||
    (filter === "recordings" && place.recordings.length > 0)), [filter]);
  return (
    <SiteLayout compact title="Resonance Atlas" description="Explore places through their sounds, compositions and the Atlas doves that invite us to listen.">
      <div className="tp-atlas-content">
        <div className="tp-atlas-filters" role="group" aria-label="Filter listening places">
          {filters.map(item => <button key={item.id} type="button" aria-pressed={filter === item.id} onClick={() => setFilter(item.id)}>{item.label}</button>)}
        </div>
        <Suspense fallback={<p role="status">Loading basemap…</p>}><AtlasMap places={visible} /></Suspense>
        <section className="tp-atlas-section" aria-live="polite">
          <h2>Listening places <span className="tp-atlas-muted">· {visible.length}</span></h2>
          {visible.length === 0 ? <p>{atlasPlaces.length === 0 ? "No listening places have been published yet. The Atlas will grow with real field recordings, compositions and authorized dove placements." : "No published places match this filter."}</p> :
            <ul className="tp-atlas-list">{visible.map(place => <li key={place.id}><a href={placePath(place.id)}>{place.name}</a><span>{place.description}</span></li>)}</ul>}
        </section>
        <section className="tp-atlas-section tp-atlas-invitation">
          <img src="/assets/logo/technopeace-dove.svg" alt="" width="54" height="54" />
          <div><h2>Found a dove?</h2><p>Scan its QR code to open its permanent listening page. You can also tune to where you are right now.</p><a className="tp-site-primary" href="/sky">Begin tuning ritual</a></div>
        </section>
      </div>
    </SiteLayout>
  );
}

export default function AtlasPage({ path }: { path: string }) {
  const route = atlasRoute(path);
  if (route?.kind === "map") return <MapPage />;
  if (route?.kind === "place") {
    const place = findAtlasPlace(route.id);
    return place ? <PlacePage place={place} /> : <MissingPage />;
  }
  if (route?.kind === "dove") {
    const dove = findAtlasDove(route.id);
    if (dove?.status === "retired") return <MissingPage retired />;
    const place = dove && findAtlasPlace(dove.placeId);
    return place && dove ? <PlacePage place={place} doveId={dove.id} /> : <MissingPage />;
  }
  return <MissingPage />;
}
