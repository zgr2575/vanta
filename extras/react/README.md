# React authoring

Use this adapter when a composition needs React 19 context, hooks or existing
data components. For simple functions, the [built-in JSX example](../../examples/orbit.tsx)
works without React.

From the repository root, with the main package built, run

```sh
npm ci --prefix extras/react
npm test --prefix extras/react
node dist/src/cli.js check extras/react/example.jsx --strict
node dist/src/cli.js render extras/react/example.jsx -o out/react.mp4
```

[example.jsx](example.jsx) sets React as its JSX runtime, supplies a color
through context and animates a line. In your own project, install the local
adapter alongside matching React and React DOM versions. TypeScript needs
`@types/react` and the Vanta package for the scene types.

```jsx
/** @jsxRuntime automatic */
/** @jsxImportSource react */
import { compose, Text } from '@zgr2575/vanta-react'

export default compose(
  { width: 640, height: 360, fps: 30, duration: 60 },
  <Text id="greeting" x={40} y={140} fontSize={48}>Hello</Text>,
)
```

`compose(settings, tree)` runs React's synchronous server renderer once to
produce a plain Vanta project. Supply project settings without `layers`.
Use `Group`, `Rect`, `Ellipse`, `Text`, `Image` and `Video` with regular layer
properties and stable IDs. Group children paint in order. Text children
can be strings or numbers. Use keyframes for motion.

Keep components pure and synchronous. Resolve data before calling `compose`.
There is no browser, DOM, CSS, effect phase or per-frame React update.
Only execute trusted JSX. Run `vanta compile` to share a JSON project with
a machine that has no React installation.
