'use client';
import { ContactShadows, OrbitControls, RoundedBox } from '@react-three/drei';
import { Canvas, useFrame } from '@react-three/fiber';
import { useMemo, useRef } from 'react';
import * as THREE from 'three';

/* A wooden village balance in 3D. Demand sacks (blue) sit on the left pan, supply sacks (green)
   on the right. Each sack is 5 q. The beam tilts on a spring toward the heavier side, and new
   sacks drop from the sky and bounce when a lot is published. */

const L = 2.5; // half beam length
const MAXA = 0.26; // max tilt (rad)

function sackGeo() {
  const pts = [
    [0, 0], [0.26, 0.02], [0.34, 0.12], [0.36, 0.3], [0.32, 0.46], [0.22, 0.56], [0.12, 0.6], [0.14, 0.7], [0.08, 0.74], [0, 0.74],
  ].map(([x, y]) => new THREE.Vector2(x, y));
  const g = new THREE.LatheGeometry(pts, 9);
  g.computeVertexNormals();
  return g;
}
const SLOTS: [number, number, number][] = [
  [-0.38, 0, -0.2], [0.38, 0, -0.2], [0, 0, 0.3], [-0.38, 0, 0.42], [0.38, 0, 0.42], [0, 0, -0.55],
  [-0.2, 0.62, 0], [0.22, 0.62, 0.05], [0, 0.62, -0.38], [0.02, 0.62, 0.42], [0, 1.22, 0], [0.05, 1.22, -0.1],
];

function Sacks({ n, color, born }: { n: number; color: string; born: React.MutableRefObject<number[]> }) {
  const geo = useMemo(sackGeo, []);
  const refs = useRef<(THREE.Mesh | null)[]>([]);
  useFrame(({ clock }) => {
    const t = clock.elapsedTime;
    refs.current.forEach((m, i) => {
      if (!m) return;
      const b = born.current[i] ?? -10;
      if (b < 0) { m.position.y = SLOTS[i][1]; m.rotation.z = 0; return; }
      const k = Math.max(0, t - b);
      // fall from 4 units with a damped bounce
      const fall = Math.max(0, 4 - 9.8 * k * k * 1.2);
      const bounce = fall === 0 ? Math.abs(Math.sin((k - 0.58) * 9)) * 0.35 * Math.exp(-(k - 0.58) * 5) : 0;
      m.position.y = SLOTS[i][1] + fall + bounce;
      m.rotation.z = fall > 0 ? fall * 0.25 : Math.sin(k * 10) * 0.05 * Math.exp(-k * 3);
    });
  });
  return (
    <>
      {Array.from({ length: n }, (_, i) => (
        <mesh key={i} ref={(r) => { refs.current[i] = r; }} geometry={geo} position={SLOTS[i]} castShadow rotation={[0, i * 0.9, 0]}>
          <meshStandardMaterial color={color} flatShading roughness={0.9} />
        </mesh>
      ))}
    </>
  );
}

function Pan({ side, color, n, born, angle }: { side: -1 | 1; color: string; n: number; born: React.MutableRefObject<number[]>; angle: React.MutableRefObject<number> }) {
  const g = useRef<THREE.Group>(null);
  const strings = useRef<THREE.Group>(null);
  useFrame(() => {
    const a = angle.current;
    const x = side * L * Math.cos(a);
    const y = 2.05 + side * L * Math.sin(a);
    if (g.current) g.current.position.set(x, y - 1.15, 0);
    if (strings.current) strings.current.position.set(x, y, 0);
  });
  return (
    <>
      <group ref={strings}>
        <mesh position={[0, -0.55, 0]}>
          <cylinderGeometry args={[0.03, 0.03, 1.1, 6]} />
          <meshStandardMaterial color="#3B2A18" />
        </mesh>
      </group>
      <group ref={g}>
        <mesh castShadow receiveShadow>
          <cylinderGeometry args={[0.95, 0.8, 0.14, 28]} />
          <meshStandardMaterial color={side < 0 ? '#2B6FB0' : '#2F9A5B'} metalness={0.3} roughness={0.5} />
        </mesh>
        <group position={[0, 0.07, 0]}>
          <Sacks n={n} color={color} born={born} />
        </group>
      </group>
    </>
  );
}

function Rig({ demand, supply, prevSupply }: { demand: number; supply: number; prevSupply: number }) {
  const beam = useRef<THREE.Group>(null);
  const angle = useRef(0);
  const vel = useRef(0);
  const nd = Math.min(SLOTS.length, Math.ceil(demand / 5));
  const ns = Math.min(SLOTS.length, Math.ceil(supply / 5));
  const prevN = Math.min(SLOTS.length, Math.ceil(prevSupply / 5));
  const bornS = useRef<number[]>([]);
  const bornD = useRef<number[]>([]);
  const clockRef = useRef(0);
  const lastNs = useRef(prevN);
  // When supply gains sacks, stamp their birth so they drop in.
  if (ns > lastNs.current) {
    for (let i = lastNs.current; i < ns; i++) bornS.current[i] = clockRef.current + 0.25 + (i - lastNs.current) * 0.18;
  }
  lastNs.current = ns;
  const mx = Math.max(demand, supply, 1);
  const target = Math.max(-MAXA, Math.min(MAXA, ((demand - supply) / mx) * MAXA));
  useFrame(({ clock }, dt) => {
    clockRef.current = clock.elapsedTime;
    // critically-under-damped spring toward the target tilt
    const k = 22;
    const c = 3.2;
    vel.current += (-(angle.current - target) * k - vel.current * c) * Math.min(dt, 0.05);
    angle.current += vel.current * Math.min(dt, 0.05);
    if (beam.current) beam.current.rotation.z = angle.current;
  });
  return (
    <>
      {/* base */}
      <mesh position={[0, 0.12, 0]} receiveShadow castShadow>
        <cylinderGeometry args={[1.1, 1.3, 0.24, 8]} />
        <meshStandardMaterial color="#13463E" flatShading />
      </mesh>
      <mesh position={[0, 1.08, 0]} castShadow>
        <cylinderGeometry args={[0.12, 0.26, 1.9, 8]} />
        <meshStandardMaterial color="#1B5A4F" flatShading />
      </mesh>
      <group ref={beam} position={[0, 2.05, 0]}>
        <RoundedBox args={[L * 2 + 0.3, 0.2, 0.24]} radius={0.08} castShadow>
          <meshStandardMaterial color="#B97A3D" roughness={0.75} />
        </RoundedBox>
        <mesh position={[-L + 0.7, 0.12, 0]}><boxGeometry args={[1.3, 0.05, 0.26]} /><meshStandardMaterial color="#2B6FB0" /></mesh>
        <mesh position={[L - 0.7, 0.12, 0]}><boxGeometry args={[1.3, 0.05, 0.26]} /><meshStandardMaterial color="#2F9A5B" /></mesh>
        {/* pointer needle */}
        <mesh position={[0, 0.5, 0]}><coneGeometry args={[0.07, 0.8, 4]} /><meshStandardMaterial color="#F6C45D" /></mesh>
      </group>
      <mesh position={[0, 2.05, 0.14]}>
        <sphereGeometry args={[0.17, 16, 12]} />
        <meshStandardMaterial color="#F6C45D" metalness={0.5} roughness={0.3} />
      </mesh>
      <Pan side={-1} color="#4E8FD0" n={nd} born={bornD} angle={angle} />
      <Pan side={1} color="#4FB874" n={ns} born={bornS} angle={angle} />
    </>
  );
}

export default function Scale3D({ demand, supply, prevSupply, dark }: { demand: number; supply: number; prevSupply: number; dark: boolean }) {
  return (
    <Canvas shadows dpr={[1, 1.75]} camera={{ position: [0, 3.1, 7.4], fov: 40 }} gl={{ alpha: true, antialias: true }}>
      <ambientLight intensity={dark ? 0.55 : 0.75} />
      <directionalLight position={[3, 7, 5]} intensity={dark ? 1.1 : 1.6} castShadow shadow-mapSize={[1024, 1024]} color={dark ? '#CFE0FF' : '#FFF2D0'} />
      <pointLight position={[-4, 3, 3]} intensity={dark ? 18 : 6} color="#F6C45D" />
      <group position={[0, -1.1, 0]}>
        <Rig demand={demand} supply={supply} prevSupply={prevSupply} />
        <ContactShadows position={[0, 0.01, 0]} opacity={dark ? 0.6 : 0.35} scale={10} blur={2.4} far={4} />
      </group>
      <OrbitControls enableZoom={false} enablePan={false} minPolarAngle={Math.PI / 3.2} maxPolarAngle={Math.PI / 2.1} minAzimuthAngle={-0.7} maxAzimuthAngle={0.7} autoRotate autoRotateSpeed={0.4} />
    </Canvas>
  );
}
