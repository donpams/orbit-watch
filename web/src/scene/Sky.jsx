import { useTexture } from '@react-three/drei'
import { useFrame } from '@react-three/fiber'
import { useMemo, useRef } from 'react'
import * as THREE from 'three'
import { moonRaDec, skyDir, sunDir } from '../lib/sky.js'
import figures from '../sky/constellations.json'
import stars from '../sky/stars.json'

const FAR = 80

/** Star colour from its catalogued B-V index: blue-white for hot stars, orange for cool ones. */
function starColor(bv, c) {
  const t = THREE.MathUtils.clamp((bv + 0.3) / 2, 0, 1)
  return c.setRGB(0.62 + 0.38 * Math.min(1, t * 2), 0.74 + 0.2 * (1 - Math.abs(t - 0.35)), 1 - 0.55 * t)
}

const starVertex = `
attribute float mag; attribute vec3 tint; uniform float time; uniform float dpr;
varying vec3 vC;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  float b = pow(2.512, -(mag - 1.0)) ;
  float twinkle = 1.0 + 0.16 * sin(time * (1.2 + fract(mag * 37.1) * 2.6) + mag * 91.0);
  gl_PointSize = dpr * clamp(1.5 + 2.4 * pow(b, 0.42), 1.3, 6.5);
  vC = tint * clamp(0.22 + 1.5 * pow(b, 0.55), 0.0, 2.4) * twinkle;
}`
const starFragment = `
varying vec3 vC;
void main() {
  float d = length(gl_PointCoord - 0.5) * 2.0;
  gl_FragColor = vec4(vC * exp(-d * d * 3.5) * (1.0 - smoothstep(0.8, 1.0, d)), 1.0);
  #include <colorspace_fragment>
}`
const sunFragment = `
varying vec2 vUv;
void main() {
  float d = length(vUv - 0.5) * 2.0;
  float edge = 1.0 - smoothstep(0.55, 1.0, d);
  vec3 c = vec3(1.0, 0.95, 0.86) * 14.0 * (1.0 - smoothstep(0.035, 0.05, d));
  c += vec3(1.0, 0.80, 0.52) * (0.9 * exp(-d * 13.0) + 0.14 * exp(-d * 3.6)) * edge;
  gl_FragColor = vec4(c, 1.0);
  #include <colorspace_fragment>
}`
const moonFragment = `
uniform vec3 sun; varying vec3 vN; varying vec2 vUv;
void main() {
  float seas = 0.5 + 0.5 * sin(vUv.x * 31.0 + 3.0 * sin(vUv.y * 17.0)) * sin(vUv.y * 23.0);
  float l = smoothstep(-0.02, 0.25, dot(normalize(vN), sun));
  gl_FragColor = vec4(vec3(0.80, 0.79, 0.76) * (0.72 + 0.28 * seas) * (0.012 + l), 1.0);
  #include <colorspace_fragment>
}`
const plainVertex = `
varying vec2 vUv; varying vec3 vN;
void main() {
  vUv = uv; vN = mat3(modelMatrix) * normal;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`

export default function Sky({ sim, showFigures }) {
  const group = useRef(), starMat = useRef(), sun = useRef(), moon = useRef(), moonMat = useRef()
  const milky = useTexture(`${import.meta.env.BASE_URL}textures/milky-way.jpg`, (t) => {
    t.colorSpace = THREE.SRGBColorSpace
  })

  const starGeometry = useMemo(() => {
    const pos = new Float32Array(stars.length * 3), tint = new Float32Array(stars.length * 3)
    const c = new THREE.Color(), p = [0, 0, 0]
    stars.forEach(([ra, dec, , bv], i) => {
      pos.set(skyDir(ra, dec, p, FAR), i * 3)
      starColor(bv, c).toArray(tint, i * 3)
    })
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3))
    g.setAttribute('tint', new THREE.BufferAttribute(tint, 3))
    g.setAttribute('mag', new THREE.BufferAttribute(Float32Array.from(stars, (s) => s[2]), 1))
    return g
  }, [])
  const figureGeometry = useMemo(() => {
    const pts = []
    for (const line of figures) {
      for (let i = 1; i < line.length; i++) pts.push(...skyDir(...line[i - 1], [], FAR), ...skyDir(...line[i], [], FAR))
    }
    return new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(pts, 3))
  }, [])
  const starUniforms = useMemo(() => ({ time: { value: 0 }, dpr: { value: 1 } }), [])
  const moonUniforms = useMemo(() => ({ sun: { value: new THREE.Vector3(1, 0, 0) } }), [])

  useFrame(({ camera, clock, gl }) => {
    group.current.position.copy(camera.position) // the sky is infinitely far away
    starMat.current.uniforms.time.value = clock.elapsedTime
    starMat.current.uniforms.dpr.value = gl.getPixelRatio()
    const s = sunDir(sim.now)
    sun.current.position.fromArray(s).multiplyScalar(FAR * 0.95)
    sun.current.quaternion.copy(camera.quaternion)
    const m = moonRaDec(sim.now)
    moon.current.position.fromArray(skyDir(m.ra, m.dec, [], FAR * 0.9))
    moon.current.scale.setScalar((FAR * 0.9 * 0.2725 / m.distance) * 1.6) // drawn 1.6x life size
    moonMat.current.uniforms.sun.value.fromArray(s)
  })

  return (
    <group ref={group}>
      <mesh renderOrder={2}>
        <sphereGeometry args={[FAR * 1.05, 48, 32]} />
        <meshBasicMaterial map={milky} color="#8b98a8" side={THREE.BackSide} depthWrite={false} toneMapped={false} />
      </mesh>
      {showFigures && (
        <lineSegments geometry={figureGeometry} renderOrder={3}>
          <lineBasicMaterial color="#2dd4bf" transparent opacity={0.28} depthWrite={false} toneMapped={false} />
        </lineSegments>
      )}
      <points geometry={starGeometry} renderOrder={3}>
        <shaderMaterial ref={starMat} uniforms={starUniforms} vertexShader={starVertex} fragmentShader={starFragment}
          transparent depthWrite={false} blending={THREE.AdditiveBlending} />
      </points>
      <mesh ref={sun}>
        <planeGeometry args={[46, 46]} />
        <shaderMaterial vertexShader={plainVertex} fragmentShader={sunFragment} transparent depthWrite={false} blending={THREE.AdditiveBlending} />
      </mesh>
      <mesh ref={moon}>
        <sphereGeometry args={[1, 32, 24]} />
        <shaderMaterial ref={moonMat} uniforms={moonUniforms} vertexShader={plainVertex} fragmentShader={moonFragment} />
      </mesh>
    </group>
  )
}
