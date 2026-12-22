import React from "react";
import ReactDOM from "react-dom/client";
import { BrowserRouter } from "react-router-dom";

import "@fontsource/jetbrains-mono/400.css";
import "@fontsource/jetbrains-mono/400-italic.css";
import "@fontsource/jetbrains-mono/500.css";
import "@fontsource/jetbrains-mono/600.css";
import "@fontsource/jetbrains-mono/700.css";

import App from "./App";
import "./index.css";

// React Bits SpotlightCard: one delegated listener moves the light on whichever .spot tile is under the pointer.
document.addEventListener("pointermove", (event) => {
  const tile = event.target instanceof Element ? event.target.closest<HTMLElement>(".spot") : null;
  if (!tile) return;
  const rect = tile.getBoundingClientRect();
  tile.style.setProperty("--mx", `${event.clientX - rect.left}px`);
  tile.style.setProperty("--my", `${event.clientY - rect.top}px`);
});

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </React.StrictMode>,
);
