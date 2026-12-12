# Highlightly
Turn Instagram Story Highlights into one downloadable collage image. Vite + React + TypeScript.

    npm install
    npm run dev      # local
    npm run build    # type-check + production build (dist/)

Deploy: push to GitHub, import in Vercel (build `npm run build`, output `dist`). `vercel.json` handles SPA routing.

## Data
`api/highlights.ts` is the backend stub (keeps provider keys server-side; set `INSTAGRAM_PROVIDER_KEY` in your host). Until a verified provider is wired in, it returns 501 and the app falls back to labelled **demo data** (`src/provider.ts`). Demo usernames: `private`, `notfound`, `empty` trigger error states.

## 21st.dev Story Viewer
`src/components/ui/story-viewer.tsx` is a **stand-in** with the same props as the 21st.dev component, because installing the original needs your personal 21st API key. Install the real one over it:

    API_KEY_21ST=your_key npx shadcn@latest add "https://21st.dev/r/osiris-balonga/story-viewer?api_key=$API_KEY_21ST"

Tailwind, `framer-motion`, `lucide-react` and the `@/` alias are already set up (`components.json` included). Tailwind preflight is off to keep the app's own styles.

## Not yet done
Konva canvas and a verified live Instagram provider.
