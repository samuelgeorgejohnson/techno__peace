import { useEffect, useState } from "react";
import SiteLayout from "./SiteLayout";
import { exercises } from "../../../field-labs/exercises";
import { bufferMs } from "../../../cyberdeck/buffer";
import pianoHtml from "../../../piano-live-desk/index.html?raw";
import pianoCss from "../../../piano-live-desk/style.css?raw";
import pianoJs from "../../../piano-live-desk/app.js?raw";
import "./projects.css";

export function FieldLabs() {
  const [index, select] = useState(0);
  const [notes, write] = useState("");
  const [end, setEnd] = useState<number | null>(null);
  const [left, setLeft] = useState(60);
  useEffect(() => {
    if (!end) return;
    const tick = () => {
      const seconds = Math.max(0, Math.ceil((end - Date.now()) / 1000));
      setLeft(seconds);
      if (!seconds) setEnd(null);
    };
    const timer = window.setInterval(tick, 250);
    return () => window.clearInterval(timer);
  }, [end]);
  const exercise = exercises[index];
  function download() {
    const entry = [new Date().toISOString(), exercise.title, exercise.prompt, "", notes].join("\n");
    const url = URL.createObjectURL(new Blob([entry], {type:"text/plain;charset=utf-8"}));
    const a = document.createElement("a");
    a.href = url;
    a.download = "field-note-" + Date.now() + ".txt";
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return <SiteLayout compact title="Field Labs" description="Spend one minute listening to the Hudson Valley or wherever you are. No recorder needed.">
    <section className="tp-work">
      <div><h2>Listening exercise</h2>
        <select aria-label="Listening exercise" value={index} disabled={!!end}
          onChange={e => {select(Number(e.target.value)); setLeft(60);}}>
          {exercises.map((x,i) => <option key={x.title} value={i}>{x.title}</option>)}
        </select>
        <p>{exercise.prompt}</p>
        <button onClick={() => {
          if (end) {setEnd(null); setLeft(60);}
          else {setLeft(60); setEnd(Date.now()+60000);}
        }}>{end ? "Reset timer" : "Start one minute"}</button>
        <output role="timer">{left} s</output>
        <p role="status">{left === 0 && "Time’s up. What stayed with you?"}</p>
      </div>
      <div><h2><label htmlFor="note">Field note</label></h2>
        <textarea id="note" rows={5} placeholder="What did you notice?" value={notes} onChange={e=>write(e.target.value)} />
        <p>Your note stays in this tab. Download it before leaving.</p>
        <button disabled={!notes.trim()} onClick={download}>Download note</button>
      </div>
    </section>
  </SiteLayout>;
}

export function Cyberdeck() {
  const [rate, setRate] = useState(48000);
  const [frames, setFrames] = useState(128);
  const duration = bufferMs(frames, rate);
  return <SiteLayout compact title="Cyberdeck" description="A workbench for exploring how a field signal moves through a computer. Start with the time it takes to fill one buffer.">
    <section className="tp-work">
      <div><h2>Buffer calculator</h2>
        <label>Sample rate<select value={rate} onChange={e=>setRate(Number(e.target.value))}>
          {[44100,48000,88200,96000].map(n=><option key={n} value={n}>{n/1000} kHz</option>)}
        </select></label>
        <label>Buffer size<select value={frames} onChange={e=>setFrames(Number(e.target.value))}>
          {[32,64,128,256,512,1024,2048].map(n=><option key={n} value={n}>{n} frames</option>)}
        </select></label>
      </div>
      <div><h2>One buffer</h2><output className="tp-readout">{duration.toFixed(2)} ms</output>
        <meter aria-label="Buffer duration in milliseconds" min={0} max={50} value={duration} />
        <p>{frames} frames at {rate.toLocaleString("en-US")} frames per second. Double the buffer size and you double the wait.</p>
        <p>Actual round-trip latency also depends on the interface, drivers and processing.</p>
      </div>
    </section>
  </SiteLayout>;
}

// Keep the standalone desk's styles and DOM IDs inside its own document.
const desk = pianoHtml.replace('<link rel="stylesheet" href="style.css">', () => '<style>'+pianoCss+'</style>')
  .replace('<script src="app.js"></script>', () => '<script>'+pianoJs+'</script>');
export function PianoLive() {
  return <SiteLayout compact title="Piano Live Desk" description="Prepare the piano, check your stream and keep track of requests. Sessions and templates stay in this browser.">
    <iframe className="tp-desk" title="Piano session planner" srcDoc={desk} />
  </SiteLayout>;
}
