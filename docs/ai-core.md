# AAi AI Core

AI Core pairs a workspace Memory Bank with an opt-in cache that learns which file-discovery tools usually complete. Desktop chat, the IDE chat, and the CLI share the AAi backend. No Freebuff install or account is needed.

## Memory Bank and graph

Open **Settings → AI Core** or search for **AI Core** in the command palette. The
current chat supplies the server and workspace when available. Otherwise,
choose a connected server and enter the workspace path on that server.

Add memories, lessons, mistakes, and topics by hand. Pin important notes,
link related notes, or use **Link related topics** to connect notes that
contain all the words in an existing topic title. **Test recall** shows the
notes that match a sample prompt without saving the prompt or calling a model.
The graph draws the first 24 notes; the searchable list includes every note.

Notes are stored in the selected AAi server's database, scoped to the exact
workspace. The Memory Bank does not scrape chats, terminals, or files. With
`aai_ai_core` enabled, chat can send up to six notes to the selected model
provider as context, with pinned notes first, for chats in a workspace on that
server's filesystem. Do not put secrets in notes.

## Enable and inspect AI Core

Set `"experimental": { "aai_ai_core": true }` in your AAi config. Run `aai ai-core [workspace-directory]` on the machine running the AAi service to inspect the counts. An empty array means there are no readable observations for that exact workspace directory. Set the flag to `false` to stop learning and recall.

## What it learns

AAi first finds tools and skills relevant to the request, using the list the current session already has permission to see. If two results are equally relevant, the cache favors tools with a history of successful execution. It needs three observations per tool before using its history. Counts roll down after 256 observations so older outcomes do not dominate forever. A completed call means the tool returned normally, not that its result was correct or helpful.

Only `read`, `glob`, and `grep` outcomes are recorded. The cache stores counts under `aai-ai-core-v1` inside the AAi state directory (`aai debug paths state`). It does not store prompts, conversations, raw workspace paths, tool inputs, outputs, or credentials. It does not cache file contents, reuse model responses, change permissions, or run a tool on its own. Missing or unwritable cache files do not block a session.

## Ideas reviewed from Freebuff

| Freebuff feature                                                       | AAi decision                                                                                                                                                         |
| ---------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| AI Core recall and outcome reinforcement (`desktop/server/ai-core.ts`) | Adapted as permission-filtered capability recall with local outcome counts. No Freebuff user data or source code is imported.                                        |
| Memory graph and workspace scan                                        | Adapted the graph, typed notes, manual links, and topic organization. No automatic file, shell, or chat scanning. |
| Snapshots and import/export                                            | Defer until useful for user-authored notes. Validate imported data and preview it before it can reach model context.                                                 |
| Ideas from other CLIs                                                  | Review source and license, record a concrete use case, and ship through ordinary code review and tests. No automatic downloads, plugin installs, or source rewrites. |
