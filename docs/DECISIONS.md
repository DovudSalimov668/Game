# Decisions log

`GAME_PROMPT.md` is kept exactly as written. When a decision changes or clarifies the spec,
it's recorded here instead, and this file wins where the two disagree.

| #   | Phase | Topic              | Spec said                  | Decision                                           | Why                                                                                                                                                |
| --- | ----- | ------------------ | -------------------------- | -------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | 0     | TypeScript version | TypeScript, `strict: true` | Pin **TypeScript 6.0**                             | TypeScript 7 (the Go rewrite) isn't supported by typescript-eslint yet (needs `< 6.1`). Revisit when it is.                                        |
| 2   | 0     | Error event name   | S→C `error`                | **`serverError`**                                  | Older Socket.IO versions reserved `error` for internal use; a separate name keeps game errors apart from connection errors.                        |
| 3   | 0     | Crouch key         | "Ctrl / C-hold option"     | **Hold C** to crouch. Ctrl is not used for crouch. | Ctrl+W (crouch while walking forward) closes the browser tab, and a web page can't block that shortcut. Ctrl+S / Ctrl+D also open browser dialogs. |
| 4   | 0     | Collection log key | C                          | **L**                                              | C is now crouch.                                                                                                                                   |
| 5   | 1     | Third-person (V)   | V toggles 1st/3rd person   | **Deferred to Phase 2**                            | Third person needs a player model to look at; characters arrive with multiplayer in Phase 2. Phase 1 is first-person only.                         |
| 6   | 1     | Player collider    | (not specified)            | **Axis-aligned box** (0.6 × 1.75 m), not a capsule | The mall is all axis-aligned boxes; box-vs-box is exact, cheap and easy to make identical on client and server.                                    |
| 7   | 1     | Mall seed source   | Server picks the seed      | **`?seed=` in the URL** until Phase 2              | There's no shared game session yet. From Phase 2 the server chooses the seed and sends it with the round.                                          |
| 8   | 1     | Mall lighting      | (not specified)            | **Faked**: unlit panels + glow decals, no shadows  | Real-time lights cost every pixel per light, and shadow maps would dominate the frame on integrated GPUs. About 100 draw calls for the whole mall. |

## Controls after these decisions

Only the changed keys are listed; everything else stays as in Section 9.2 of the spec.

| Key      | Action                                                                           |
| -------- | -------------------------------------------------------------------------------- |
| C (hold) | Crouch (quieter, smaller hitbox)                                                 |
| L        | Collection log                                                                   |
| Ctrl     | Unbound by default (rebindable in Phase 9 settings, with a warning about Ctrl+W) |
