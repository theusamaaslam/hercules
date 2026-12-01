# Changelog

All notable changes to this project are documented in this file. The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [Unreleased]

### Changed

- **Renamed distribution: Hercules.** The product, Go module path (`github.com/theusamaaslam/hercules`), binary, service and container name (`hercules`), database and database user (`hercules`), environment-variable prefix (`HERCULES_*`), web console and bundled agent SDK (`internal/agentkit`) were renamed to match. No functional change.

## [0.1.0] - 2026-12-01

First release under the Hercules identity. Functionality is unchanged from the upstream
platform this distribution is based on; the product, its packaging and its interface are not.

### Added

- **Published container image.** `ghcr.io/theusamaaslam/hercules` is built from this
  repository on every `v*` tag for linux/amd64 and linux/arm64, with build provenance and a
  CycloneDX SBOM. `docker-compose.image.yml` runs the whole stack from it in one command, with
  state in named volumes.
- **Table density preference.** A `data-density` attribute on the root element re-spaces every
  table row and chip through CSS custom properties (`--row-h`, `--head-h`, `--cell-x`,
  `--cell-y`, `--chip-h`); compact mode saves roughly 800px per 100-row table. Persisted like
  the theme, and applied before hydration.
- **Severity design tokens.** Five anchors with matched ink, tinted-surface and edge variants,
  plus five run-state tokens, so severity and run state no longer depend on hardcoded colour
  classes. Every pair clears WCAG AA at small sizes.
- **Dockerfile and compose validation in CI**, and a release job that publishes the image.

### Changed

- **New visual identity.** "Editorial instrument": a warm paper canvas separated from white
  panels by a hairline, ink-black actions, copper reserved for focus, links and evidence, and
  severity as the only saturated colour family. Eleven-step type scale, two shadow recipes, a
  motion vocabulary and a `prefers-reduced-motion` block.
- **Regrouped navigation.** 21 flat sidebar items became 6 destinations plus expandable Records
  and System groups, with Approval Records promoted to a top-level row. Every route is unchanged.
- **All 57 UI primitives restyled** onto the token layer without changing one export, prop or
  `data-slot`.
- **Findings, traffic, transcript and coverage redesigned.** Findings rows carry a severity rail
  and an inline evidence strip that marks a finding with no bound proof as unproven; traffic is a
  list-and-detail inspector instead of a modal; the transcript renders answers, reasoning and tool
  calls as three tiers on one run spine, with failures that cannot be collapsed; the coverage
  graph gained a ledger view as its default.
- **Honest loading and error states.** A failing backend no longer renders as zeros or "no
  findings", a 500 on a finding no longer reads as "not found", and the first paint is a
  skeleton rather than a blank page.
- **All five colour themes preserved**, each mirroring its existing palette onto the new tokens.

### Fixed

- `text-primary-foreground` was silently dropped wherever a custom type step followed it in a
  merged class list (notably `size="sm"` buttons), which made primary button labels unreadable in
  both light and dark mode.
- The root route served a Next error document instead of redirecting.
- The low-severity chip's outline was 1.28:1, effectively invisible.
- Both graphs ignored dark mode and painted a light canvas.
- Two literal NUL bytes in `exploration-graph.tsx` made the file unreadable to text tooling.

## [0.7.0] - 2026-11-21

Agent-driven traffic capture (SOCKS5, transparent TCP and raw UDP), operator tampering hooks with their admin panel, agentic injection and proof hardening, LLM context telemetry and the worker cache-prefix split, capture-proxy rewrite rules, HAR import and export, and a security batch across the interception gate, sessions, logs, the workspace file API and the model endpoint probe.

- Traffic capture: opt-in SOCKS5 `CONNECT`, transparent TCP and raw UDP recording, each with bounded storage and the existing target gate and egress governor.
- Traffic tooling: opt-in constrained Go tampering hooks with an admin panel, version history, rollback and dry-run; capture-proxy rewrite rules; HAR 1.2 import and export; stream direction filtering and request replay.
- Autonomy and context: concurrent multi-LLM worker rotation, hierarchical task and intent budgets that survive a restart, the coverage ledger, tool RAG, fact provenance, an opt-in LLM context-size telemetry table and an opt-in worker cache-prefix split.
- Security: secrets encrypted at rest with AES-256-GCM, per-message nonce envelopes for target- and agent-derived text, `prove_goal` bound to live traffic evidence, request and response size bounds, symlink confinement for workspace and skills, and a target gate that records name-only pins behind a proxy.
