# VHN Global performance investigation

Investigation: 10 December 2026 (Asia/Kolkata). No production deployments or infrastructure changes authorized or performed. This report records the investigation and proposed changes **before application edits**; validation is appended separately.

## Conclusion and evidence boundaries

The severe static-resource delay is reproduced outside the application. A compressed CSS response with the correct MIME type stalls even on Cloudflare cache HITs. Neither React execution, CSS painting, MySQL, nor a frontend origin cold start alone explains this evidence. The failing segment remains unresolved: client/network-to-Cloudflare delivery, a Cloudflare edge issue, and protocol-specific behavior need comparison from another connection and against the actual frontend Railway domain. The available curl supports HTTP/1.1 only; browser results are recorded separately. Do not describe these repository optimizations as a verified fix for the production stall.

The user's 36.44 s DOMContentLoaded, 52.82 s load, 66 s network finish, 3.88 MB transfer and 48 requests are historical observations, not newly measured baselines. The reported 0.4 KB may be headers, a conditional response, or an incomplete transfer; a HAR with status, Timing, Size and response headers is required to distinguish them. Small transferred size does not establish small resource size. No browser extension resources are counted by the new profiler.

## Architecture and repository review

- `railway.json` selects the root Dockerfile and Caddy start command, with `/health` checks. Node 22 builds Vite; the final `caddy:2-alpine` container serves `/srv` (the copied `dist`). There is no Node backend in the runtime image.
- `Caddyfile` serves JS/CSS directly at `/assets/*`, with `public, max-age=31536000, immutable`, and gzip. Images receive a one-day cache policy. `/sitemap.xml` and `/robots.txt` have dedicated handlers. Other paths fall back to `index.html`; `/assets/*` does not use the SPA fallback.
- No authentication filter, database lookup, API reverse proxy, worker pool or sequential request loop exists on the static delivery path in this repository. Runtime CPU, memory, restarts and actual deployed settings remain inaccessible.
- Browser API requests use the separately configured `https://vh-global-be.up.railway.app`. This is a **backend** domain, not a valid same-service frontend performance comparison. The frontend Railway hostname was not found; Cloudflare apex CNAME flattening does not disclose it through the CNAME lookup here.
- `src/main.tsx` mounts React immediately; `Home.tsx` renders the hero independently of products, and uses skeleton/error UI for the collection. `QueryProvider` deduplicates identical query keys and caches data as fresh for five minutes. Catalogue hooks start independently, without a sequential bootstrap gate.
- All route components are currently imported eagerly in `App.tsx`. Vite tree shakes unused dependencies but includes every reachable route. No service worker registration was found. `optimizeDeps` in `vite.config.ts` applies to development, not production bundle splitting.
- `ProductMegaMenu` fetches only when mounted. Home requests 100 products, catalogue 10,000; category/subcategory parameter sets differ, so those cache entries are not necessarily duplicate requests. Backend behavior and real catalogue size are unavailable; changing pagination would risk removing filters/results.
- Only `@tanstack/react-query` is used. `react-query` v3, Express, cors, body-parser, nodemon and ExcelJS appear unused by `src`; they do not appear as frontend imports and should not be blamed for the delivered bundle without bundle evidence. Do not rewrite the lockfiles during this investigation.
- Images already use WebP, async decoding and lazy loading in many components. Three home hero illustrations are eagerly requested (348,074 + 486,910 + 392,558 = 1,227,542 bytes). The currently selected blocks image has high fetch priority; others have low priority. Persistent decoded layers prevent transition flicker. Responsive source variants/AVIF are absent. Large legacy PNGs exist but their presence alone does not prove they are downloaded.
- The Google Fonts stylesheet is render blocking and already uses `display=swap`. No preconnect hints exist. Shared rendering CSS includes blur, shadows and animation; Firefox/reduced-motion fallbacks and glass-specific tests already exist. Those effects can affect rendering but cannot delay a curl response. Preserve them.
- No admin application or backend/MySQL implementation is present. CRUD service helpers are present and must retain request semantics. Existing page metadata, sitemap and robots remain in scope for preservation; no structured-data implementation was found to modify.

## Production HTTP measurements

All durations in seconds. DNS/TCP/TLS/TTFB are cumulative curl timestamps from request start, **not independent phase durations**. TCP phase = connect minus DNS; TLS phase = appconnect minus connect. For complete responses download = total minus TTFB; rows below timed out, so this difference is only the observed download window. Diagnostic time caps do not affect application code. Requests are repeated without cache-busting; first observed MISS is not proof of a cold Railway service.

| Request | DNS | TCP connected | TLS complete | First byte | Total | Status / protocol | Wire bytes / outcome |
|---|---:|---:|---:|---:|---:|---|---|
| HTML, IPv6, first | .0053 | .1387 | 4.0349 | unavailable | 45.0097 | no HTTP response | 0, timeout |
| HTML, IPv4 | .0136 | .1367 | unavailable | unavailable* | 10.0157 | no HTTP response | 0, connect/TLS timeout |
| CSS, IPv4, MISS | .0183 | .1687 | 8.3036 | 13.9950 | 25.0064 | 200 / HTTP/1.1 | 8,736, incomplete |
| CSS, IPv6, HIT | .0578 | .2013 | .5479 | 1.2258 | 20.0106 | 200 / HTTP/1.1 | 4,603, incomplete |
| CSS, IPv4, HIT | .0492 | .1661 | .4670 | .7932 | 20.0031 | 200 / HTTP/1.1 | 18,309, incomplete |
| HTML, IPv4, repeat | .0083 | .1362 | 2.5631 | unavailable | 20.0140 | no HTTP response | 0, timeout |
| Reported JS `index-Bs17scaj.js`, IPv4 | .0458 | .1874 | 1.8844 | 3.3990 | 20.0102 | 200 / HTTP/1.1 | 3,242, incomplete |

*curl emitted a start-transfer timestamp on the failed TLS attempt; it is not accepted as HTTP TTFB without headers/status. No redirect was observed in the responses that returned headers. Initial sandbox denial was excluded and requests rerun with network approval. The connection is not demonstrably a good/unconstrained network, so these are diagnostic observations, not an SLA benchmark.

### Captured headers

CSS (`/assets/index-3oQdqTQP.css`) returned:

```text
HTTP/1.1 200 OK
Content-Type: text/css; charset=utf-8
Content-Encoding: gzip
Cache-Control: public, max-age=31536000, immutable
Transfer-Encoding: chunked
ETag: "dn5cl02yt6v4-3c78-gzip"
Last-Modified: Thu, 26 Nov 2026 18:18:13 GMT
Server: cloudflare
Vary: Accept-Encoding
CF-Cache-Status: MISS, then HIT on two subsequent requests
Age: absent on MISS; 55 / 66 on HIT
x-railway-edge: cdg1
CF-RAY: a67ce08f096dd0a6-CDG (MISS)
CF-RAY: a67ce1ebfa0f04a6-CDG (IPv6 HIT)
CF-RAY: a67ce232cfee9e9b-CDG (IPv4 HIT)
alt-svc: h3=":443"; ma=86400
```

Content-Length is absent (chunked response). JS returned `text/javascript; charset=utf-8`, gzip, the same immutable policy, `MISS`, and ETag `"dn5cl02yt6v4-akbc-gzip"`. Neither static response was HTML. Origin headers included in a cache HIT may have been stored with the cached response and do not prove a new origin request. No BYPASS, DYNAMIC or REVALIDATED response was observed in these HTTP samples. Brotli was not advertised by this curl build and was not established. `alt-svc` advertises HTTP/3; it does not prove its successful use.

## Severity, proposed actions and expected impact

| Severity | Finding / confidence | Affected area | Action and expected impact |
|---|---|---|---|
| Critical | Confirmed production response stalls, including cached CSS; responsible hop unknown | network / CDN / Railway | Compare independent connection, Chrome protocols and frontend origin, correlate Ray IDs/logs. Resolving the responsible delivery fault has the largest potential impact; magnitude unquantified. |
| High | Suspected edge/network/TLS or protocol path problem; variable TLS and stalled HIT bodies | client to CDN | Test IPv4/IPv6, HTTP/1.1/2/3 from another ISP, VPN off where applicable, clean profile. No production protocol changes without evidence/approval. |
| High | Railway cold starts/resource contention unverified | hosting | Inspect Serverless, region, metrics and restarts; direct-origin comparison. May affect HTML/MISS requests but cannot alone explain a cached HIT body stall. |
| Medium | Confirmed eager route graph, local JS 492,877 bytes (Vite gzip estimate 153.07 KB) | `src/App.tsx` | Lazy load secondary routes while keeping Home eager and header/footer visible. Reduce initial JS and route CSS; no claim that this fixes transport. Validate navigation/reveals/hash redirects. |
| Medium | Confirmed three eager hero assets total 1.23 MB | `HomeScenes.tsx` | Future responsive encodes or deferred background scene downloads after visual validation. Keep existing layers for this patch to preserve transition quality. Initial transfer <1 MB remains unattained. |
| Medium | No explicit HTML revalidation policy in repository (production HTML headers unavailable) | `Caddyfile` | Set `no-cache` on SPA/HTML responses. Avoid stale HTML referencing removed hashed bundles. Correctness/revalidation improvement, not a measured speedup. |
| Low | JSON Content-Type configured for every API request, including GET | `src/services/api.ts`, `src/api/client.ts` | Let Axios set JSON type for JSON bodies; bodyless GET becomes CORS-safelisted if no other non-safelisted headers exist. Saves a preflight round trip where browser confirms one. JSON POST/PUT and auth semantics unchanged. |
| Low | Missing font preconnect | `index.html` | Preconnect Google stylesheet/font origins; potentially overlap connection setup. Small benefit, no guaranteed timing reduction. |
| Low | Baseline lint issues, unused package declarations, old Browserslist metadata | existing tooling | Record existing failures; avoid unrelated refactoring/dependency upgrades. |

## Manual verification / recommended infrastructure settings

No dashboard credentials/connectors are available. These are checks and conditional recommendations, not claims about current settings. Dashboard labels may vary by plan/UI version. Do not buy capacity or change remote settings without approval.

### Railway

1. Project → production environment → **frontend service → Settings → Source**: verify repository, branch and root match this checkout's intended deployment. **Settings → Build**: Dockerfile builder, `/Dockerfile`; **Settings → Deploy**: start command `caddy run --config /etc/caddy/Caddyfile --adapter caddyfile`, healthcheck `/health`, timeout 60 s. Deployment logs should show Node build then Caddy, with no Vite dev server at runtime.
2. **Settings → Networking → Public Networking**: copy the existing frontend `*.up.railway.app` domain and verify custom-domain target port equals `PORT` (default 8080). Do not compare the backend domain. Do not generate/change domains without approval. Fetch identical HTML/assets at that hostname from the same client; keep compression, HTTP protocol and cache state consistent. Compare a CDN HIT separately from an origin response.
3. **Settings → Deploy → Serverless**: record current value and correlate sleep/wake with first-request delay after inactivity. For predictable frontend latency, recommend **disabled**, subject to cost review and approval; setting changes take effect with a new deployment. Do not assert it is currently enabled.
4. Service **Metrics**: inspect CPU, memory and network around slow request timestamps; **Deployments → active deployment → logs** and project observability/log explorer: inspect boot timestamps, crash/OOM/restart events and request duration. Compare configured resource limits under service Settings/usage; increase only if sustained saturation is measured and approved. A static Caddy server has no application DB pool to tune.
5. Record deployment region; response headers reference `cdg1`/CDG (Paris edge), not necessarily container location. Compare with visitor geography before proposing a region move. Do not infer region solely from an edge header.

### Cloudflare

1. Zone **vhnglobal.com → DNS → Records**: verify apex/www point at the correct frontend Railway target and are proxied as intended. Verify Railway domain validation and certificates. **SSL/TLS → Overview**: recommend **Full (strict)** with a valid Railway certificate; never downgrade TLS to improve timings.
2. **Caching (or Cache) → Cache Rules**: inspect rule order, bypass/cache-everything rules, Workers routes and origin/transform rules before adding anything. Existing static headers already produce HITs; no extra cache rule is required by the current evidence.
3. If an explicit static rule is needed, create a draft matching host `vhnglobal.com` (and www only if used), path starts `/assets/`, and method GET/HEAD. Set **Cache eligibility: Eligible for cache**; **Edge TTL: use Cache-Control if present, bypass if absent**; **Browser TTL: Respect origin**. The generated JS/CSS already supply 31,536,000 s immutable. Do not ignore origin cache headers or apply a one-year policy to HTML, APIs, admin/authenticated responses or non-versioned resources. Confirm the prefix contains only public build assets; do not force-cache errors.
4. **Caching → Configuration → Development Mode**: normally off; check whether debugging has temporarily enabled it. **Caching → Cache Analytics** (or available analytics): filter `/assets/`, compare HIT/MISS/EXPIRED/REVALIDATED/BYPASS/DYNAMIC and edge locations. Current observed progression MISS→HIT is normal. A HIT body that stalls warrants network/edge diagnostics, not simply longer TTL.
5. **Speed → Optimization → Protocol Optimization** (or **Network**): inspect HTTP/2 and HTTP/3. Recommend enabled when supported; first compare negotiated protocols from a clean Chrome profile and another ISP. Do not disable globally based only on HTTP/1.1 curl samples. Inspect **Speed → Optimization → Content Optimization / Compression Rules** for Brotli/gzip settings if exposed; gzip is already measured. Brotli requires verification with an advertising client.
6. **Caching → Configuration → Purge Cache → Custom Purge**: after an approved deploy, purge stale HTML URLs only if an existing edge HTML cache requires it. Do not routinely purge all versioned assets. Keep the old deployment available for rollback.
7. If stalls reproduce from multiple connections on HITs, provide Cloudflare support the exact URL, timestamp, Ray IDs above, headers, HAR and HTTP protocol. If direct frontend Railway responses are also slow, provide Railway request IDs and container metrics. Capture a HAR Timing breakdown to distinguish browser Queueing/Stalled, TLS, TTFB and download; record status 200 vs 304. Exclude extension URLs.

## Deployment and rollback checklist

- Build/lint/tests and route/browser checks recorded below. Review local diff, leave pre-existing `.env.local` and `outputs/` content untouched. Verify VITE variables in the approved build; they are public browser configuration, not secrets.
- Before deployment approval: validate the Caddy config/container, then check `/health`, `/`, direct `/contact`, `/products`, a real product URL, `/about#cocopeat-expertise`, legacy redirects, sitemap, robots, and a nonexistent `/assets/*.js` returning 404 rather than HTML. Check HTML `no-cache`, asset immutable/gzip/MIME, image caching and conditional requests. Docker daemon is unavailable in this environment, so container validation may need a Docker-enabled machine.
- Obtain approval before deploying or changing remote settings. Retain previous Railway deployment ID/image and record any dashboard rule changes separately.
- After approved deploy: verify public catalogue, filters, header/menu, hero transitions, contact/enquiry flow without sending test leads to production unless authorized, analytics, mobile layout, authenticated/admin flows in the owning service, and browser console for chunk-load/CORS errors.
- Repeat cache-disabled desktop/mobile measurements on the same network, viewport and protocol, plus warm edge-cache requests. Record complete downloads, TTFB, DCL, LCP, CLS, actual user interactions for INP and Lighthouse scores. Targets in the request are acceptance goals, not achieved metrics.
- Roll back via Railway → frontend service → Deployments → previous successful deployment → Redeploy/Rollback (available action). Revert any approved Cloudflare rule changes to recorded values and purge stale HTML only if necessary. Re-run health, routes and cache checks; mismatched removed chunk URLs require a fresh HTML response.

## Sources

- [Railway Serverless](https://docs.railway.com/deployments/serverless): sleep/wake behavior and deployment requirement.
- [Railway Public Networking](https://docs.railway.com/networking/public-networking): service Settings → Networking → Public Networking.
- [Cloudflare cache responses](https://developers.cloudflare.com/cache/concepts/cache-responses/): HIT/MISS/Age and revalidation semantics.
- [Cloudflare Cache Rules dashboard](https://developers.cloudflare.com/cache/how-to/cache-rules/create-dashboard/): eligibility, ordering and draft workflow.
- [Caddy header directive](https://caddyserver.com/docs/caddyfile/directives/header): response-header configuration.

## Validation baseline

Baseline build succeeds: Vite 5.4.8, 1,999 modules, JS 492,877 bytes (gzip estimate 153.07 KB), CSS 155,780 bytes (gzip estimate 29.81 KB). Baseline lint: 8 errors + 1 warning in `src/api/client.ts`, `ProductModal.tsx`, `ProductDetail.tsx`. Baseline automated tests: 26/26 pass. Baseline Chrome desktop scroll smoke passes with no overflow and glass intact; products=0 indicates unavailable backend data, not a verified catalogue.

## Additional measured evidence and final interpretation

The following evidence arrived after the initial investigation report. It narrows the diagnosis without establishing the responsible infrastructure hop.

### Chrome protocol comparison (production remains unchanged)

Clean headless Chrome profiles, extensions disabled, cache disabled, no network/CPU throttling, desktop viewport 1440×1100. Independent profiles/requests are not controlled edge-cache or connection-state equivalents; do not infer protocol causation from single samples. The profiler observes for 12 seconds after `Page.navigate` returns; navigation time can therefore exceed 12 seconds. Values below come from Navigation/Resource Timing and CDP, not fabricated Lighthouse scores.

| Production browser mode | HTML TTFB | CSS duration | JS duration | DOMContentLoaded | Load event | Observed LCP | CLS |
|---|---:|---:|---:|---:|---:|---:|---:|
| Automatic, negotiated h3 for site assets | 1.376 s | 3.003 s | 3.972 s | 5.372 s | 5.373 s | 5.960 s | 0 |
| HTTP/2 only (`--disable-quic`) | 6.821 s | 6.117 s | incomplete | incomplete | incomplete | unavailable | 0 observed |
| HTTP/1.1 only (`--disable-http2 --disable-quic`) | 4.549 s | 4.388 s | 8.325 s | 13.013 s | 13.014 s | 16.016 s | 0 |

The h3 HTML returned `CF-Cache-Status: DYNAMIC`, `Content-Encoding: zstd`, `Content-Type: text/html; charset=utf-8`, and no Cache-Control/ETag/Content-Length in the captured CDP headers. It retained Last-Modified. Its JS/CSS returned HIT and gzip. Thus caching and compression already function in production, and the original curl stalls are not universal across clients/protocols. Chrome successfully completed HTTP/1.1 too, but more slowly. A network-stack/path issue remains plausible; a CDN or origin fault is not conclusively assigned. Zero observed CLS during a short sample does not establish field CLS. INP was not measured (no representative user interactions); Safari/Edge were not validated, and Firefox automation could not connect to its debugger. Lighthouse is not installed, so neither desktop nor mobile score is claimed.

### Backend and configuration evidence

Production Chrome requests go to **`https://vh-global-be-production.up.railway.app`**, not the default hostname originally committed in `.env.production`. Production main-category, sub-category-all and products/all returned 200 with resource durations approximately **536 ms, 795 ms and 809 ms**, respectively (browser durations can include preflight/network overhead). Their response policy is `no-cache, no-store, max-age=0, must-revalidate`; do not override this with a CDN catalogue rule without a separate data/security review. The JSON POST preflights returned 200, exact allowed origin `https://vhnglobal.com`, credentials allowed, and **Access-Control-Max-Age: 3600**. Preflight caching already exists. No GET preflight was observed in that production sample, so removing the redundant Axios header is **not claimed as a measured round-trip saving**.

The old committed hostname returned Railway fallback **404** on preflights (`x-railway-fallback: true`). This is a confirmed high-severity deployment-default defect if a Docker build has no `VITE_API_URL` override. The repository default was corrected to the hostname directly observed serving production. Existing Railway build-argument overrides still take precedence; no dashboard variable was edited. The final local preview reaches the correct hostname but receives **403** preflights because the API does not allow the localhost preview origin. This is a separate development-origin limitation, not evidence that production CORS is broken. CORS/authentication were not weakened. Use an approved local backend/proxy or fixture testing for local validation.

### Modified files and purpose

| File | Final change | Validation / limitation |
|---|---|---|
| `src/App.tsx` | Keep Home eager; lazy load Products, ProductPage, About and Contact. Keep header/footer outside Suspense, with an accessible loading indicator. Mount PageLayout with resolved pages so reveal/hash effects see their DOM. Remove unused React import. | Build and Chrome route checks; CSS/theme definitions unchanged. |
| `Caddyfile` | Set `Cache-Control: no-cache` on fallback/HTML responses. Existing versioned assets keep one-year immutable caching; images keep one day. | Config review only; Docker daemon absent. Must validate Caddy runtime before approved deployment. |
| `index.html` | Add Google stylesheet/font preconnects; retain font families/weights, swap behavior, title and description. | Build; browser checks. |
| `src/services/api.ts`, `src/api/client.ts` | Remove unconditional JSON Content-Type defaults; Axios still types JSON POST/PUT bodies and upload overrides remain intact. | Two adapter-level regression tests; no measured production GET-preflight improvement claimed. |
| `.env.production` | Correct public API default to the hostname actually used successfully in production. | Production CDP responses 200; preview CORS intentionally remains restricted. |
| `.dockerignore` | Exclude `outputs/` diagnostics/build artifacts and `scripts/` from Docker context. | Inspection; these files are unnecessary to compile/serve the app. |
| `scripts/measure-page-load.mjs` | Reusable CDP navigation/resource/header audit, optional protocol restriction through `AUDIT_PROTOCOL=http1` or `http2`, fresh profile and disabled cache/extensions. | Used for local and production evidence; audit does not submit forms or change infrastructure. |
| `tests/api-headers.test.mjs` | Verify bodyless GET header behavior and JSON POST/PUT payload semantics for both Axios clients. | 2 new passing tests, 28 tests total. |
| `tests/chromium-performance.browser.mjs` | Optional `--fixture-api` intercepts catalogue responses only inside the test browser; assert a rendered product, enquiry UI, direct product/contact routes and legacy query/hash redirects. | Tests require live preview; fixture responses never alter server CORS or production data. |
| `docs/performance-investigation.md` | Evidence, comparison, dashboard instructions, deployment/rollback procedure. | This report. |

Pre-existing `.env.local` edits and other user `outputs/` files were not modified. New diagnostic files are under `outputs/performance/`; this includes raw headers and browser JSON plus a baseline build. `dist/` was regenerated by Vite and remains ignored. No dependencies, lockfiles, CSS appearance, API authentication, sitemap, robots, admin backend or remote resources were changed.

### Before/after bundle comparison

| Initial resource | Before | Final | Reduction |
|---|---:|---:|---:|
| JavaScript entry (uncompressed) | 492,877 B | 430,012 B | 12.8% |
| CSS entry (uncompressed) | 155,780 B | 122,447 B | 21.4% |
| JS gzip estimate (Vite) | 153.07 KB | 139.00 KB | 9.2% |
| CSS gzip estimate (Vite) | 29.81 KB | 24.28 KB | 18.6% |

Secondary-route code/CSS now loads when needed; total route code has not vanished. Tree shaking remains enabled. No unmeasured unused-code percentage is claimed. Font/image payloads are unchanged, so the preferred <1 MB initial-transfer target is not achieved.

### Local browser comparison under matching settings

To avoid overlapping benchmark browser instances, the paired runs were sequential. The original eager-route source was loaded from Git HEAD **in memory** by a temporary Vite build plugin, without restoring/mutating working files. Generated JS/CSS hashes matched the original baseline. It was served on port 5175; the optimized build on 5174. Both used production builds, the same Vite preview server and compression behavior, fresh Chrome profiles, disabled cache, 1100 px height, no throttling, and the same original API configuration. The comparison isolates the route/header/font changes before the final API-default correction. External font/service responses and background host load still introduce noise; a single pair does not establish statistical significance.

| Metric | Desktop before | Desktop optimized | Mobile before (390 px) | Mobile optimized |
|---|---:|---:|---:|---:|
| HTML TTFB | 26.2 ms | 15.6 ms | 6.5 ms | 8.9 ms |
| CSS duration | 20.8 ms | 25.9 ms | 14.6 ms | 15.1 ms |
| JS duration | 48.7 ms | 63.0 ms | 37.4 ms | 37.4 ms |
| DOMContentLoaded | 203.1 ms | 167.4 ms | 195.2 ms | 154.1 ms |
| Load event | 206.1 ms | 171.9 ms | 198.2 ms | 154.3 ms |
| Observed LCP | 844 ms | 1,792 ms | 1,320 ms | 1,280 ms |
| Observed CLS | 0 | 0 | 0 | 0 |
| Completed resource transfer sum | 2,028,374 B | 2,008,773 B | 2,028,374 B | 2,008,773 B |

These observations show lower DCL but no consistent LCP/static-duration improvement; desktop LCP was worse in the paired optimized sample. Do not attribute a transport fix or guaranteed performance win to this patch. All paired runs had six API failures and displayed the catalogue error state, so they are shell/hero measurements, not full successful-shop benchmarks. The completed resource transfer sum excludes HTML, pending resources and cross-origin resources whose timing sizes are hidden; it is **not total page transfer**.

A separate final-build desktop run after the API-default correction measured TTFB **12.4 ms**, DCL **167.4 ms**, load **169.9 ms**, LCP **724 ms**, CLS **0**, again with six API failures (this time due to the correct API rejecting the preview origin). It is not a production before/after result. A final production comparison requires approved deployment; none occurred.

### Checks and remaining requirements

- `npm.cmd run build`: **pass**, Vite 5.4.8, 2,000 modules. Existing Browserslist metadata warning remains.
- `node --test tests/*.test.mjs`: **28/28 pass** (baseline 26/26).
- `npm.cmd run lint`: **fails with the original 8 errors + 1 warning**: four `any` annotations in `src/api/client.ts`, unused Package/formatPrice in ProductModal and ProductDetail, and a hook dependency warning in ProductModal. No new lint diagnostic in the optimized App/services. Targeted lint of App and main API service passes.
- `node node_modules/typescript/bin/tsc -b --pretty false`: **fails with six pre-existing diagnostics** in ProductModal, ProductDetail and vite.config.ts (unused declarations and missing Node `process` types). The pre-existing unused React import in App was removed. Build succeeds because Vite transpilation is distinct from type checking.
- Chrome desktop/mobile existing browser scenarios: **pass** for routes, menu/contact controls, no horizontal overflow, retained computed glass filters, and 225 transition frames each. A fixture-backed desktop run additionally rendered a product and opened/closed its enquiry dialog with p95 frame interval 16.8 ms in that sample. This is a functional test, not a controlled rendering benchmark.
- Final fixture-backed **desktop and mobile** runs also pass direct `/products/fixture-product`, `/contact` and `/cocopeat-specs?q=fixture` navigation. The legacy route resolves to `/about?q=fixture#cocopeat-expertise`; each resolved page has exactly one main landmark and no horizontal overflow. Later smoke samples had p95 frame intervals of 133 ms desktop and 300 ms mobile, so rendering responsiveness is variable and remains a profiling opportunity; do not select the earlier 16.8 ms sample as proof of a rendering improvement.
- Firefox automated check: **failed to connect to WebDriver BiDi debugger** (`readyState` 0 instead of 1); not a website compatibility verdict. Safari/Edge and INP remain unmeasured. Lighthouse is not installed. Do not claim their compatibility/performance targets have been achieved.
- Docker CLI is present but daemon is unavailable. Caddy adaptation, container health/routing/header behavior and cold starts require validation on a Docker-enabled machine or approved staging deployment. No new Caddy syntax beyond an existing-style header directive is introduced.
- `git diff --check`: **pass**. No deployment/remote mutation performed.

Priority remaining work: independent-network/CDN-versus-frontend-origin diagnosis; inspect actual Railway Serverless/resource/region settings; validate container and successful-catalogue browser timing; create responsive hero images and assess deferred background scenes while preserving decoded crossfades; profile real glass rendering before reducing visual quality; measure representative interactions/INP and Lighthouse under documented conditions. Public catalogue caching or pagination changes require a separate backend/data review; existing preflight caching needs no speculative refactor.

### Reproduce browser audits

Start `npm.cmd run preview -- --host 127.0.0.1 --port 5174 --strictPort`, then:

```powershell
node scripts/measure-page-load.mjs http://127.0.0.1:5174/ outputs/performance/local-desktop.json
node scripts/measure-page-load.mjs http://127.0.0.1:5174/ outputs/performance/local-mobile.json 390
node tests/chromium-performance.browser.mjs --fixture-api
node tests/chromium-performance.browser.mjs --fixture-api --mobile
$env:AUDIT_PROTOCOL = 'http2'
node scripts/measure-page-load.mjs https://vhnglobal.com/ outputs/performance/production-http2.json
Remove-Item Env:AUDIT_PROTOCOL
```

For another Chromium installation, set `CHROME_PATH`. For transport phases use curl `-w` fields `time_namelookup`, `time_connect`, `time_appconnect`, `time_starttransfer`, `time_total`, `http_version`, `http_code`, and `size_download`; capture headers with `-D`. Use an HTTP/2/3-capable curl for protocol comparison; this machine's curl does not have those capabilities. Repeat exact URLs rather than adding cache-busting query strings, and distinguish complete responses from diagnostic timeouts.
