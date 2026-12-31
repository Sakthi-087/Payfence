# PayFence mobile quality standard

31 December 2026 — engineering acceptance criteria, not a claim of completed certification.

## Product decision

Build for native-grade **experience** rather than choosing a framework for prestige. Ship one mobile-first, directly installable web app initially (existing React/Vite frontend and existing Worker/Supabase backend). This is not a WebView wrapper or a store-distributed native binary. A platform feature that is unsupported must degrade gracefully; no promise of identical capability on every device. Keep the authenticated finance tracker online-only for now; an offline shell can be useful without retaining any personal records. Keep the existing public-launch locks and staging isolation.

If real usage or a required capability warrants app-store distribution, evaluate a secure native shell and a native-rendered cross-platform client against the same criteria. Only choose a full separate iOS/Android implementation when measured needs justify that cost. Reuse domain rules and validated API contracts where practical, without reusing cookie/session assumptions blindly in a native client. Establish appropriate secure auth, links, device lifecycle, privacy disclosures and store review in a separate release plan. App store distribution is not an automatic approval or quality certification.

## Quality stages (PayFence-specific, not industry certifications)

| Stage | Meaning | Status |
|---|---|---|
| A — functional responsive product | Core tracking, secure account lifecycle, usable phone layouts | Passed core staging checks; not public-launch approval |
| B — installed app experience | Standalone launch, home-screen icon, persistent mobile navigation, safe-area handling, mobile forms | Android standalone launch reported; iOS and comprehensive device ergonomics still open |
| C — native-grade interaction and reliability | Smooth predictable navigation, fast loading, safe network/OS lifecycle, accessible design and data integrity | Target before consumer launch; evidence incomplete |
| D — mature consumer product | Reliable reminders on supported channels, inclusive device coverage, maintainable releases, measurable real-user quality and recovery | Target after controlled testing and ongoing operations |
| E — platform-deep experience | Store distribution, system integrations and native-only features when useful and proven | Conditional, not a prerequisite for a high-quality tracking app |

## Acceptance matrix

For each release record commit/build ID, environment, device or emulator, OS/browser version, network conditions, pass/fail, and defects. Mark a criterion not applicable only with a reason; never infer a device pass from viewport emulation. Use fictional accounts in isolated staging, with live reminders off unless a separate controlled delivery test is authorized.

| Dimension | Required quality and verification | Baseline / gap |
|---|---|---|
| Visual system | Consistent typography, spacing, color, readable hierarchy, coherent loading/empty/error/success states, polished light appearance and an accessible dark theme if implemented; no artificial decoration or layout jump. | Existing branded responsive UI; real-device polish audit open. |
| Ergonomics | Frequent actions thumb-reachable, primary touch controls target 48×48 CSS px where practical (product target); 320–430 CSS px width without clipped actions, tablets/landscape, safe areas, zoom and long localized text. | Bottom nav, safe-area CSS, keyboard-aware modal sheets, explicit confirmation UI and earlier 320/390/768/1280 viewport checks; real keyboard, gesture inset and landscape tests open. |
| Navigation and lifecycle | Predictable system/browser back behavior, navigation history, active destination, focus return, scroll restoration where appropriate, preserved safe form state, sensible resume after background/lock, no sensitive data from prior sessions or accounts. | Workspace tabs and sheet dismissal now use scoped same-document history, with no account or draft content stored there; real-device back gestures and background/resume audit remain open. |
| Network resiliency | Branded offline cold-start experience after an initial online visit when supported; retry and recovery from disconnects/slow network/timeouts/5xx/session expiry; clearly label stale in-memory values; never present unconfirmed writes as successful. | App-level boot/refresh/retry and sign-out safeguards exist. Network-only generic home fallback and in-session offline notices are implemented; browser/device/hosted verification is still required. |
| Caching and updates | Cache only explicitly allowlisted public static fallback/resources if introduced; no API/auth/confirmation/private response caching, no account data in service-worker caches or persistent browser storage, no offline mutation queue by default. Respect Access redirects and auth boundary; version caches, test upgrades, rollback and sign-out/account switch. Confirm updated assets/old-tab behavior without interrupting a critical submission. | Network-only service worker is narrowly scoped to clean home GET navigations, has no cache storage or background sync, and passes through every HTTP response. Dedicated guard tests exist; the real hosted Access and physical-device verification are still open. |
| Responsiveness | Measure mobile field p75 LCP ≤2.5 s, INP ≤200 ms and CLS ≤0.1; use repeatable throttled lab tests before release, then privacy-preserving field measurements when enough real data exist. Maintain the existing checked bundle budget; investigate regressions, test mid/low-end phones and long lists, avoid unnecessary animations and respect reduced motion. | Bundle size checks and lazy workspace code exist; actual device/field latency and rendering measurements are not established. |
| Accessibility | WCAG 2.2 AA target: automated checks plus manual TalkBack/VoiceOver, keyboard operation, visible and unobscured focus, labels, contrast, status announcements, 200% text scaling and reflow. Provide non-gesture alternatives; never rely only on color. | Some accessible labels, reduced-motion styles and focus controls; full conformance not verified. |
| Authentication and privacy | Preserve RLS, secure session cookies, CAPTCHA, owner-only export, fresh reauthentication for deletion, session/account-switch isolation and no financial details or credentials in logs. Test cancelled/expired email links, autofill/password managers, browser reopen and shared-device flows; verify real inbox when available. | Extensive synthetic and human staging tests passed; provider delivery, production auth and privacy sign-off pending. |
| Data correctness and recovery | Correct currency/date/cycle behavior, transparent estimates, consent, safe imports/duplicate handling, server-confirmed mutations, deterministic recovery from ambiguous network writes (no blind retry), no cross-user writes; test large realistic datasets and boundary dates. | Core SQL/CRUD/CSV/renewal tests exist; interruption and device-time/time-zone coverage to expand. |
| System integration | Installed icon/splash/status-bar, device-appropriate install instructions, secure deep links, external link behavior, calendar export and private file sharing. Push, badges, biometrics/passkeys, widgets or background tasks only when user value, capability support, security and opt-in are proven. | Android home-screen evidence, manifest and calendar export implemented; other platforms/links and new integrations require validation. |
| Operational quality | Guarded deployments, version evidence, reproducible CI, privacy-safe error diagnostics, alerts, queue/DLQ controls, restore and rollback exercises, budget monitoring; no silent failed reminders. Define and measure service objectives during beta, never claim availability without evidence. | Staging operations/heartbeat, CI and synthetic restore evidence exist; production setup, actual provider delivery and operational gates remain open. |
| Product usefulness | Fast first-use success, clear subscription and renewal workflows, easy correction, easy opt-out/deletion/export, no misleading financial claims; usability-test actual tasks without coaching, then use feedback to prioritize. | Sample dashboard and first-subscription onboarding exist, no broad user usability study. |

## Execution order

1. **Foundation regression:** guard mobile account/auth flows; deploy the already CI-verified responsive CAPTCHA improvement to private staging only when the operator is ready. Confirm installed Android sign-in, form/keyboard and portrait/landscape layout.
2. **App shell and network:** implement and test safe offline fallback (static assets only), connectivity and recovery UX, suspend/resume plus interrupted mutation/account-switch tests. Keep all account operations online and do not relax Cloudflare Access or cache protected responses.
3. **Mobile interaction:** predictable system back/navigation, mobile form/sheet interactions, loading feedback, deep-link and external navigation behavior, consistent sizing. Test Android and iOS installed mode, including physical-device keyboard and assistive technologies.
4. **Performance and quality gates:** repeatable low-end-phone/throttled tests, accessible regression checks, real-device evidence, bundle and visual regression budgets. Add privacy-preserving error/performance measurements when permitted; field measures require actual field data. Measure first-subscription and renewal-review task completion.
5. **Controlled launch readiness:** verified inbox delivery, consent and notification behavior, fully reviewed privacy and security, operations/recovery/rollback readiness, and all separate [production gates](launch-status.md). Public production remains locked until agreed gates pass.
6. **Platform integration expansion:** assess store distribution and additional device capabilities against actual user needs, compatibility, ongoing cost, and security. Do not reopen the stack decision merely because a new framework is available.

### Minimum device and failure matrix

- Android: real low/mid-range phone and current supported Chrome, home-screen installed and ordinary browser; system back, keyboard, interrupted sessions, password manager and TalkBack.
- iOS: real iPhone with supported Safari and home-screen installation, keyboard/notch/gesture bars, text scaling, VoiceOver, email links and foreground resume.
- Browser emulation: 320, 360, 390, 430, 768 and 1280 CSS px plus landscape and enlarged text; slow mobile connection, offline during launch/load/mutation/logout, reconnect, expired session, provider/API errors, interrupted update, user switching. Desktop browser remains supported.
- Test add/edit/pause/delete, review renewal, duplicate import, preferences, export, sign-in/out and account deletion. Never test destructive paths using real customer data.
- Measure before claiming success; preserve screenshots and concise redacted evidence without private tokens or passwords. If real-device verification is unavailable, report it as open rather than passing by simulation.

## Offline resilience milestone (31 December 2026)

- Deployed configured builds register a small network-only service worker. After activation, a failed clean home navigation receives an embedded, generic branded 503 page with a retry link. First-ever offline visits, unsupported browsers, and navigations to account/email-link/API paths do not have this fallback. HTTP errors and Access responses are not transformed. No content is stored in Cache Storage, IndexedDB or an offline mutation queue. The worker script and home page request no-store; ordinary browser security policies remain in effect.
- Existing open sessions display a connection notice; in-memory records may be stale. New account writes are blocked when the browser reports offline and a transport-failed write is explicitly unconfirmed rather than automatically resent. Open subscription/import drafts remain in memory and can be cancelled; sign-out hides account data immediately even when disconnected. A browser claiming to be online is not proof the service is reachable.
- Verify on the private hosted Worker: initial online registration and activation, close/reopen from home screen in airplane mode, generic screen/no account data, reconnect/retry, offline form retention and no automatic replay, offline sign-out then retry, and anonymous Access challenge unchanged. Also check recovery/confirmation links, service-worker updates and rollback. Older active workers forward clean home requests without caching; allow the browser to activate updates normally. If the feature must be disabled on already-installed clients, ship an inert replacement at the same worker URL with a tested update/unregister path rather than assuming a deployment rollback immediately removes a service worker.
- Local unit tests exercise the worker's request allowlist, HTTP pass-through, private route exclusion and no-store fallback, and verify offline write guards. Browser regressions are included in CI. Real device and Cloudflare Access interoperability are not yet verified by this milestone.

## Native interaction milestone (31 December 2026)

- Workspace destinations use same-document Back/Forward navigation while preserving the clean home URL. A per-mount opaque identifier isolates history entries from prior workspaces. History never contains account identity, subscription IDs, amounts or form drafts. Fresh tab navigation focuses the heading; history restoration retains the last in-memory scroll position per tab where possible. Skip links do not create extra history entries.
- Opening a sheet adds a history step: Back dismisses an idle sheet, Forward never restores a discarded form, and an in-flight write blocks same-document dismissal. Outside taps no longer dismiss forms; explicit Close, Cancel, Escape and Back remain available when idle. This is not an OS-wide navigation lock: leaving the document, terminating the app or losing connectivity can still interrupt an operation. In-flight network results remain subject to the existing unconfirmed-write and session-boundary safeguards.
- Mobile sheets use VisualViewport measurements where supported to adapt to the software keyboard and scroll the focused control into view, with normal CSS fallback when unsupported or pinch-zoomed. A brief sheet entrance respects reduced-motion settings. Physical Android/iOS keyboard and gesture behavior still need verification.
- Renewal confirmation now shows the current and next expected date in an accessible sheet, with no mutation until explicit confirmation. Subscription removal has its own explicit in-app confirmation, and keeping the record preserves the open draft. Neither operation changes a third-party provider's billing. A changed renewal record observed by the client prevents stale confirmation; this is not a server-side concurrency guarantee.
- The local build, compressed bundle checks, 252 non-browser automated tests and staging deployment dry run passed. New browser regressions cover history, modal safety, synthetic keyboard geometry and confirmation cancellation; Windows/Linux CI and real hosted/device verification are separate evidence.

## Dashboard quality milestone (31 December 2026)

- Monthly equivalents, upcoming actual charges, review counts and category totals use a single memoized snapshot for the selected currency and UTC date. The date refreshes at most every 30 seconds while open and immediately on foreground/focus; a cached formatter per supported currency and one date formatter avoid repeated formatter construction. No rates or currencies are combined.
- Full subscriptions and renewal queues initially render up to 50 items, progressively revealing another 50 with an explicit accessible control. Search/filter still evaluate all loaded rows (up to the existing account quota); result counts report how many are visible, a clear-search control restores focus, and filter changes reset the visible window. This is DOM reduction, not server pagination or a measured latency claim.
- The dashboard has a clearer spend hierarchy, review emphasis, relative dates for today/tomorrow, static loading placeholders, stronger visible search focus, improved control borders and 48px primary workspace targets at phone widths. Existing stale-data notices, session handling and explicit confirm controls remain unchanged. The light appearance is intentional; dark theme is deferred until it can be verified across the whole app.
- Regression tests cover currency/date/cycle boundaries, formatting, progressive reveal, search of later records, keyboard clearing, filter reset and mobile reflow. They are not a WCAG conformance audit or actual phone performance measurements. Full physical-device, zoom, screen-reader and hosted release verification remain required.

## Batched release policy

Accumulate meaningful improvements and run local/CI checks before one guarded private staging release. Record the latest deployed revision separately from the latest *fully* verified revision. Do not repeat a deployment for a network-interrupted post-release verification: after checking the deployed build, use the repository's existing verification-only mode or the focused remaining check as appropriate. Keep Cloudflare Access, empty synthetic staging, live email disabled and all public production gates unchanged. Save a consolidated phone checklist for the next milestone; never claim a device pass from browser emulation.

## References

- [Web Vitals and field thresholds](https://web.dev/articles/vitals)
- [W3C WCAG 2.2](https://www.w3.org/TR/WCAG22/)
- [W3C target size minimum](https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum)
- [W3C reflow](https://www.w3.org/WAI/WCAG22/Understanding/reflow)
- [PWA compatibility and installation](https://web.dev/learn/pwa/progressive-web-apps)
- [PWA capabilities and feature detection](https://web.dev/learn/pwa/capabilities)
- [History API state and traversal](https://developer.mozilla.org/en-US/docs/Web/API/History_API)
- [VisualViewport API](https://developer.mozilla.org/en-US/docs/Web/API/VisualViewport)

The above is a maintained product quality contract, not a declaration that these targets already passed. Review after each staging milestone and before any new platform investment.
