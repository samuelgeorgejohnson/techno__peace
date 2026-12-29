import { lazy, Suspense } from "react";
import { FieldLabsPage, ArtistStatementPage, SiteHomePage, FieldRecordingsPage, ChaosPage } from "../site/ProjectPages";
const AtlasPage = lazy(()=>import("../site/atlas/AtlasPages").then(m=>({default:m.AtlasPage})));
const AtlasMarkerPage = lazy(()=>import("../site/atlas/AtlasPages").then(m=>({default:m.AtlasMarkerPage})));
const AtlasPlacePage = lazy(()=>import("../site/atlas/AtlasPages").then(m=>({default:m.AtlasPlacePage})));
import InstrumentApp from "../instrument/InstrumentApp";
import {
  AboutPage,
  ContactPage,
  MissionPage,
} from "../site/pages";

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

  if (path === "/app/chaos") return <ChaosPage />;
  if (path === "/atlas") return <Suspense fallback={<p>Loading Atlas…</p>}><AtlasPage/></Suspense>;
  const atlasMatch=path.match(/^\/atlas\/p\/([a-z0-9-]+)$/);
  if(atlasMatch)return <Suspense fallback={<p>Loading place…</p>}><AtlasPlacePage id={atlasMatch[1]}/></Suspense>;
  const markerMatch=path.match(/^\/d\/([a-z0-9-]+)$/);
  if(markerMatch)return <Suspense fallback={<p>Loading marker…</p>}><AtlasMarkerPage id={markerMatch[1]}/></Suspense>;
  if(path.startsWith("/atlas/p/")||path.startsWith("/d/"))return <Suspense fallback={<p>Loading place…</p>}><AtlasPlacePage id="unpublished"/></Suspense>;
  if (path === "/field-labs") return <FieldLabsPage/>;
  if (path === "/artist-statement") return <ArtistStatementPage/>;
  if (path === "/about") return <AboutPage />;
  if (path === "/mission") return <MissionPage />;
  if (path === "/field-recordings") return <FieldRecordingsPage />;
  if (path === "/contact") return <ContactPage />;

  return <SiteHomePage />;
}