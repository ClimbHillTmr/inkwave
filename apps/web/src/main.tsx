import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./styles/theme.css";
import { App } from "./App.js";
import { ErrorBoundary } from "./components/ErrorBoundary.js";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ErrorBoundary onReset={() => window.location.reload()}>
      <App />
    </ErrorBoundary>
  </StrictMode>
);
