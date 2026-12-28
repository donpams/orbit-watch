import { OrbitControls } from '@react-three/drei'
import { useFrame, useThree } from '@react-three/fiber'
import { useEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { satrecAt, stateAt, toScene } from '../lib/orbits.js'

const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches
const smooth = (x) => x * x * (3 - 2 * x)

/** Two cameras in one: circling the Earth, or riding just behind a satellite. */
export default function CameraRig({ sim, selected, riding, reading, home }) {
  const { camera, gl, size } = useThree()
  const controls = useRef()
  const move = useRef({ t: 0, length: calm ? 0.01 : 3.2, from: null })
  const look = useRef({ yaw: 0.35, pitch: 0.42, dist: 0.08 })
  const orbitDistance = useRef(home.length())
  const satrec = useMemo(() => (selected === null ? null : satrecAt(sim.catalog, selected)), [sim, selected])
  const last = useRef({ selected: null, riding: false })
  const tmp = useMemo(() => ({
    p: new THREE.Vector3(), up: new THREE.Vector3(), fwd: new THREE.Vector3(), side: new THREE.Vector3(),
    eye: new THREE.Vector3(), aim: new THREE.Vector3(), m: new THREE.Matrix4(), q: new THREE.Quaternion(),
  }), [])

  // Slide the picture clear of whatever panel is open: up on a phone, right beside the guide.
  const shift = useRef({ x: 0, y: 0, key: '' })
  const slide = (dt) => {
    const phone = size.width <= 860, now = shift.current
    const wantY = size.height * (!phone ? 0.035 : selected === null ? 0.03 : 0.15)
    const wantX = !phone && reading ? -Math.min(190, size.width * 0.115) : 0
    const ease = calm ? 1 : 1 - Math.exp(-dt * 6)
    now.x += (wantX - now.x) * ease
    now.y += (wantY - now.y) * ease
    const key = `${now.x.toFixed(1)} ${now.y.toFixed(1)} ${size.width} ${size.height}`
    if (key === now.key) return
    now.key = key
    camera.setViewOffset(size.width, size.height, now.x, now.y, size.width, size.height)
  }

  // While riding, dragging looks around and the wheel or a pinch moves closer or further back.
  useEffect(() => {
    if (!riding) return
    const el = gl.domElement, fingers = new Map()
    let gap = 0
    const zoom = (f) => { look.current.dist = THREE.MathUtils.clamp(look.current.dist * f, 0.03, 0.6) }
    const spread = () => { const [a, b] = [...fingers.values()]; return Math.hypot(a[0] - b[0], a[1] - b[1]) }
    const down = (e) => { fingers.set(e.pointerId, [e.clientX, e.clientY]); if (fingers.size === 2) gap = spread() }
    const drag = (e) => {
      const was = fingers.get(e.pointerId)
      if (!was) return
      fingers.set(e.pointerId, [e.clientX, e.clientY])
      if (fingers.size === 2) { const g = spread(); zoom(gap / g); gap = g; return }
      look.current.yaw -= (e.clientX - was[0]) * 0.005
      look.current.pitch = THREE.MathUtils.clamp(look.current.pitch + (e.clientY - was[1]) * 0.004, -0.5, 1.4)
    }
    const up = (e) => fingers.delete(e.pointerId)
    const wheel = (e) => { e.preventDefault(); zoom(Math.exp(e.deltaY * 0.001)) }
    el.addEventListener('pointerdown', down)
    el.addEventListener('pointermove', drag)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', up)
    el.addEventListener('wheel', wheel, { passive: false })
    return () => {
      el.removeEventListener('pointerdown', down)
      el.removeEventListener('pointermove', drag)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', up)
      el.removeEventListener('wheel', wheel)
    }
  }, [riding, gl])

  useFrame((_, dt) => {
    slide(dt)
    const c = controls.current, mv = move.current
    if (last.current.selected !== selected || last.current.riding !== riding) {
      const wasRiding = last.current.riding
      if (!riding && !wasRiding && selected === null) { if (mv.from) mv.t = 1 } // just deselected: stay put
      else {
        if (riding && !wasRiding) orbitDistance.current = camera.position.length()
        mv.t = 0
        mv.length = calm ? 0.01 : riding ? 1.8 : 1.3
        mv.from = { p: camera.position.clone(), q: camera.quaternion.clone() }
      }
      last.current = { selected, riding }
    }
    const moving = mv.t < 1
    if (moving) mv.t = Math.min(1, mv.t + Math.min(dt, 0.05) / mv.length)
    const e = smooth(mv.t)
    const s = satrec && stateAt(satrec, sim.now)
    if (s) {
      tmp.p.fromArray(toScene(s.position))
      tmp.up.copy(tmp.p).normalize()
      tmp.fwd.fromArray(toScene(s.velocity)).normalize()
      tmp.side.crossVectors(tmp.fwd, tmp.up).normalize()
      tmp.fwd.crossVectors(tmp.up, tmp.side)
    }

    if (riding && s) {
      const { yaw, pitch, dist } = look.current
      tmp.eye.copy(tmp.p)
        .addScaledVector(tmp.fwd, -Math.cos(yaw) * Math.cos(pitch) * dist)
        .addScaledVector(tmp.side, Math.sin(yaw) * Math.cos(pitch) * dist)
        .addScaledVector(tmp.up, Math.sin(pitch) * dist)
      if (tmp.eye.length() < 1.012) tmp.eye.setLength(1.012)
      tmp.aim.copy(tmp.p).addScaledVector(tmp.up, dist * 0.12)
      tmp.q.setFromRotationMatrix(tmp.m.lookAt(tmp.eye, tmp.aim, tmp.up))
      if (moving && mv.from) {
        // Swing around the Earth, not through it.
        const r = THREE.MathUtils.lerp(mv.from.p.length(), tmp.eye.length(), e)
        camera.position.copy(mv.from.p).normalize().lerp(tmp.eye.clone().normalize(), e).setLength(r)
        camera.quaternion.copy(mv.from.q).slerp(tmp.q, e)
      } else {
        camera.position.copy(tmp.eye)
        camera.quaternion.copy(tmp.q)
      }
      return
    }

    if (moving) {
      if (!mv.from) { // opening shot: drift in from deep space
        tmp.eye.copy(home).applyAxisAngle(THREE.Object3D.DEFAULT_UP, (1 - e) * -1.1)
        camera.position.copy(tmp.eye.multiplyScalar(1 + (1 - e) * 1.6))
      } else {
        const r = THREE.MathUtils.lerp(mv.from.p.length(), Math.max(orbitDistance.current, 2.2), mv.from.p.length() < 1.8 ? e : 0)
        const want = s ? tmp.eye.copy(tmp.up) : tmp.eye.copy(mv.from.p).normalize()
        want.y = THREE.MathUtils.clamp(want.y, -0.8, 0.8)
        camera.position.copy(mv.from.p).normalize().lerp(want.normalize(), e).setLength(r)
      }
      camera.up.set(0, 1, 0)
    }
    c.update()
  })

  return (
    <OrbitControls ref={controls} enabled={!riding} enablePan={false} enableDamping minDistance={1.25} maxDistance={12}
      rotateSpeed={0.5} autoRotate={!calm && selected === null} autoRotateSpeed={0.22}
      onStart={() => { move.current.t = 1 }} />
  )
}
