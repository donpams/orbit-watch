import { useFrame, useThree } from '@react-three/fiber'
import { useEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { KINDS } from '../lib/kinds.js'
import { interpolate } from '../lib/orbits.js'

const vertexShader = `
attribute vec3 v0; attribute vec3 p1; attribute vec3 v1; attribute float kind;
uniform float u; uniform float shown[5]; uniform vec3 colors[5]; uniform float scale;
varying vec3 vColor;
void main() {
  float u2 = u * u, u3 = u2 * u;
  vec3 p = (2.0*u3 - 3.0*u2 + 1.0) * position + (u3 - 2.0*u2 + u) * v0
         + (3.0*u2 - 2.0*u3) * p1 + (u3 - u2) * v1;
  int k = int(kind + 0.5);
  vColor = colors[k];
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = scale * clamp(9.0 / -mv.z, 2.2, 8.0);
  bool dead = dot(position, position) < 0.5 || dot(p1, p1) < 0.5; // SGP4 gave up on it
  if (shown[k] < 0.5 || dead) gl_Position = vec4(2.0, 2.0, 2.0, 1.0); // off screen
}`
const fragmentShader = `
varying vec3 vColor;
void main() {
  float d = length(gl_PointCoord - 0.5);
  if (d > 0.5) discard;
  gl_FragColor = vec4(vColor, 1.0 - smoothstep(0.32, 0.5, d));
  #include <colorspace_fragment>
}`

export default function Swarm({ sim, visible, onPick, onHover }) {
  const points = useRef()
  const drawn = useRef(null)
  const { camera, gl, size } = useThree()
  const n = sim.catalog.id.length

  const geometry = useMemo(() => {
    const g = new THREE.BufferGeometry()
    for (const name of ['position', 'v0', 'p1', 'v1']) {
      g.setAttribute(name, new THREE.BufferAttribute(new Float32Array(n * 3), 3).setUsage(THREE.DynamicDrawUsage))
    }
    g.setAttribute('kind', new THREE.BufferAttribute(Float32Array.from(sim.catalog.kind), 1))
    return g
  }, [n, sim])
  const uniforms = useMemo(() => ({
    u: { value: 0 }, scale: { value: 1 }, shown: { value: [1, 1, 1, 1, 1] },
    colors: { value: KINDS.map((k) => new THREE.Color(k.color)) },
  }), [])

  useFrame((_, dt) => {
    sim.tick(dt)
    const { geometry: g, material } = points.current
    if (sim.shown && drawn.current !== sim.shown) {
      const { a, b } = sim.shown
      for (const [name, data] of [['position', a.pos], ['v0', a.vel], ['p1', b.pos], ['v1', b.vel]]) {
        g.attributes[name].array.set(data)
        g.attributes[name].needsUpdate = true
      }
      drawn.current = sim.shown
    }
    material.uniforms.u.value = sim.u
    material.uniforms.scale.value = gl.getPixelRatio()
    visible.forEach((v, k) => { material.uniforms.shown.value[k] = v ? 1 : 0 })
  })

  useEffect(() => {
    const el = gl.domElement
    const p = new THREE.Vector3(), q = [0, 0, 0]
    let down = null, queued = null

    /** Nearest visible object to the pointer, ignoring anything behind the Earth. */
    const nearest = (e, reach) => {
      if (!sim.shown) return null
      const box = el.getBoundingClientRect()
      const mx = e.clientX - box.left, my = e.clientY - box.top
      const cam = camera.position, camLen2 = cam.lengthSq()
      let best = null, bestD = reach * reach
      for (let k = 0; k < n; k++) {
        if (!visible[sim.catalog.kind[k]]) continue
        interpolate(sim.shown.a, sim.shown.b, k, sim.u, q)
        const r2 = q[0] ** 2 + q[1] ** 2 + q[2] ** 2
        if (r2 < 0.5) continue
        p.set(q[0], q[1], q[2]).project(camera)
        const d = ((p.x + 1) * 0.5 * size.width - mx) ** 2 + ((1 - p.y) * 0.5 * size.height - my) ** 2
        if (d >= bestD || p.z > 1) continue
        // Closest point of the camera-to-object line to the Earth's centre.
        const dot = cam.x * q[0] + cam.y * q[1] + cam.z * q[2]
        const len2 = camLen2 + r2 - 2 * dot
        const s = (camLen2 - dot) / len2
        if (s > 0 && s < 1 && camLen2 - s * s * len2 < 1) continue
        best = k; bestD = d
      }
      return best
    }
    const onDown = (e) => { down = [e.clientX, e.clientY] }
    const onUp = (e) => {
      if (down && Math.hypot(e.clientX - down[0], e.clientY - down[1]) < 5) {
        const k = nearest(e, e.pointerType === 'touch' ? 24 : 12)
        if (k !== null) onPick(k)
      }
      down = null
    }
    const onMove = (e) => {
      if (e.pointerType === 'touch' || e.buttons || queued) return
      queued = requestAnimationFrame(() => {
        queued = null
        const k = nearest(e, 10)
        el.style.cursor = k === null ? 'grab' : 'pointer'
        onHover(k === null ? null : { k, x: e.clientX, y: e.clientY })
      })
    }
    const onLeave = () => onHover(null)
    el.addEventListener('pointerdown', onDown)
    el.addEventListener('pointerup', onUp)
    el.addEventListener('pointermove', onMove)
    el.addEventListener('pointerleave', onLeave)
    return () => {
      cancelAnimationFrame(queued)
      el.removeEventListener('pointerdown', onDown)
      el.removeEventListener('pointerup', onUp)
      el.removeEventListener('pointermove', onMove)
      el.removeEventListener('pointerleave', onLeave)
    }
  }, [camera, gl, size, sim, n, visible, onPick, onHover])

  return (
    <points ref={points} geometry={geometry} frustumCulled={false}>
      <shaderMaterial uniforms={uniforms} vertexShader={vertexShader} fragmentShader={fragmentShader} transparent depthWrite={false} />
    </points>
  )
}
