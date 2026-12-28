import { extend, useFrame } from '@react-three/fiber'
import { useEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { interpolate, orbitPath, satrecAt, shape, stateAt, toScene } from '../lib/orbits.js'
import { NEAR_KM, trafficNear } from '../lib/traffic.js'

const MARK = '#2dd4bf'
const MAX_LINKS = 60
extend({ ThreeLine: THREE.Line }) // plain <line> would mean the SVG element

/** The chosen object: its orbit, a ring that follows it, and lines to everything nearby. */
export default function Selection({ sim, index, visible, riding }) {
  const ring = useRef(), path = useRef(), links = useRef()
  const drawnAt = useRef(null), scanned = useRef(0)
  const satrec = useMemo(() => satrecAt(sim.catalog, index), [sim, index])
  const linkGeometry = useMemo(() => {
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(MAX_LINKS * 6), 3).setUsage(THREE.DynamicDrawUsage))
    g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(MAX_LINKS * 6), 3).setUsage(THREE.DynamicDrawUsage))
    return g
  }, [])
  useEffect(() => {
    drawnAt.current = null
    scanned.current = 0
    return () => sim.setTraffic([], null)
  }, [sim, satrec])

  useFrame(({ camera, clock }) => {
    const { periodMin } = shape(sim.catalog, index)
    // The path drifts slowly, so redraw it only when the clock has moved half an orbit.
    if (drawnAt.current === null || Math.abs(sim.now - drawnAt.current) > periodMin * 30_000) {
      const pts = orbitPath(satrec, sim.now, periodMin).map((p) => new THREE.Vector3(...p))
      path.current.geometry.dispose()
      path.current.geometry = new THREE.BufferGeometry().setFromPoints(pts)
      drawnAt.current = sim.now
    }
    const s = stateAt(satrec, sim.now)
    ring.current.visible = !!s && !riding
    links.current.visible = !!s
    if (!s || !sim.shown) return
    const me = toScene(s.position)
    ring.current.position.fromArray(me)
    ring.current.quaternion.copy(camera.quaternion)
    const pulse = 1 + 0.12 * Math.sin(clock.elapsedTime * 3.2)
    ring.current.scale.setScalar(ring.current.position.distanceTo(camera.position) * 0.014 * pulse)

    if (clock.elapsedTime - scanned.current > 0.12) { // who's nearby: 8 times a second is plenty
      sim.setTraffic(trafficNear(sim.shown, sim.u, index, sim.catalog.kind, visible), index)
      scanned.current = clock.elapsedTime
    }
    const { position, color } = links.current.geometry.attributes
    const n = Math.min(MAX_LINKS, sim.traffic.length), q = [0, 0, 0]
    for (let i = 0; i < n; i++) {
      const { k, km } = sim.traffic[i]
      interpolate(sim.shown.a, sim.shown.b, k, sim.u, q)
      position.array.set(me, i * 6)
      position.array.set(q, i * 6 + 3)
      const close = (1 - km / NEAR_KM) ** 2
      const c = [0.1 + 1.0 * close, 0.3 + 0.5 * close, 0.5 * (1 - close)]
      color.array.set(c.map((x) => x * 0.25), i * 6)
      color.array.set(c, i * 6 + 3)
    }
    position.needsUpdate = true
    color.needsUpdate = true
    links.current.geometry.setDrawRange(0, n * 2)
  })

  return (
    <>
      <threeLine ref={path} frustumCulled={false}>
        <bufferGeometry />
        <lineBasicMaterial color={MARK} transparent opacity={riding ? 0.35 : 0.7} toneMapped={false} />
      </threeLine>
      <lineSegments ref={links} geometry={linkGeometry} frustumCulled={false}>
        <lineBasicMaterial vertexColors transparent blending={THREE.AdditiveBlending} depthWrite={false} toneMapped={false} />
      </lineSegments>
      <mesh ref={ring}>
        <ringGeometry args={[0.82, 1, 48]} />
        <meshBasicMaterial color={MARK} side={THREE.DoubleSide} toneMapped={false} />
      </mesh>
    </>
  )
}
