# Give an agent the tools to check its work

Run from a built checkout with `node dist/src/cli.js`, or use the installed
`vanta` binary. The skill and server are independent. The skill covers
storyboards, shot direction, section reviews, motion and delivery. The MCP
server returns measurements and images without granting a render tool the
ability to run TypeScript.

## Install the skill in a project

```sh
npx vanta skill --install .agents/skills
```

This creates `.agents/skills/vanta` and refuses to overwrite an existing
directory. Point the flag at the skills folder your agent uses. To read the
instructions or find the package copy without writing files, run
`npx vanta skill`. The [entry point](../skills/vanta/SKILL.md) links to the
full review process and standalone helpers. For new films, put a
[hook](../skills/vanta/references/hooks.md) on the storyboard. The first
review produces a silent opening preview and timed frames. Acceptance
requires a separate observation about what earns the viewer's attention.
The tool repeats that observation at the planned payoff and final review.

A useful starting request is “Use Vanta to storyboard a six-second product
demo. Show the input, the edit and the result. Build and review each section
in order. Save the section evidence and tell me what changed after review.”

For a SaaS explainer or launch you can just name the product and target
duration. The agent follows the [campaign workflow](../skills/vanta/references/campaign.md),
researches the product, collects UI references and chooses a story. The
[capture helper](../skills/vanta/references/research.md) uses an optional
local browser and Playwright Core for static public pages. Interactive or
signed-in screens need an authorized browser session or supplied assets.
The campaign board records a source, a proof section and its capture or
a documented reason for reconstruction. For a capture, the review tool
checks that the planned file is scheduled at the proof frame. For a
[rebuilt interface](../skills/vanta/references/interface.md), it can pin
the reference file and check the bounds of named native layers at that
frame. A reviewer still needs to inspect the picture, check for occlusion
and verify the claim. The creative workflow runs in
your agent. Installing the skill does not start a model or a paid service.

## Connect the MCP server

Run `vanta mcp --root /absolute/path/to/project` over stdio. Here is a sample
client entry for a local installation. Substitute real absolute paths.

```json
{
  "mcpServers": {
    "vanta": {
      "command": "node",
      "args": [
        "/project/node_modules/@zgr2575/vanta/dist/src/cli.js",
        "mcp", "--root", "/project"
      ]
    }
  }
}
```

Use a dedicated, trusted project directory. The server checks file paths
against its root and accepts JSON only. Asset paths must also stay inside.
Native fonts, images and video still go through local decoders. Keep
untrusted or oversized inputs out of the workspace.

| Tool | Arguments | Result |
| --- | --- | --- |
| `check` | `file`, optional `at` | First occurrence of each layout or asset issue |
| `inspect` | `file`, optional `at` | Measured boxes, opacity and text |
| `sheet` | `file`, optional `count` | PNG of frames across the project |
| `strip` | `file`, optional `at` and `count` | PNG of consecutive frames |
| `still` | `file`, optional `at` | Full-resolution PNG |
| `diff` | `file` and `other` | Property and order changes by layer id |
| `compare` | `file`, `other`, optional `at` and `threshold` | Changed pixel counts and affected frame ranges |

Use root-relative names and a string such as `"42"` or `"1.4s"` for `at`.
Images are returned inline. Compile code outside the server with
`vanta compile scene.tsx -o scene.json`. Only run code you trust.

## Keep iteration cheap

Inspect the frame implicated by a diagnostic first. Render the section in
progress and check its incoming join. After a fix, compare two saved versions
with [pixel comparison](compare.md). For multiple names, languages or color
treatments, run a [batch dry run](batch.md) before encoding. For long projects
use a [shared chunk cache](segments.md).
