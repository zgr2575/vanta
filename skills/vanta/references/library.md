# Find a motion component by its job

Start with the action on the active storyboard row. A buyer who needs to
see which line changed might benefit from a camera move, a targeted UI state
or a clean cut. Search the installed library for one approach at a time.

```sh
node "$SKILL/scripts/library.mjs"
node "$SKILL/scripts/library.mjs" screenshot
node "$SKILL/scripts/library.mjs" --category camera
node "$SKILL/scripts/library.mjs" --show screenshotFocus
```

Substitute a name from a search result for `screenshotFocus`. No query
lists runtime exports by category. Keywords match names, descriptions and
declarations, including option types. Combine terms to narrow the search.
Use `--category` to filter or disambiguate a name.

| Category | Question to ask before choosing |
| --- | --- |
| `type` | Which word must remain readable through the change? |
| `ui` | What real interaction does the viewer need to follow? |
| `turns` | Which feature of the outgoing frame leads into the next? |
| `camera` | What sends the eye to the new location? |
| `objects` | Would a change of angle reveal something important? |
| `filaments` | Could the product's data or geometry become a moving drawing? |
| `effects` | What should stand out, and when can the emphasis end? |
| `timing` | Which action sets the pace for the rest of this move? |
| `audio` | Which contact or change of state should the viewer hear? |

`--show` returns the import, signature, directly referenced kit types and
available example and documentation paths. Check the return type before
placing it in a scene. Adapt ids, scale, color and local timing to the shot.
Read the linked guide for any assumptions about fonts, assets or frame rate.
Keep the component only if it improves the action or the handoff. Inspect
the entry, contact and settled frame as part of the usual section review.

Run from a project with `@zgr2575/vanta` installed or from a Vanta checkout.
The helper reads declaration files and Markdown without importing the kit.
In an unbuilt checkout it can read top-level named exports from source.
Source signatures may lack inferred types. Type-check the scene before use.
