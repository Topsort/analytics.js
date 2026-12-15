# Changelog

All notable changes to this project will be documented in this file.

The format is loosely based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).
We follow the format used by [Open Telemetry](https://github.com/open-telemetry/opentelemetry-python/blob/main/CHANGELOG.md).

## Version 2.13.1 (2026-12-15)

### Fixed

- The `tsuid` user ID cookie is set on the root path (`path=/`). It was written without a path, so the browser scoped it to the folder of the first page visited (for example `/producto`), and pages outside that folder created a second ID. Clicks and impressions on product pages then carried a different `opaqueUserId` than purchases, so purchases were not attributed ([#511](https://github.com/Topsort/analytics.js/pull/511))
- A shopper's existing ID is kept. Copies of the cookie left on narrower paths by earlier versions are removed on every path the page matches. When a root cookie exists its ID wins, otherwise the old ID moves to the root path. `setUserId` and `resetUserId` remove those copies too, and `resetUserId` now honours `cookieName` ([#513](https://github.com/Topsort/analytics.js/pull/513))
- The same ID is written back on each page load, so the cookie expires one year after the last visit and Safari, which caps cookies set by scripts at 7 days from the last write, keeps it for returning shoppers ([#513](https://github.com/Topsort/analytics.js/pull/513))
- README: where the `tsuid` cookie is stored, which ID wins, and the rolling expiry ([#511](https://github.com/Topsort/analytics.js/pull/511), [#513](https://github.com/Topsort/analytics.js/pull/513))

## Version 2.13.0 (2026-12-02)

### Added

- Offsite ad landing clicks. With `window.TS.offsiteClicks` enabled, a landing from an OpenAI Ads link (`utm_source=openai`, `click_id` and `externalCampaignId` in the URL) sends one click with `channel: "offsite"`, `externalCampaignId` and `dspMetadata.oppref` for the product returned by the new `window.TS.getLandingProductId(landingUrl)`. The landing URL and time come from the page's navigation timing, so a library loaded late still reports it, and a landing is sent once across reloads ([#488](https://github.com/Topsort/analytics.js/pull/488))
- README: "Offsite Ad Clicks" section and the two new `window.TS` options ([#488](https://github.com/Topsort/analytics.js/pull/488))

## Version 2.12.2 (2026-11-24)

### Fixed

- Events are sent as soon as they are queued. Before, they waited on a 250 ms timer that a navigation cancelled, so clicks that navigate away were sent late or never. Events stored by a previous page are sent on load, and events in flight are kept out of storage so another tab or the next page does not send them again ([#467](https://github.com/Topsort/analytics.js/pull/467))
- Retries back off from the last attempt instead of from when the event was queued ([#467](https://github.com/Topsort/analytics.js/pull/467))
- Network errors, timeouts and 5xx responses with a non-JSON body (for example an HTML 502 from a proxy) are retried instead of dropping the event, through `@topsort/sdk` 0.6.2 ([#456](https://github.com/Topsort/analytics.js/pull/456))
- README: which event failures are retried, and immediate sending ([#467](https://github.com/Topsort/analytics.js/pull/467))

## Version 2.12.1 (2026-10-16)

### Fixed

- `vendorId` in `data-ts-items` is sent to Topsort on purchase items. It was parsed but dropped from the request, so halo attribution never received it ([#434](https://github.com/Topsort/analytics.js/pull/434))
- README: the bundler example sets `window.TS` in its own module imported before the library, and the script tag example uses the standalone `dist/ts.iife.js` ([#432](https://github.com/Topsort/analytics.js/pull/432))

## Version 2.12.0 (2026-10-15)

### Fixed

- Elements whose `data-ts-*` attribute is an empty string are ignored instead of reported ([#418](https://github.com/Topsort/analytics.js/pull/418))
- Fall back to a random event id when `createObjectURL` throws ([#417](https://github.com/Topsort/analytics.js/pull/417))
- Publishing to npm works again through trusted publishing ([#425](https://github.com/Topsort/analytics.js/pull/425)). 2.10.0 was never published to npm and 2.11.0 on npm contains the 2.9.0 build, so this is the first npm release with render events (2.11.0) and the 1-second viewability dwell (2.10.0)
- `npm pack` and `npm publish` rebuild `dist/` first (`prepack`), so a manual publish cannot ship a stale bundle ([#425](https://github.com/Topsort/analytics.js/pull/425))
- The release workflow fails early when the tag does not match the `package.json` version ([#425](https://github.com/Topsort/analytics.js/pull/425))
- README: `data-ts-items` examples use the keys the library reads (`product`, `quantity`, `price`) ([#426](https://github.com/Topsort/analytics.js/pull/426))

## Version 2.11.0 (2026-09-21)

### Added

- Render events: report when a sponsored ad is inserted into the page, regardless of visibility, separate from impressions ([#391](https://github.com/Topsort/analytics.js/pull/391))
- Bumped `@topsort/sdk` to 0.5.0, which adds render event support

### Dependencies

chore(deps-dev): bump vitest from 4.1.0 to 4.1.11 in #388

## Version 2.10.0 (2026-09-10)

### Added

- Impressions now require a continuous 1-second dwell (≥50% visible, per the [IAB/MRC viewability standard](https://support.google.com/admanager/answer/4524488)) before being reported, instead of firing the instant the intersection threshold is crossed ([#382](https://github.com/Topsort/analytics.js/pull/382))
- The dwell timer pauses while the tab is hidden and re-confirms visibility before resuming, so backgrounded tabs don't count toward viewability ([#382](https://github.com/Topsort/analytics.js/pull/382))

## Version 2.9.0 (2026-08-11)

### Added

- Impressions are gated on real visibility: an element must be both in the viewport and actually painted (not `display:none`, `visibility:hidden`, `opacity:0` or `content-visibility:hidden`) before an impression is reported. Reveals that change no geometry, such as a mega-menu toggled via `visibility`, are picked up by a short poll
- `window.TS.gatedImpressions` signals to other Topsort libraries that visibility gating happens here, so a bid can be written to the DOM as soon as its auction resolves

### Dependencies

chore(ci): remove codecov integration in #379

## Version 2.8.0 (2026-04-15)

### Added

- Lazy token loading: events queue when no API token is set and drain automatically when `window.TS.token` is assigned later ([#360](https://github.com/Topsort/analytics.js/pull/360))
- Interactive playground for testing the analytics library ([#359](https://github.com/Topsort/analytics.js/pull/359))

### Fixed

- Add `lang` attribute to HTML elements for a11y compliance ([#355](https://github.com/Topsort/analytics.js/pull/355))
- Configure jsdom for Node.js 25+ localStorage compatibility

### Tests

- New queue tests for memory store fallback and error handling ([#358](https://github.com/Topsort/analytics.js/pull/358))

## Version 2.7.0 (2025-01-23)

### Added

- Add IIFE bundle for legacy systems that don't support ES modules

## Version 2.4.0 (2024-09-05)

### Added

- Adds the use of @topsort/sdk for reporting events by @barbmarcio in ([#275](https://github.com/Topsort/analytics.js/pull/275))

### Fixed

- Fix truncation of `seenEvents`
  ([#282](https://github.com/Topsort/analytics.js/pull/282))
- Fix id of purchase events
  ([#283](https://github.com/Topsort/analytics.js/pull/283))

### Dependencies

chore(deps): Bump @topsort/sdk from 0.2.0 to 0.3.1 by @barbmarcio in ([#285](https://github.com/Topsort/analytics.js/pull/285))

## Version 2.3.1 (2024-04-11)

Patch release to fix tags

## Version 2.3.0 (2024-04-11)

### Added

- feat: add location.search to default event path by @jbergstroem in #243

### Dependencies

security(deps-dev): Bump express from 4.18.2 to 4.19.2 by @dependabot in #237
chore(deps): bump codecov/codecov-action from 4.1.0 to 4.1.1 by @dependabot in #240
security(deps-dev): bump vite from 4.5.2 to 4.5.3 by @dependabot in #241
chore(deps-dev): bump @typescript-eslint/eslint-plugin from 6.5.0 to 7.0.0 by @dependabot in #239

## Version 2.2.1 (2024-03-15)

### Added

- Remove node engine requirement from package.json

## Version 2.2.0 (2023-11-13)

### Added

- support passing `additionalAttribution`

### Refactor

- Stop publishing to codebuild/s3
- Update dependencies

## Version 2.1.0 (2023-08-30)

### Added

- Use vite/esbuild to compile libraries
- Enabled coverage for tests
- Increase test coverage for reporter.ts
- Export ESM version of the library
- Export types

### Changed

- Use React 18 features in end to end tests

### Refactor

- Replaced `npm` with `pnpm`
- Replaced `jest` ecosystem with `vitest`
- Replace `nock`/`isomorphic-fetch` with `msw`

## Version 2.0.0 (2023-07-13)

### Changed

- Remove usages of `data-ts-auction` as that only works when using API v1
- When specifying purchases, the price must now be specified as a float in the marketplace currency (i.e. USD) instead of cents.

### Refactor

- Use [Events API v2](https://docs.topsort.com/reference/reportevents-2)

## Version 1.0.6 (2023-07-13)

### Fixed

- Fix parsing of user cookie
  ([#182](https://github.com/Topsort/analytics.js/pull/182))
