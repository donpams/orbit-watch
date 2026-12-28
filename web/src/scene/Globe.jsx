import { useTexture } from '@react-three/drei'
import { useFrame } from '@react-three/fiber'
import { useMemo, useRef } from 'react'
import * as THREE from 'three'
import { gmst } from '../lib/orbits.js'
import { sunDir } from '../lib/sky.js'

const vertexShader = `
varying vec2 vUv; varying vec3 vN; varying vec3 vW;
void main() {
  vUv = uv;
  vec4 w = modelMatrix * vec4(position, 1.0);
  vN = normalize(mat3(modelMatrix) * normal);
  vW = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}`

// The Bird Strike Radar map on a ball: black land, slate sea, thin borders, teal grid.
// Colours are written as they appear on screen. Map: red = land, green = borders, blue = city lights.
const surface = `
uniform sampler2D map; uniform vec3 sun;
varying vec2 vUv; varying vec3 vN; varying vec3 vW;
void main() {
  vec3 n = normalize(vN), v = normalize(cameraPosition - vW);
  vec3 m = texture2D(map, vUv).rgb;
  float day = smoothstep(-0.18, 0.30, dot(n, sun));
  vec3 sea = mix(vec3(0.067, 0.086, 0.110), vec3(0.180, 0.212, 0.247), day);
  vec3 land = mix(vec3(0.024, 0.029, 0.037), vec3(0.052, 0.056, 0.062), day);
  vec3 c = mix(sea, land, m.r);

  vec2 cell = vec2(vUv.x * 24.0, vUv.y * 12.0);          // a line every 15 degrees
  vec2 g = abs(fract(cell - 0.5) - 0.5) / fwidth(cell);
  float edge = abs(vUv.y - 0.5) * 2.0;
  float grid = (1.0 - min(min(g.x, g.y), 1.0)) * (1.0 - smoothstep(0.80, 0.95, edge));
  c += vec3(0.176, 0.831, 0.749) * grid * 0.085;

  c = mix(c, mix(vec3(0.23, 0.27, 0.31), vec3(0.42, 0.46, 0.49), day), m.g * 0.75);
  c += vec3(1.0, 0.70, 0.40) * m.b * 0.95 * (1.0 - day);

  float rim = pow(1.0 - max(dot(n, v), 0.0), 3.0);
  c += vec3(0.176, 0.62, 0.66) * rim * (0.09 + 0.22 * day);
  gl_FragColor = vec4(c, 1.0);
}`

// A thin teal haze just outside the edge.
const air = `
uniform vec3 sun; uniform float top;
varying vec3 vN; varying vec3 vW;
void main() {
  vec3 ray = normalize(vW - cameraPosition);
  vec3 low = cameraPosition + ray * max(-dot(cameraPosition, ray), 0.0); // where the view skims lowest
  float h = max((length(low) - 1.0) / (top - 1.0), 0.0);
  float glow = exp(-h * 4.5) * (1.0 - smoothstep(0.7, 1.0, h));
  float day = smoothstep(-0.30, 0.35, dot(normalize(low), sun));
  gl_FragColor = vec4(vec3(0.16, 0.60, 0.64) * glow * (0.16 + 0.52 * day), 1.0);
}`

const AIR_TOP = 1.03

export default function Globe({ sim }) {
  const mesh = useRef(), ground = useRef(), halo = useRef()
  const map = useTexture(`${import.meta.env.BASE_URL}textures/earth-map.webp`, (t) => {
    t.colorSpace = THREE.NoColorSpace
    t.wrapS = THREE.RepeatWrapping
    t.anisotropy = 8
    t.needsUpdate = true
  })
  const uniforms = useMemo(() => ({ map: { value: map }, sun: { value: new THREE.Vector3(1, 0, 0) } }), [map])
  const airUniforms = useMemo(() => ({ sun: { value: new THREE.Vector3(1, 0, 0) }, top: { value: AIR_TOP } }), [])

  useFrame(() => {
    // Satellites are drawn in a non-rotating frame, so the Earth turns beneath them.
    mesh.current.rotation.y = gmst(sim.now)
    const s = sunDir(sim.now)
    ground.current.uniforms.sun.value.fromArray(s)
    halo.current.uniforms.sun.value.fromArray(s)
  })

  return (
    <>
      <mesh ref={mesh}>
        <sphereGeometry args={[1, 128, 80]} />
        <shaderMaterial ref={ground} uniforms={uniforms} vertexShader={vertexShader} fragmentShader={surface} />
      </mesh>
      <mesh>
        <sphereGeometry args={[AIR_TOP, 96, 64]} />
        <shaderMaterial ref={halo} uniforms={airUniforms} vertexShader={vertexShader} fragmentShader={air}
          side={THREE.BackSide} transparent depthWrite={false} blending={THREE.AdditiveBlending} />
      </mesh>
    </>
  )
}
