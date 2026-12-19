import React from "react";
import { createRoot } from "react-dom/client";
import "../shared/extension.css";
import { HistoryApp } from "./HistoryApp";

createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <HistoryApp />
  </React.StrictMode>
);
