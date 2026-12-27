import { extend, useFrame } from '@react-three/fiber'
import { useEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { orbitPath, satrecAt, shape, stateAt, toScene } from '../lib/orbits.js'

const MARK = '#d9ff66'
extend({ ThreeLine: THREE.Line }) // plain <line> would mean the SVG element

/** The chosen object: its next orbit as a line, and a ring that follows it. */
export default function Selection({ sim, index }) {
  const ring = useRef()
  const drawnAt = useRef(null)
  const satrec = useMemo(() => satrecAt(sim.catalog, index), [sim, index])
  const path = useRef()
  useEffect(() => { drawnAt.current = null }, [satrec])

  useFrame(({ camera }) => {
    const { periodMin } = shape(sim.catalog, index)
    // The path drifts slowly, so redraw it only when the clock has moved half an orbit.
    if (drawnAt.current === null || Math.abs(sim.now - drawnAt.current) > periodMin * 30_000) {
      const pts = orbitPath(satrec, sim.now, periodMin).map((p) => new THREE.Vector3(...p))
      path.current.geometry.dispose()
      path.current.geometry = new THREE.BufferGeometry().setFromPoints(pts)
      drawnAt.current = sim.now
    }
    const s = stateAt(satrec, sim.now)
    ring.current.visible = !!s
    if (!s) return
    ring.current.position.fromArray(toScene(s.position))
    ring.current.quaternion.copy(camera.quaternion)
    ring.current.scale.setScalar(ring.current.position.distanceTo(camera.position) * 0.014)
  })

  return (
    <>
      <threeLine ref={path} frustumCulled={false}>
        <bufferGeometry />
        <lineBasicMaterial color={MARK} transparent opacity={0.75} />
      </threeLine>
      <mesh ref={ring}>
        <ringGeometry args={[0.78, 1, 40]} />
        <meshBasicMaterial color={MARK} side={THREE.DoubleSide} />
      </mesh>
    </>
  )
}
