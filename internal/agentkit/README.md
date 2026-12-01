# agentkit — bundled agent SDK

This directory holds the agent harness that powers Hercules. It is **vendored
source**, compiled as part of this module (`github.com/theusamaaslam/hercules/internal/agentkit`),
not a remote dependency: the build fetches nothing from any external repository
to produce it.

The code was imported from the Apache-2.0 agent SDK that the original project
depended on, at version v0.4.11, and is maintained here from now on. Only the
non-test sources of the packages the server actually uses were imported
(`agentcore`, `compaction`, `coordinator`, `harness`, `hook`, `llm`, `mcp`,
`memory`, `noa`, `noaadapter`, `permission`, `plan`, `skill`, `subagent`,
`tool`, `transcript`); the upstream `cmd/`, `examples/` and `_test.go` files
were not carried over.

`LICENSE` in this directory is the original **Apache License 2.0** text with its
copyright notice and must be kept intact — it covers this subtree, not the
AGPL-3.0 that covers the rest of the repository. One package inside it is
narrower still: `noa/` contains parts ported from an MIT-licensed project, whose
notice is kept in `noa/THIRD-PARTY-NOTICES`. See the root `NOTICE` for the
licence map.

Local changes to this subtree are tracked in the root `CHANGELOG.md`.
