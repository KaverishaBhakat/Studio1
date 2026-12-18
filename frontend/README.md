# Sentra landing page (Next.js + TypeScript)

Rebuild of the landing page from the screen recording: hero, the light “Meet Sentra” section and the three feature cards.

## Run

```bash
npm install
npm run dev      # http://localhost:3000
npm run build && npm start
```

## Structure

```
src/
  app/
    layout.tsx        # JetBrains Mono (self-hosted in app/fonts)
    page.tsx          # Navbar → Hero → light section (About + FeatureCards)
    globals.css       # all styles; sizes use --u = 1px of the 1302px-wide original
    fonts/            # JetBrains Mono 400/500/600/700 (woff2)
  components/
    Navbar.tsx        # fixed nav, pill links, Request a Demo
    Hero.tsx          # fixed background image, dot-matrix headline, bottom row
    About.tsx         # intro copy + CTA, flower image, two headings
    FeatureCards.tsx  # 01 / S/01 / A/01 cards
    DotMatrix.tsx     # 5×7 square-dot lettering (headline + 01, S/01, W/04, A/01, Trace)
    DitherCanvas.tsx  # animated halftone (top-right image + black-card dissolve)
    TextReveal.tsx    # left-to-right type-in on the hero copy and CTA labels
    Reveal.tsx        # fade/rise-in on scroll
    Icons.tsx         # logo + chevron
public/images/
  hero-bg.jpg         # hero background (taken from the recording)
  flower.png          # flower, transparent background (taken from the recording)
```

## Notes

- The hero background and flower were extracted from the recording, so they're screen-capture quality.
  If you have the original files (they look like looping videos on the live site), drop them into
  `public/images/` with the same names — or swap `.hero__bg` for a `<video>`.
- The layout scales with the window width exactly like the original; below 900px it switches to a stacked mobile layout.
- Plain CSS, no Tailwind, no extra dependencies beyond Next/React.
