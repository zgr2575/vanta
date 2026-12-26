import { parentPort, workerData } from 'node:worker_threads'
import { frameBytes, loadRenderer } from './export.js'

const { project, baseDir, memory, alpha } = workerData
const renderer = await loadRenderer(project, baseDir)
const slot = new Uint8Array(memory)
parentPort!.on('message', (frame: number) => {
  slot.set(frameBytes(renderer.draw(frame).canvas, alpha))
  parentPort!.postMessage(renderer.nativeMotion)
})
