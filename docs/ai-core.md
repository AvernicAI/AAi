# AAi AI Core

AI Core is an opt-in, local cache that learns which file-discovery tools usually complete in a workspace. Desktop chat, the IDE chat, and the CLI share the same AAi backend; no Freebuff install or account is needed.

Set `"experimental": { "aai_ai_core": true }` in your AAi config. Run `aai ai-core [workspace-directory]` on the machine running the AAi service to inspect the counts. An empty array means there are no readable observations for that exact workspace directory. Set the flag to `false` to stop learning and recall.

## What it learns

AAi first finds tools and skills relevant to the request, using the list the current session already has permission to see. If two results are equally relevant, the cache favors tools with a history of successful execution. It needs three observations per tool before using its history. Counts roll down after 256 observations so older outcomes do not dominate forever. A completed call means the tool returned normally, not that its result was correct or helpful.

Only `read`, `glob`, and `grep` outcomes are recorded. The cache stores counts under `aai-ai-core-v1` inside the AAi state directory (`aai debug paths state`). It does not store prompts, conversations, raw workspace paths, tool inputs, outputs, or credentials. It does not cache file contents, reuse model responses, change permissions, or run a tool on its own. Missing or unwritable cache files do not block a session.

## Ideas reviewed from Freebuff

| Freebuff feature                                                       | AAi decision                                                                                                                                                         |
| ---------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| AI Core recall and outcome reinforcement (`desktop/server/ai-core.ts`) | Adapted as permission-filtered capability recall with local outcome counts. No Freebuff user data or source code is imported.                                        |
| Memory graph and workspace scan                                        | Consider opt-in, user-authored notes next. Keep project boundaries and provide a way to inspect and remove notes before enabling recall.                             |
| Snapshots and import/export                                            | Defer until useful for user-authored notes. Validate imported data and preview it before it can reach model context.                                                 |
| Ideas from other CLIs                                                  | Review source and license, record a concrete use case, and ship through ordinary code review and tests. No automatic downloads, plugin installs, or source rewrites. |
