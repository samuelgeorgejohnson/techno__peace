import { useCurrentWeatherSignal } from "../hooks/useCurrentWeatherSignal";
import SiteLayout from "./SiteLayout";

export function FieldLabsPage(){
  return <SiteLayout title="Field Labs" subtitle="Listening, building, testing." description="A working journal of TechnoPeace’s environmental sound practice.">
    <article className="tp-site-text-page">
      <section className="tp-site-text-section"><h2>Hydrophone experiments · draft field journal</h2><p>A DIY piezo hydrophone is an experiment in translating underwater vibration into an electrical signal. These entries summarize reported tests, not calibrated scientific results.</p></section>
      <section className="tp-site-text-section"><h2>01 / Harriman pond</h2><p>Initial encapsulated hydrophone field test. The epoxy had not cured reliably and softened during use. A recording was made; the take and exact conditions have not been reviewed for publication.</p><p>Observation: a still pond with little apparent movement did not offer the desired dynamic sound. This is a listening observation, not a measured comparison.</p></section>
      <section className="tp-site-text-section"><h2>02 / Hudson River</h2><p>A subsequent Hudson River test was reported at Henry Hudson Park. Little visible water motion was noted. The recording needs review; the exact field position is not published.</p></section>
      <section className="tp-site-text-section"><h2>03 / Next build and test</h2><ul><li>Rewire and inspect the piezo, strain relief and cable.</li><li>Establish a repeatable removable mold and use compatible, fully cured encapsulation.</li><li>Test in a safe, shallow moving creek with permission and retrieve all equipment.</li><li>Document gain, recorder, water conditions, noise floor, waterproofing and observed results.</li></ul><p>Future entries will include verified sound files, method notes and environmental context.</p><a href="/atlas">Explore the Atlas</a></section>
    </article>
  </SiteLayout>;
}
export function ArtistStatementPage(){
  return <SiteLayout title="Artist statement" subtitle="Music as a practice of attention." description="Working draft · Samuel George Johnson / TechnoPeace">
    <article className="tp-site-text-page">
      <section className="tp-site-text-section"><p>TechnoPeace is an instrument for listening to the world as it changes. My practice brings composition, field recording, audio engineering, ecology and embodied interaction into one encounter with place.</p><p>Rather than treating the environment as a passive setting, I ask what happens when weather, daylight, water and the movements of human systems become musical material. The place-derived tone is an artistic mapping; it does not claim to measure a secret frequency of the Earth.</p></section>
      <section className="tp-site-text-section"><p>Technology can distance us from the physical world. It can also teach us to notice. Through a tuning ritual, a field recording, or a small marker that invites someone to pause, I want the instrument to return attention to what is already present.</p><p>This project is not a replacement for direct experience. Its sounds and visuals distinguish observations, predictions and imaginative synthesis. I want to make environmental listening accessible while respecting ecosystems, place and the people who inhabit them.</p></section>
      <section className="tp-site-text-section"><p>The Resonance Atlas and Field Labs extend that practice beyond the screen. They are places to document encounters, test materials, share music and consider quieter, more sustainable ways to make sound.</p><p>Peace in this work is not the absence of complexity. It is a deliberate attention to how we coexist with the world.</p><p><a href="/sky">Enter the instrument</a> · <a href="/field-labs">Field Labs</a></p></section>
    </article>
  </SiteLayout>;
}

export function SiteHomePage() {
  const weather = useCurrentWeatherSignal();
  return <SiteLayout weather={weather} title="TechnoPeace" subtitle="Play the world."
    description="A place-tuned instrument for listening to the sky, water and world around you." showHeroActions />;
}

export function FieldRecordingsPage() {
  return <SiteLayout title="Field Recordings" description="Field recordings will be shared after the original audio and documentation are reviewed.">
    <article className="tp-site-text-page"><p>No verified recordings are published yet. Listen to the original synthesized place study in the <a href="/atlas">Resonance Atlas</a>, or read the <a href="/field-labs">Field Labs journal</a>.</p></article>
  </SiteLayout>;
}

export function ChaosPage() {
  return <SiteLayout title="Chaos Mode" description="Chaos is available from inside the instrument. Enter Sky Mode, tune the place, then select Chaos.">
    <section className="tp-site-actions"><a className="tp-site-primary" href="/sky">Launch Sky Mode</a></section>
  </SiteLayout>;
}
