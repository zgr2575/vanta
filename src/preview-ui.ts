// The page is static. Project strings only ever enter the document as text.
export const previewHtml = `<!doctype html>
<html lang="en"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Vanta Preview</title>
<style>
*{box-sizing:border-box} [hidden]{display:none!important}
:root{color-scheme:dark;--line:#2b2b32;--dim:#a09fac;--violet:#b79afa;--mono:ui-monospace,Consolas,monospace}
body{margin:0;height:100dvh;display:grid;grid-template-rows:auto minmax(0,1fr) auto;background:#17171c;color:#f3f2f7;font:14px system-ui,sans-serif}
header,footer{padding:12px clamp(12px,3vw,32px)}
header,nav,button{display:flex;align-items:center;gap:10px}
header{border-bottom:1px solid var(--line)}
header b{font-size:16px;letter-spacing:-.5px}
header b:before{content:'V';display:inline-block;background:#9333ea;color:white;border-radius:7px;padding:3px 8px;margin-right:9px}
#name{margin-right:auto;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--dim);font:13px var(--mono);padding-left:14px;border-left:1px solid #383841}
#state{font-size:12px;color:#77dabe;margin-right:6px}
#state:before{content:'●';font-size:10px;margin-right:6px}
#state.failed,#error{color:#ffaca5}
button{border:1px solid transparent;padding:8px;border-radius:7px;background:none;color:inherit;cursor:pointer;font:inherit;justify-content:center}
button:hover{background:#2b2b33} button:disabled{opacity:.4;cursor:default}
:focus-visible{outline:2px solid var(--violet);outline-offset:2px}
#inspect{border-color:#393942;padding:7px 12px;font-size:13px;font-weight:550}
button[aria-pressed=true],#inspect[aria-pressed=true]{background:#30263f;color:#d8c1ff;border-color:#654695}
svg{width:18px;height:18px;fill:currentColor}
main{min-width:0;display:flex;background:radial-gradient(#24242b .8px,transparent 1px) 50% 50%/16px 16px #101014}
#stage{flex:1;container-type:size;position:relative;display:grid;place-items:center;margin:clamp(12px,3vw,44px)}
#picture{position:relative;overflow:hidden;width:min(100cqw,100cqh * var(--ratio));box-shadow:0 8px 32px #0007,0 0 0 1px #ffffff14;background:repeating-conic-gradient(#212127 0 25%,#2a2a32 0 50%) 0 0/20px 20px}
img{display:block;width:100%}
main:has(aside:not([hidden])) img{cursor:crosshair}
#box{position:absolute;pointer-events:none;box-shadow:inset 0 0 0 2px #ceacff,0 0 0 1px #271541;background:#c299ff16}
#error{position:absolute;max-width:min(100%,620px);max-height:100%;overflow:auto;white-space:pre-wrap;overflow-wrap:anywhere;padding:16px;border:1px solid #683837;border-radius:8px;background:#261d21;font:13px/1.6 var(--mono)}
aside{width:280px;overflow:auto;background:#19191e;border-left:1px solid var(--line);padding:16px}
h2{font-size:13px;margin:0 0 12px} aside button{width:100%;display:block;text-align:left;overflow-wrap:anywhere;font-size:13px}
small{display:block;color:var(--dim);font:12px/1.6 var(--mono);margin-top:4px}
p{font-size:13px;line-height:1.5;color:#efbd88;overflow-wrap:anywhere}
footer{border-top:1px solid var(--line)}
input{width:100%;margin:0 0 8px;height:22px;cursor:pointer;accent-color:var(--violet)}
nav{gap:4px;font:13px var(--mono)}
#play{background:var(--violet);color:#1d1529;border-radius:50%;padding:10px}
#play:hover{background:#d2bcff}
#time{margin:0 10px;color:var(--violet)}
#format{margin-left:auto;color:var(--dim);font-size:12px}
@media(max-width:700px){
  main{flex-direction:column} aside{width:auto;max-height:32dvh;border-left:none;border-top:1px solid var(--line)}
  #format,#time,header b span{display:none} #counter{margin-left:auto;font-size:12px}
  header b:before{margin:0} #name{border:0;padding:0} #state{font-size:0;margin:0}
}
</style>
<script type="module" src="/preview.js"></script></head>
<body>
<header><b><span>Vanta</span></b><span id="name">Preview</span>
  <span id="state" role="status">Loading</span>
  <button id="inspect" aria-pressed="false" aria-controls="panel" title="Inspect layers (I)">
    <svg viewBox="0 0 20 20" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" d="M2 6l8-4 8 4-8 4zM2 10l8 4 8-4M2 14l8 4 8-4"/></svg>Inspect
  </button>
</header>
<main>
  <div id="stage"><div id="picture" hidden><img alt="Rendered frame"><div id="box" hidden></div></div>
    <div id="error" role="alert" hidden></div>
  </div>
  <aside id="panel" hidden><h2 id="heading">Layers</h2><div id="layers"></div><div id="issues"></div></aside>
</main>
<footer>
  <input type="range" id="seek" min="0" max="0" value="0" step="1" aria-label="Frame" disabled>
  <nav aria-label="Playback">
    <button id="back" title="Previous frame (←)" aria-label="Previous frame" disabled><svg viewBox="0 0 20 20"><path d="M4 4h2v12H4zm12 0v12L7 10z"/></svg></button>
    <button id="play" title="Play (Space)" aria-label="Play" disabled><svg viewBox="0 0 20 20"><path id="icon" d="M5 3v14l12-7z"/></svg></button>
    <button id="next" title="Next frame (→)" aria-label="Next frame" disabled><svg viewBox="0 0 20 20"><path d="M14 4h2v12h-2zM4 4v12l9-6z"/></svg></button>
    <span id="time"></span><span id="counter"></span><span id="format"></span>
  </nav>
</footer>
</body></html>`

export const previewJs = String.raw`
const $ = id => document.getElementById(id)
let project, frame = 0, animation, selected, busy = false, queued = false

function inspect({ bounds, issues }) {
  const layers = bounds.toReversed()
  $('picture').onclick = event => {
    const rect = event.currentTarget.getBoundingClientRect()
    const px = (event.clientX - rect.left) * project.width / rect.width
    const py = (event.clientY - rect.top) * project.height / rect.height
    const hit = layers.findIndex(b => px >= b.x && py >= b.y && px < b.x + b.width && py < b.y + b.height)
    $('layers').children[hit]?.click()
  }
  $('heading').textContent = 'Layers · ' + layers.length
  $('issues').replaceChildren(...issues.map(issue => {
    const p = document.createElement('p')
    p.textContent = (issue.id ? issue.id + ' · ' : '') + issue.message
    return p
  }))
  $('box').hidden = true
  $('layers').replaceChildren(...layers.map((layer, index) => {
    const { id, type, x, y, width, height, opacity } = layer
    const row = document.createElement('button')
    const detail = document.createElement('small')
    row.textContent = id
    detail.textContent = type + ' · ' + Math.round(width) + ' × ' + Math.round(height) +
      ' · ' + Math.round(opacity * 100) + '%'
    row.append(detail)
    row.setAttribute('aria-pressed', selected === id)
    if (selected === id) {
      detail.append(' · x ' + Math.round(x) + ' y ' + Math.round(y))
      const box = $('box')
      box.hidden = false
      Object.assign(box.style, {
        left: x / project.width * 100 + '%', top: y / project.height * 100 + '%',
        width: width / project.width * 100 + '%', height: height / project.height * 100 + '%'
      })
    }
    row.onclick = () => {
      pause()
      selected = selected === id ? null : id
      inspect({ bounds, issues })
      $('layers').children[index].focus()
    }
    return row
  }))
}

function fail(error) {
  pause()
  $('picture').hidden = true
  const message = error.message + '\n\nWaiting for changes…'
  if (!$('error').hidden && $('error').textContent === message) return
  $('error').hidden = false
  $('error').textContent = message
  $('state').className = 'failed'
  $('state').textContent = 'Error'
  $('layers').replaceChildren()
  $('issues').replaceChildren()
  $('heading').textContent = 'Layers'
}

const mode = () => $('panel').hidden ? 'frame' : 'inspect'

// A scrub can generate dozens of events per second. Finish one request at a
// time and discard superseded frames instead of building a backlog.
async function render() {
  if (!project) return
  if (busy) { queued = true; return }
  busy = true
  const source = project, index = frame, route = mode()
  let url
  try {
    const response = await fetch('/' + route + '/' + index + '?rev=' + source.revision)
    if (response.status === 409) return
    if (!response.ok) throw new Error((await response.json()).error)
    const data = route === 'inspect' ? await response.json() : null
    const image = new Image()
    image.alt = 'Rendered frame ' + index
    image.src = data ? data.image : (url = URL.createObjectURL(await response.blob()))
    await image.decode()
    if (source !== project || route !== mode()) return
    $('picture').firstElementChild.replaceWith(image)
    $('picture').style.setProperty('--ratio', project.width / project.height)
    $('picture').hidden = false
    $('error').hidden = true
    $('state').className = ''
    if ($('state').textContent !== 'Live') $('state').textContent = 'Live'
    if (data) inspect(data)
  } catch (error) {
    if (!queued && source === project) fail(error)
  } finally {
    if (url) URL.revokeObjectURL(url)
    busy = false
    if (queued) { queued = false; render() }
  }
}

function seek(value) {
  frame = Math.max(0, Math.min(value, project.duration - 1))
  $('seek').value = frame
  $('counter').textContent = 'Frame ' + frame + ' / ' + (project.duration - 1)
  $('time').textContent = (frame / project.fps).toFixed(3) + ' s'
  $('back').disabled = frame === 0
  $('next').disabled = frame === project.duration - 1
  render()
}

function pause() {
  cancelAnimationFrame(animation)
  animation = undefined
  $('icon').setAttribute('d', 'M5 3v14l12-7z')
  $('play').setAttribute('aria-label', 'Play')
  $('play').title = 'Play (Space)'
}

function toggle() {
  if (animation !== undefined) return pause()
  if (!project || project.duration === 1) return
  const start = performance.now(), first = frame
  $('icon').setAttribute('d', 'M4 3h4v14H4zM12 3h4v14h-4z')
  $('play').setAttribute('aria-label', 'Pause')
  $('play').title = 'Pause (Space)'
  function tick(now) {
    const next = (first + Math.floor(Math.max(0, now - start) * project.fps / 1000)) % project.duration
    if (!busy && next !== frame) seek(next)
    animation = requestAnimationFrame(tick)
  }
  animation = requestAnimationFrame(tick)
}

function go(value) { pause(); if (project) seek(value) }
$('play').onclick = toggle
$('back').onclick = () => go(frame - 1)
$('next').onclick = () => go(frame + 1)
$('seek').onpointerdown = pause
$('seek').oninput = event => go(event.target.valueAsNumber)
$('inspect').onclick = () => {
  pause()
  $('panel').hidden = !$('panel').hidden
  $('inspect').setAttribute('aria-pressed', !$('panel').hidden)
  $('box').hidden = true
  $('picture').onclick = null
  render()
}
document.addEventListener('keydown', event => {
  if (event.ctrlKey || event.metaKey || event.altKey) return
  const step = event.shiftKey ? 10 : 1
  switch (event.key.toLowerCase()) {
    case ' ': if (!event.repeat) toggle(); break
    case 'arrowleft': go(frame - step); break
    case 'arrowright': go(frame + step); break
    case 'home': go(0); break
    case 'end': go(project?.duration - 1); break
    case 'escape': if ($('panel').hidden) return
    case 'i': if (!event.repeat) $('inspect').click(); break
    default: return
  }
  event.preventDefault()
})

async function poll() {
  try {
    const response = await fetch('/project')
    const info = await response.json()
    if (!response.ok) throw new Error(info.error)
    if (project?.revision === info.revision) return
    project = info
    document.title = info.name + ' · Vanta'
    $('name').textContent = info.name
    $('format').textContent = info.width + ' × ' + info.height + '  ·  ' + info.fps + ' fps'
    $('seek').max = info.duration - 1
    $('play').disabled = $('seek').disabled = info.duration === 1
    go(frame)
  } catch (error) {
    project = undefined
    for (const id of ['play', 'back', 'next', 'seek']) $(id).disabled = true
    fail(error)
  } finally {
    setTimeout(poll, 750)
  }
}
poll()
`
