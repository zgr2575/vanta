import { parentPort, workerData } from 'node:worker_threads'
import { loadRenderer } from './export.js'

const { project, baseDir, memory } = workerData
const renderer = await loadRenderer(project, baseDir)
const slot = new Uint8Array(memory)
parentPort!.on('message', (frame: number) => {
  slot.set(renderer.draw(frame).canvas.data())
  parentPort!.postMessage(frame)
})
