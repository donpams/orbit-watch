import { useFrame } from '@react-three/fiber'
import { useMemo, useRef } from 'react'
import { sunPos } from 'satellite.js'
import * as THREE from 'three'
import { feature } from 'topojson-client'
import land from 'world-atlas/land-110m.json'
import { gmst, jdOf } from '../lib/orbits.js'

const W = 2048, H = 1024
const px = ([lon, lat]) => [((lon + 180) / 360) * W, ((90 - lat) / 180) * H]

/** Let a ring run past 180 degrees instead of jumping to the far side of the map. */
function unwrap(ring) {
  let shift = 0
  return ring.map(([lon, lat], i) => {
    const step = i ? lon - ring[i - 1][0] : 0
    if (Math.abs(step) > 180 && lat > -89) shift -= Math.sign(step) * 360
    return [lon + shift, lat]
  })
}

/** Paint the map once: red channel = land, green = coastline, blue = grid. */
function paintMap() {
  const c = document.createElement('canvas')
  c.width = W; c.height = H
  const g = c.getContext('2d')
  g.fillStyle = '#000'
  g.fillRect(0, 0, W, H)
  g.globalCompositeOperation = 'lighter'
  const rings = feature(land, land.objects.land).features
    .flatMap((f) => (f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates))
    .flat().map(unwrap)
  const fill = new Path2D(), coast = new Path2D()
  for (const ring of rings) {
    ring.forEach((p, i) => (i ? fill.lineTo(...px(p)) : fill.moveTo(...px(p))))
    fill.closePath()
    for (let i = 1; i < ring.length; i++) {
      const [p, q] = [ring[i - 1], ring[i]]
      const seam = Math.abs(p[0]) > 179.9 && Math.abs(q[0]) > 179.9
      if (seam || (p[1] < -89.9 && q[1] < -89.9)) continue // map edges aren't coastlines
      coast.moveTo(...px(p)); coast.lineTo(...px(q))
    }
  }
  g.fillStyle = '#f00'
  g.strokeStyle = '#0f0'
  g.lineWidth = 2
  for (const dx of [-W, 0, W]) { // repeats catch land that runs past the date line
    g.setTransform(1, 0, 0, 1, dx, 0)
    g.fill(fill, 'evenodd')
    g.stroke(coast)
  }
  g.setTransform(1, 0, 0, 1, 0, 0)
  g.fillStyle = '#00f'
  for (let lon = -180; lon < 180; lon += 30) g.fillRect(px([lon, 0])[0], 0, 1.5, H)
  for (let lat = -60; lat <= 60; lat += 30) g.fillRect(0, px([0, lat])[1], W, 1.5)
  const t = new THREE.CanvasTexture(c)
  t.anisotropy = 8
  return t
}

const vertexShader = `
varying vec2 vUv; varying vec3 vN; varying vec3 vView;
void main() {
  vUv = uv;
  vec4 w = modelMatrix * vec4(position, 1.0);
  vN = normalize(mat3(modelMatrix) * normal);
  vView = normalize(cameraPosition - w.xyz);
  gl_Position = projectionMatrix * viewMatrix * w;
}`
const fragmentShader = `
uniform sampler2D map; uniform vec3 sun;
varying vec2 vUv; varying vec3 vN; varying vec3 vView;
void main() {
  vec3 m = texture2D(map, vUv).rgb;
  float day = smoothstep(-0.12, 0.35, dot(vN, sun));
  vec3 night = mix(vec3(0.020, 0.030, 0.052), vec3(0.050, 0.066, 0.092), m.r);
  vec3 lit = mix(vec3(0.045, 0.110, 0.185), vec3(0.200, 0.262, 0.270), m.r);
  vec3 c = mix(night, lit, day);
  c += m.g * mix(vec3(0.07, 0.10, 0.14), vec3(0.20, 0.25, 0.26), day);
  c += m.b * 0.03;
  float rim = pow(1.0 - max(dot(vN, vView), 0.0), 3.5);
  c += rim * mix(vec3(0.03, 0.06, 0.11), vec3(0.20, 0.36, 0.52), day);
  gl_FragColor = vec4(c, 1.0);
}`

export default function Globe({ sim }) {
  const mesh = useRef()
  const material = useRef()
  const uniforms = useMemo(() => ({ map: { value: paintMap() }, sun: { value: new THREE.Vector3(1, 0, 0) } }), [])

  useFrame(() => {
    // Satellites are drawn in a non-rotating frame, so the Earth turns beneath them.
    mesh.current.rotation.y = gmst(sim.now)
    const { x, y, z } = sunPos(jdOf(sim.now)).rsun
    material.current.uniforms.sun.value.set(x, z, -y).normalize()
  })

  return (
    <mesh ref={mesh}>
      <sphereGeometry args={[1, 96, 64]} />
      <shaderMaterial ref={material} uniforms={uniforms} vertexShader={vertexShader} fragmentShader={fragmentShader} />
    </mesh>
  )
}
