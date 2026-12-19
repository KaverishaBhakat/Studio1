import React from "react";
import { createRoot } from "react-dom/client";
import "../shared/extension.css";
import { ScannerApp } from "./ScannerApp";

createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <ScannerApp />
  </React.StrictMode>
);
