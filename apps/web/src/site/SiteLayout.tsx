import type { CurrentWeatherSignalPayload } from "@technopeace/codex-data/types/SignalPayload";
import { WeatherScene } from "../components/WeatherScene";
import type { ReactNode } from "react";

type SiteLayoutProps = {
  title: string;
  subtitle?: string;
  description: string;
  children?: ReactNode;
  showHeroActions?: boolean;
  weather?: CurrentWeatherSignalPayload;
};

function NavLink({ href, label }: { href: string; label: string }) {
  return (
    <a className="tp-site-nav-link" href={href}>
      {label}
    </a>
  );
}

export default function SiteLayout({
  title,
  subtitle,
  description,
  children,
  showHeroActions = false,
  weather,
}: SiteLayoutProps) {
  return (
    <main className={weather ? "tp-site-home tp-landing" : "tp-site-home"}>
      <section className="tp-site-hero-stage">
        {weather ? <WeatherScene weather={weather} home /> : <>
          <div className="tp-site-hero-bg" aria-hidden="true" />
          <div className="tp-site-atmosphere" aria-hidden="true" />
        </>}
        <header className="tp-site-nav-shell">
          <a className="tp-site-logo-wrap" href="/" aria-label="TechnoPeace home">
            <img src="/assets/logo/technopeace-dove.svg" className="tp-site-logo" alt="" />
          </a>
          <nav className="tp-site-nav" aria-label="Primary">
            <NavLink href="/sky" label="Instrument" />
            <NavLink href="/atlas" label="Atlas" />
            <NavLink href="/field-labs" label="Field Labs" />
            <NavLink href="/artist-statement" label="Statement" />
            <NavLink href="/contact" label="Contact" />
          </nav>
        </header>

        <div className="tp-site-hero-content">
          <h1>{title}</h1>
          {subtitle ? <p className="tp-site-subtitle">{subtitle}</p> : null}
          <p>{description}</p>
          {showHeroActions ? (
            <div className="tp-site-actions">
              <a className="tp-site-primary" href="/sky">Tune this place</a>
              <a className="tp-site-secondary" href="/atlas">Explore Atlas</a>
            </div>
          ) : null}
        </div>
      </section>

      {children && <section className="tp-site-lower">{children}</section>}
    </main>
  );
}
