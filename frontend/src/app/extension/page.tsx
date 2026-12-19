import React from "react";
import AppShell from "@/components/AppShell";

export default function ExtensionInstallPage() {
  return (
    <AppShell title="Install NOXIS Shield">
      <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        <div className="nx-bento nx-bento--dark">
          <p className="nx-eyebrow">NOXIS SHIELD / MANIFEST V3</p>
          <h1 className="nx-h2" style={{ marginBottom: 4 }}>Install NOXIS Shield.</h1>
          <p className="nx-card-p">
            Load the built Chrome Manifest V3 extension bundle directly from <code>extension/dist/</code>.
          </p>
        </div>

        <div className="nx-grid-12">
          <div className="nx-bento nx-bento--white nx-col-6">
            <span className="nx-tag nx-tag--light">01 / BUILD EXTENSION</span>
            <pre style={{ background: "#000", color: "#fff", padding: 12, borderRadius: 8, fontSize: 12 }}>
              cd extension && npm install && npm run build
            </pre>
          </div>
          <div className="nx-bento nx-bento--soft nx-col-6">
            <span className="nx-tag nx-tag--light">02 / LOAD UNPACKED IN CHROME</span>
            <p className="nx-card-p">
              Open <code>chrome://extensions</code>, enable <strong>Developer mode</strong>, click{" "}
              <strong>Load unpacked</strong>, and select <code>Studio1/extension/dist</code>.
            </p>
          </div>
        </div>
      </div>
    </AppShell>
  );
}
