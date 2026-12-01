# Changelog

All notable changes to this project are documented in this file. The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [Unreleased]

### Changed

- **Renamed distribution: Hercules.** The product, Go module path (`github.com/theusamaaslam/hercules`), binary, service and container name (`hercules`), database and database user (`hercules`), environment-variable prefix (`HERCULES_*`), web console and bundled agent SDK (`internal/agentkit`) were renamed to match. The compose files that pulled a registry image were removed: the container image is now built locally from the checkout as `hercules:local`. No functional change.

## [0.7.0] - 2026-11-21

Agent-driven traffic capture (SOCKS5, transparent TCP and raw UDP), operator tampering hooks with their admin panel, agentic injection and proof hardening, LLM context telemetry and the worker cache-prefix split, capture-proxy rewrite rules, HAR import and export, and a security batch across the interception gate, sessions, logs, the workspace file API and the model endpoint probe.

- Traffic capture: opt-in SOCKS5 `CONNECT`, transparent TCP and raw UDP recording, each with bounded storage and the existing target gate and egress governor.
- Traffic tooling: opt-in constrained Go tampering hooks with an admin panel, version history, rollback and dry-run; capture-proxy rewrite rules; HAR 1.2 import and export; stream direction filtering and request replay.
- Autonomy and context: concurrent multi-LLM worker rotation, hierarchical task and intent budgets that survive a restart, the coverage ledger, tool RAG, fact provenance, an opt-in LLM context-size telemetry table and an opt-in worker cache-prefix split.
- Security: secrets encrypted at rest with AES-256-GCM, per-message nonce envelopes for target- and agent-derived text, `prove_goal` bound to live traffic evidence, request and response size bounds, symlink confinement for workspace and skills, and a target gate that records name-only pins behind a proxy.
