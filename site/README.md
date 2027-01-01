# Galileo portfolio, journal, and lab

This static Astro app lives in `site/` beside the legacy blog. It builds from source and needs no credentials, database, media service, or API server.

## Local development

Use Node.js 22.12 or newer and pnpm 10.16.0.

```sh
cd site
pnpm install --frozen-lockfile
pnpm dev
```

Open [http://localhost:4321/](http://localhost:4321/). To verify and serve the production build locally:

```sh
pnpm verify
pnpm preview
```

`verify` checks Astro and TypeScript, builds the static site to `dist/`, and verifies local page and asset URLs, anchors, RSS, and sitemap targets. The GitHub Actions workflow runs `pnpm verify:pages`, which first requires the GitHub Pages `SITE_URL` and `SITE_BASE`, then runs the same checks. A static host must serve directory index files and use `404.html` for missing routes. Use `site/` as its working directory, `pnpm build` as its build command, and `dist/` as its output directory. Set `SITE_URL` to the verified canonical origin at build time for canonical links, social metadata, RSS, and the sitemap. Local builds default to `http://localhost:4321`.

## Contributing

- Add journal entries to `src/content/journal/` as MDX. Frontmatter requires a title, description, author, date, and one or more kebab-case tags. Keep in-progress entries under `draft: true`. Drafts are excluded from public pages, tags, sitemap, and RSS. Use `YYYY-MM-DD` dates, and use fenced code with a language name for Shiki.
- Add a case study under `src/pages/projects/` or an experiment under `src/pages/lab/` and link to it from the relevant listing. Keep page-level copy and metadata in Astro. Hydrate only the interactive React component.
- Keep GPU code in lazy scene modules. Include a still image and written instructions. Check keyboard interaction, reduced motion, narrow viewports, visibility changes, and WebGL loss when changing a scene.
- Store checked-in assets under `public/media/` or import them from `src/`. Keep asset names stable when linked from articles. The wave poster comes from the same model as the demo and can be regenerated with `node --experimental-strip-types scripts/generate-poster.mjs`. After a poster update, regenerate `public/media/interference.png` for link previews (on macOS, use `sips -s format png public/media/interference.svg --out public/media/interference.png`).

## Legacy migration notes

- **URLs**. Inventory existing public `/posts/:slug` URLs and build a reviewed redirect map to corresponding `/blog/:slug/` pages once those entries exist. Preserve slugs where practical, and use host-level permanent redirects for confirmed equivalents. Unmapped URLs should return a normal 404 until there is a known destination. The legacy listing and query filters also need separate URL decisions.
- **MongoDB and Quill**. Use an authorized, read-only export in a future migration. Legacy `Post.content` stores Quill HTML, with title, description, category, image, timestamps, and a user reference alongside it. Convert approved entries to Markdown or controlled MDX after sanitizing HTML. Review code blocks, embeds, classes, URLs, and Quill-specific markup. Imported material must never run as JSX or MDX expressions. Map author names from approved display names, dates from the original publication records, and categories to normalized tags. Review slugs and the rendered result before enabling redirects.
- **ImageKit**. Inventory cover images and inline image and video references. Keep approved public URLs temporarily where suitable, and confirm the right to retain each asset before replacing a URL with a locally managed copy. Review captions, alt text, posters, aspect ratios, and external transforms. Record each old-to-new media mapping before changing references.
- **Local media**. Validate file types, dimensions and sizes. Put optimized, reviewed media in `public/media/` for stable URLs or use Astro imports for build-time processing. Leave large videos in authorized media storage unless there is an agreed static hosting budget.
- **Legacy interactions**. Authentication, comments, saved posts, visit counts, and uploads belong to the legacy application. Review retention and user-data requirements before making any separate decision about their migration.

## GitHub Pages

The GitHub workflow builds for `https://galileol.github.io/galileo-blog/`. It verifies the configured subpath before uploading the same output for preview or release. Local links and asset paths in Astro, React, and MDX should pass through the `sitePath()` helper in `src/lib/urls.ts`.

For a local Pages build and preview, start in `site/`:

```sh
export SITE_URL=https://galileol.github.io
export SITE_BASE=/galileo-blog
pnpm verify
pnpm preview
```

With that preview running on port 4321, `ego-browser nodejs < scripts/check-browser.mjs` runs the browser regression for touch gestures, Reset, and the WebGL fallback. It needs ego lite and is not part of CI.

Open [http://localhost:4321/galileo-blog/](http://localhost:4321/galileo-blog/). Local preview serves routes under the project prefix. The generated feed, sitemap, and social metadata use the public URL.

To preview a PR's exact build, download the **galileo-blog-preview** artifact from that PR's **Verify site** workflow run. Extract the archive into a directory named `galileo-blog` inside a temporary folder, then serve the parent directory:

```sh
mkdir -p preview/galileo-blog
unzip /path/to/galileo-blog-preview.zip -d preview/galileo-blog
python3 -m http.server 4321 --bind 127.0.0.1 --directory preview
```

Open the same local `/galileo-blog/` URL. The workflow retains preview artifacts for seven days.

A repository owner enables GitHub Actions under **Settings → Pages → Build and deployment → Source**. Once enabled, a push to `main` touching this app or its workflow can deploy after verification succeeds. If the first main run started before Pages was enabled, re-run that main workflow after activation. PR builds only produce the downloadable preview. For a subsequent release rollback, revert the faulty site changes through a new merge to `main` and verify the resulting deployment URL. Before the first release, there is no previous Pages build to restore.
