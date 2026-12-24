import { lazy, Suspense } from "react";
import { atlasRoute } from "../../../../packages/codex-map/src/atlas";
import InstrumentApp from "../instrument/InstrumentApp";
import {
  AboutPage,
  ChaosPlaceholderPage,
  ContactPage,
  FieldRecordingsPage,
  MissionPage,
  SiteHomePage,
} from "../site/pages";

const AtlasPage = lazy(() => import("../atlas/AtlasPage"));

const normalizePath = (path: string) => path.replace(/\/+$/, "") || "/";

export function resolveRoute(pathname: string) {
  const path = normalizePath(pathname);

  if (
    path === "/app" ||
    path === "/app/sky" ||
    path === "/sky" ||
    path === "/instrument"
  ) {
    return <InstrumentApp />;
  }

  if (atlasRoute(path)) return <Suspense fallback={<main role="status" style={{ padding: 24 }}>Opening Resonance Atlas…</main>}><AtlasPage path={path} /></Suspense>;

  if (path === "/app/chaos") return <ChaosPlaceholderPage />;
  if (path === "/about") return <AboutPage />;
  if (path === "/mission") return <MissionPage />;
  if (path === "/field-recordings") return <FieldRecordingsPage />;
  if (path === "/contact") return <ContactPage />;

  return <SiteHomePage />;
}
