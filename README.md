# Ben Walton — Portfolio

A Nuxt 4 portfolio with Inter, a restrained five-colour palette, responsive 3/2/1 project grids, reusable case studies, rolling hover labels, an interactive Play gallery and a Decap CMS editor. Original sample artwork is included and labelled; it does not represent commissioned work.

## Local preview

Use Node 24 LTS.

```sh
npm ci
npm run dev
```

Open the local URL printed in the terminal. Visit `/admin/` to review the editor. Until a Decap Turbo site is connected, the editor uses Decap's test backend: changes are temporary, disappear on reload, and do not update the portfolio. Existing project files are not listed in test mode.

## Connect the real editor

1. Put these files in your chosen GitHub repository on the `main` branch.
2. Create a free Decap Turbo account at https://decapcms.org/turbo/ (one site, one editor).
3. Connect the selected GitHub repository and add the site. Set its config path to `public/admin/config.yml`.
4. Set the allowed admin URL to your final site URL followed by `/admin/`. Add the development origin if you intend to edit remotely from localhost.
5. Copy the site's UUID from its Overview tab into `turbo_site_id` in `cms.settings.json`. Alternatively, set the repository Actions variable `DECAP_TURBO_SITE_ID` to that UUID. This is a public site identifier, not an API secret.
6. Run `npm run cms:prepare`, commit the generated `public/admin/config.yml` and deploy.
7. Sign in at `/admin/`. The demo banner disappears when configured. Edits are saved to GitHub, which triggers the build and deployment.

Review the project fields and image uploads before publishing real content. New projects default to unpublished. Turn off the sample label for real work. Use the Published switch to remove samples from the public site, or delete the sample entries.

The editor includes homepage copy, SEO description, contact email, social links, About content, project order, categories, hero/thumbnail/overview images, alt text and repeatable image, pair, text, carousel and video sections. Section order is controlled in the editor. The preview pane is a simplified content preview; the public site contains the full case-study layout.

For direct local filesystem editing instead of GitHub, use Decap's documented local proxy (`npm run cms:local`) and a separate local config. It is not enabled in the shipped production configuration.

## Existing apps — protected

The existing `/impo`, `/pdf` and `/ripkit` directories are preserved in place. The build reads them and copies them unchanged into the Pages deployment artifact; it compares every file using SHA-256 before allowing deployment. The CI build stops if any protected app is missing. Their names are reserved, so a new project cannot shadow an app URL. The existing root `CNAME` is also copied into the artifact.

The pull request does not edit, rename, move or remove any files inside these directories. Do not replace the repository with the contents of `.output/public`; use the included deployment workflow.

## GitHub Pages

1. In repository Settings → Pages, set Source to GitHub Actions.
2. Push to `main`. The included workflow validates content, builds all published pages and deploys `.output/public`.
3. Project repositories automatically use `/<repository-name>/`. An `<owner>.github.io` repository uses `/`.
4. For a custom domain, set repository Actions variable `SITE_BASE_URL` to `/`, add a `public/CNAME` containing the domain, and configure DNS in GitHub Pages.

All project routes are prerendered, so opening or refreshing an individual project works on static hosting. Media paths respect the repository base path.

## Content and assets

- `content/settings/site.json`: name, introductory copy, About and contact details.
- `content/projects/*.json`: project data, also edited through Decap.
- `content/play/gallery.json`: reorderable Play artwork, captions, card shapes and related project links.
- `public/uploads/`: uploaded media and original sample SVGs.
- `app/assets/css/main.css`: shared design and responsive rules.
- `cms.settings.json`: public Decap Turbo site identifier.

Inter is loaded from Google Fonts with a system fallback. Sample SVGs use their embedded system font stack. To self-host Inter, add licensed WOFF2 files to `public/fonts`, define `@font-face`, and replace the Google Fonts links in `nuxt.config.ts`.

Use compressed WebP/JPEG images and MP4 videos. Large video collections should use external media hosting rather than committing large files to Git. Decap's GitHub backend does not support Git LFS.

## Validation

```sh
npm run check
npm run generate
```

The build validates published project slugs, required fields, local media, image descriptions, section structure and external link protocols. There are no production server APIs, tracking scripts, custom cursors or view selectors.

## Design references

Layout references: https://www.allishachoi.com/, https://www.allishachoi.com/stl and https://www.allishachoi.com/play. Implementation and sample artwork are original. The Play gallery supports drag, horizontal trackpad input, arrow keys, Enter to open the central artwork, a native modal with Escape to close, and reduced motion. Vertical touch scrolling remains available. The normal system cursor is retained.

Palette: `#222625`, `#FF1557`, `#000000`, `#FAFAFA`, `#6D6D6D`.
