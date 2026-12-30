import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import "./styles/intro.css";

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);

// Only production assets are immutable. Stay offline-capable after the first
// successful shell install; never cache external provider responses.
if(import.meta.env.PROD && "serviceWorker" in navigator) {
  window.addEventListener("load",()=>{void navigator.serviceWorker.register("/sw.js").catch(()=>{/* online app remains usable */});});
}
