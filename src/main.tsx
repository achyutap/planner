import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import App from "./App";
import { invalidate } from "./api";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => navigator.serviceWorker.register("/sw.js").catch(() => {}));
  // The service worker tells open windows to refresh after a notification action, or to navigate on click.
  navigator.serviceWorker.addEventListener("message", (e) => {
    if (e.data?.type === "invalidate") invalidate();
    if (e.data?.type === "navigate" && typeof e.data.url === "string") location.href = e.data.url;
  });
}
