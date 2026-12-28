import { useFrame, useThree } from '@react-three/fiber'
import { useEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { KINDS } from '../lib/kinds.js'
import { FRAME_MS, interpolate } from '../lib/orbits.js'

const TAIL_MS = 45_000 // each streak covers the last 45 simulated seconds of motion

// Every object is one small rectangle, stretched on screen from where it was to where it is.
const vertexShader = `
attribute vec3 p0; attribute vec3 v0; attribute vec3 p1; attribute vec3 v1;
attribute float kind; attribute float hot;
uniform float u; uniform float tail; uniform vec2 screen; uniform float dpr; uniform float dim;
uniform float level[5]; uniform vec3 colors[5];
varying vec2 vAt; varying float vLen; varying float vR; varying vec4 vColor;

vec3 at(float s) {
  float s2 = s * s, s3 = s2 * s;
  return (2.0*s3 - 3.0*s2 + 1.0) * p0 + (s3 - 2.0*s2 + s) * v0 + (3.0*s2 - 2.0*s3) * p1 + (s3 - s2) * v1;
}
void main() {
  int k = int(kind + 0.5);
  vec4 view = modelViewMatrix * vec4(at(u), 1.0);
  vec4 head = projectionMatrix * view;
  vec4 end = projectionMatrix * modelViewMatrix * vec4(at(u - tail), 1.0);
  bool dead = dot(p0, p0) < 0.5 || dot(p1, p1) < 0.5; // SGP4 gave up on it
  if (dead || level[k] < 0.01 || head.w < 0.02 || end.w < 0.02) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }
  vec2 h = head.xy / head.w * screen * 0.5, t = end.xy / end.w * screen * 0.5;
  float r = dpr * clamp(3.6 / -view.z, 0.85, 4.6) * (1.0 + 0.6 * hot);
  float len = length(h - t);
  vec2 dir = len > 0.01 ? (h - t) / len : vec2(1.0, 0.0);
  float pad = r * 1.9;
  float along = position.x > 0.5 ? -pad : len + pad;   // measured back from the head
  float side = position.y * pad;
  vec2 xy = h - dir * along + vec2(-dir.y, dir.x) * side;
  vec4 near = position.x > 0.5 ? head : end;
  gl_Position = vec4(xy / (screen * 0.5), near.z / near.w, 1.0); // w = 1 keeps round things round
  vAt = vec2(along, side); vLen = max(len, 0.001); vR = r;
  // Soften objects in front of the Earth so the map stays readable (not when riding close by).
  vec3 way = normalize(at(u) - cameraPosition);
  float mid = dot(-cameraPosition, way);
  float miss = sqrt(max(dot(cameraPosition, cameraPosition) - mid * mid, 0.0));
  float over = (1.0 - smoothstep(0.90, 1.02, miss)) * smoothstep(1.6, 2.2, length(cameraPosition));
  float soft = mix(1.0, 0.46, over * (1.0 - hot));
  vColor = vec4(colors[k] * (1.0 + 0.9 * hot), level[k] * mix(dim, 1.0, hot) * soft);
}`
const fragmentShader = `
varying vec2 vAt; varying float vLen; varying float vR; varying vec4 vColor;
void main() {
  float d = length(vAt) / vR;
  float core = 1.0 - smoothstep(0.65, 1.1, d);
  float glow = 0.10 * exp(-d * d * 1.3);
  float back = clamp(vAt.x / vLen, 0.0, 1.0);
  float width = vR * mix(0.75, 0.2, back);
  float streak = vAt.x > 0.0 && vAt.x < vLen ? 0.17 * pow(1.0 - back, 1.5) * exp(-pow(vAt.y / width, 2.0)) : 0.0;
  // Bodies cover what is behind them; the glow and streak only add light.
  gl_FragColor = vec4(vColor.rgb * vColor.a * (core + glow + streak), core * vColor.a);
  #include <colorspace_fragment>
}`

export default function Swarm({ sim, visible, focus, selected, riding, onPick, onHover }) {
  const mesh = useRef()
  const drawn = useRef(null)
  const { camera, gl, size } = useThree()
  const n = sim.catalog.id.length

  const geometry = useMemo(() => {
    const g = new THREE.InstancedBufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute([0, -1, 0, 1, -1, 0, 1, 1, 0, 0, 1, 0], 3))
    g.setIndex([0, 1, 2, 0, 2, 3])
    for (const name of ['p0', 'v0', 'p1', 'v1']) {
      g.setAttribute(name, new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3).setUsage(THREE.DynamicDrawUsage))
    }
    g.setAttribute('kind', new THREE.InstancedBufferAttribute(Float32Array.from(sim.catalog.kind), 1))
    g.setAttribute('hot', new THREE.InstancedBufferAttribute(new Float32Array(n), 1).setUsage(THREE.DynamicDrawUsage))
    g.instanceCount = n
    return g
  }, [n, sim])
  const uniforms = useMemo(() => ({
    u: { value: 0 }, tail: { value: TAIL_MS / FRAME_MS }, dpr: { value: 1 }, dim: { value: 1 },
    screen: { value: new THREE.Vector2(1, 1) }, level: { value: [0, 0, 0, 0, 0] },
    colors: { value: KINDS.map((k) => new THREE.Color(k.color)) },
  }), [])

  useFrame((_, dt) => {
    sim.tick(dt)
    const { geometry: g, material } = mesh.current
    if (sim.shown && drawn.current !== sim.shown) {
      const { a, b } = sim.shown
      for (const [name, data] of [['p0', a.pos], ['v0', a.vel], ['p1', b.pos], ['v1', b.vel]]) {
        g.attributes[name].array.set(data)
        g.attributes[name].needsUpdate = true
      }
      drawn.current = sim.shown
    }
    const w = material.uniforms, ease = 1 - Math.exp(-dt * 7)
    w.u.value = sim.u
    w.tail.value += ((riding ? 0.4 : 1) * TAIL_MS / FRAME_MS - w.tail.value) * ease
    w.dpr.value = gl.getPixelRatio()
    gl.getDrawingBufferSize(w.screen.value)
    w.dim.value += ((selected === null ? 1 : 0.34) - w.dim.value) * ease
    visible.forEach((v, k) => {
      const want = !v ? 0 : focus === null || focus === k ? 1 : 0.1
      w.level.value[k] += (want - w.level.value[k]) * ease // fade, don't pop
    })
    const hot = sim.takeHot()
    if (hot) {
      g.attributes.hot.array.fill(0)
      for (const k of hot) g.attributes.hot.array[k] = 1
      g.attributes.hot.needsUpdate = true
    }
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
    <mesh ref={mesh} geometry={geometry} frustumCulled={false} renderOrder={5}>
      <shaderMaterial uniforms={uniforms} vertexShader={vertexShader} fragmentShader={fragmentShader}
        transparent depthWrite={false} blending={THREE.CustomBlending} blendSrc={THREE.OneFactor}
        blendDst={THREE.OneMinusSrcAlphaFactor} side={THREE.DoubleSide} />
    </mesh>
  )
}
