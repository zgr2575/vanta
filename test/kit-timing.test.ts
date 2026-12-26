import test from 'node:test'
import assert from 'node:assert/strict'
import { at, envelope, expo, live, logMix, spline, stagger, springAt, springs, settle, approach } from '../src/kit/timing.js'
import { validateProject } from '../src/load.js'

test('curves map the clock to meaningful event points', () => {
  assert.equal(at(10,10,0),1)
  assert.equal(logMix(0.5,1,4),2)
  assert.equal(expo(0)(.4),.4)
  assert.equal(approach(11,2,9),.5)
  assert.ok(Math.abs(settle(13,5,8)-.5)<1e-12)
  assert.equal(envelope(35,0,60),1)
  assert.equal(envelope(60,0,60),0)
  assert.equal(stagger(3,5,1,10),stagger(3,5,1,10))
  assert.equal(springAt(0,30,4,springs.card),0)
  assert.ok(Math.abs(springAt(150,30,0,springs.heavy)-1)<0.00001)
})

test('a camera rail does not reverse between waypoints and has continuous velocity at a join', () => {
  const curve = spline([[2,0],[25,40],[50,62],[60,62],[75,7]])
  assert.equal(curve(0),0)
  assert.equal(curve(25),40)
  assert.equal(curve(55),62)
  assert.equal(curve(76),7)
  for(let frame=2;frame<60;frame++) assert.ok(curve(frame+1)>=curve(frame))
  for(let frame=60;frame<75;frame++) assert.ok(curve(frame+1)<=curve(frame))
  assert.ok(Math.abs((curve(25.001)-40)-(40-curve(24.999)))<1e-6)
  assert.throws(()=>spline([[0,0],[0,1]]))
})

test('seeded motion survives JSON serialization as a Vanta group', () => {
  const track = live(30,{seed:42})
  assert.deepEqual(track,live(30,{seed:42}))
  validateProject(JSON.parse(JSON.stringify({width:640,height:360,duration:30,fps:30,
    layers:[{id:'stage',type:'group',children:[],...track}]})))
})
