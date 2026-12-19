import React from "react";
import { createRoot } from "react-dom/client";
import "../shared/extension.css";
import { WarningApp } from "./WarningApp";

createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <WarningApp />
  </React.StrictMode>
);
