import React from "react";
import { createRoot } from "react-dom/client";
import "../shared/extension.css";
import { SettingsApp } from "./SettingsApp";

createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <SettingsApp />
  </React.StrictMode>
);
