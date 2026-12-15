'use client';
import { Float } from '@react-three/drei';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { useMemo, useRef } from 'react';
import * as THREE from 'three';

/* A low-poly "shivar" (village field) that sways in the wind. The selected crop floats above it.
   Day: warm sun. Night: moon and fireflies. The camera follows the pointer for depth. */

const hill = (x: number, z: number) => Math.sin(x * 0.35) * 0.35 + Math.cos(z * 0.5 + x * 0.12) * 0.28 + Math.sin(z * 0.9) * 0.08;

function Ground({ dark }: { dark: boolean }) {
  const geo = useMemo(() => {
    const g = new THREE.PlaneGeometry(44, 22, 88, 44);
    g.rotateX(-Math.PI / 2);
    const pos = g.attributes.position;
    const colors: number[] = [];
    const a = new THREE.Color(dark ? '#1B4A35' : '#5FA544');
    const b = new THREE.Color(dark ? '#13392A' : '#A9C94C');
    const c = new THREE.Color(dark ? '#3A3216' : '#E5C46A');
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      pos.setY(i, hill(x, z));
      const band = Math.floor((x + 22) / 3.2) % 3;
      const col = (band === 0 ? a : band === 1 ? b : c).clone().offsetHSL(0, 0, (Math.sin(z * 3) * 0.02));
      colors.push(col.r, col.g, col.b);
    }
    g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    g.computeVertexNormals();
    return g;
  }, [dark]);
  return (
    <mesh geometry={geo} position={[0, -0.6, -4]}>
      <meshStandardMaterial vertexColors flatShading roughness={1} />
    </mesh>
  );
}

function Crops({ dark, tint }: { dark: boolean; tint: string }) {
  const ref = useRef<THREE.InstancedMesh>(null);
  const heads = useRef<THREE.InstancedMesh>(null);
  const N = 520;
  const pts = useMemo(
    () =>
      Array.from({ length: N }, (_, i) => {
        const row = i % 26;
        const col = Math.floor(i / 26);
        const x = -13 + row * 1.04 + ((col * 7) % 3) * 0.12;
        const z = -11 + col * 0.62;
        return { x, z, y: hill(x, z + 4) - 0.6, h: 0.45 + ((i * 37) % 10) / 22, ph: (i * 0.71) % 6.28 };
      }),
    [],
  );
  const m = useMemo(() => new THREE.Object3D(), []);
  useFrame(({ clock }) => {
    const t = clock.elapsedTime;
    if (!ref.current || !heads.current) return;
    pts.forEach((p, i) => {
      const sway = Math.sin(t * 1.6 + p.ph + p.x * 0.3) * 0.16;
      m.position.set(p.x, p.y + p.h / 2, p.z);
      m.rotation.set(sway * 0.4, 0, sway);
      m.scale.set(1, p.h, 1);
      m.updateMatrix();
      ref.current!.setMatrixAt(i, m.matrix);
      m.position.set(p.x + Math.sin(sway) * p.h * 0.9, p.y + p.h * 0.98, p.z + sway * 0.2);
      m.scale.setScalar(0.9 + (i % 3) * 0.15);
      m.updateMatrix();
      heads.current!.setMatrixAt(i, m.matrix);
    });
    ref.current.instanceMatrix.needsUpdate = true;
    heads.current.instanceMatrix.needsUpdate = true;
  });
  return (
    <group position={[0, 0, 0]}>
      <instancedMesh ref={ref} args={[undefined, undefined, N]}>
        <cylinderGeometry args={[0.025, 0.045, 1, 4]} />
        <meshStandardMaterial color={dark ? '#2F7A4D' : '#3E8E3A'} flatShading />
      </instancedMesh>
      <instancedMesh ref={heads} args={[undefined, undefined, N]}>
        <icosahedronGeometry args={[0.09, 0]} />
        <meshStandardMaterial color={tint} flatShading emissive={dark ? tint : '#000'} emissiveIntensity={dark ? 0.25 : 0} />
      </instancedMesh>
    </group>
  );
}

function CropToken({ crop }: { crop: string }) {
  const g = useRef<THREE.Group>(null);
  useFrame(({ clock }) => { if (g.current) g.current.rotation.y = clock.elapsedTime * 0.6; });
  const body =
    crop === 'TO' ? (
      <>
        <mesh scale={[1, 0.82, 1]}><icosahedronGeometry args={[0.62, 2]} /><meshStandardMaterial color="#E5533D" flatShading roughness={0.4} /></mesh>
        {Array.from({ length: 5 }, (_, i) => (
          <mesh key={i} position={[Math.cos((i / 5) * 6.28) * 0.18, 0.5, Math.sin((i / 5) * 6.28) * 0.18]} rotation={[0, -(i / 5) * 6.28, 0.9]}>
            <coneGeometry args={[0.06, 0.32, 3]} /><meshStandardMaterial color="#2E8B3D" flatShading />
          </mesh>
        ))}
      </>
    ) : crop === 'MZ' ? (
      <>
        <mesh rotation={[0, 0, 0.25]}><capsuleGeometry args={[0.3, 0.9, 4, 10]} /><meshStandardMaterial color="#F2B51B" flatShading roughness={0.5} /></mesh>
        <mesh position={[-0.28, -0.1, 0]} rotation={[0, 0, 0.6]}><coneGeometry args={[0.22, 1.3, 4]} /><meshStandardMaterial color="#79B33E" flatShading /></mesh>
        <mesh position={[0.3, -0.25, 0.05]} rotation={[0, 0, -0.35]}><coneGeometry args={[0.2, 1.1, 4]} /><meshStandardMaterial color="#5E9A31" flatShading /></mesh>
      </>
    ) : (
      <>
        <mesh scale={[1, 0.9, 1]}><icosahedronGeometry args={[0.6, 2]} /><meshStandardMaterial color="#B4235A" flatShading roughness={0.35} /></mesh>
        <mesh position={[0, 0.62, 0]}><coneGeometry args={[0.16, 0.5, 6]} /><meshStandardMaterial color="#C8285F" flatShading /></mesh>
        <mesh position={[0, 0.98, 0]} rotation={[0, 0, 0.2]}><cylinderGeometry args={[0.02, 0.05, 0.4, 4]} /><meshStandardMaterial color="#5FA544" /></mesh>
      </>
    );
  return (
    <Float speed={2.2} rotationIntensity={0.4} floatIntensity={1.1}>
      <group ref={g} position={[2.6, 1.55, 1.2]}>{body}</group>
    </Float>
  );
}

function Sky({ dark }: { dark: boolean }) {
  const sun = useRef<THREE.Mesh>(null);
  const flies = useRef<THREE.Points>(null);
  const fly = useMemo(() => {
    const a = new Float32Array(140 * 3);
    for (let i = 0; i < 140; i++) { a[i * 3] = (Math.random() - 0.5) * 22; a[i * 3 + 1] = Math.random() * 2.2; a[i * 3 + 2] = -6 + Math.random() * 8; }
    return a;
  }, []);
  useFrame(({ clock }) => {
    const t = clock.elapsedTime;
    if (sun.current) sun.current.rotation.z = t * 0.2;
    if (flies.current) {
      const p = flies.current.geometry.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < p.count; i++) p.setY(i, fly[i * 3 + 1] + Math.sin(t * 0.9 + i) * 0.35);
      p.needsUpdate = true;
      (flies.current.material as THREE.PointsMaterial).opacity = 0.55 + Math.sin(t * 3) * 0.3;
    }
  });
  return (
    <>
      <mesh ref={sun} position={[-6.5, 3.6, -9]}>
        <circleGeometry args={[dark ? 0.9 : 1.15, dark ? 32 : 12]} />
        <meshBasicMaterial color={dark ? '#EDEBD5' : '#F6C45D'} />
      </mesh>
      {dark && (
        <points ref={flies}>
          <bufferGeometry><bufferAttribute attach="attributes-position" args={[fly, 3]} /></bufferGeometry>
          <pointsMaterial color="#E9FF8A" size={0.14} transparent opacity={0.8} sizeAttenuation />
        </points>
      )}
    </>
  );
}

function Rig() {
  const { camera, pointer } = useThree();
  const target = useMemo(() => new THREE.Vector3(0, 0.6, -2), []);
  useFrame(() => {
    camera.position.x += (pointer.x * 1.4 - camera.position.x) * 0.04;
    camera.position.y += (2.6 + pointer.y * 0.6 - camera.position.y) * 0.04;
    camera.lookAt(target);
  });
  return null;
}

export default function FieldScene({ dark, crop, tint }: { dark: boolean; crop: string; tint: string }) {
  return (
    <Canvas dpr={[1, 1.75]} camera={{ position: [0, 2.6, 7.5], fov: 42 }} gl={{ antialias: true, alpha: true }} frameloop="always">
      <fog attach="fog" args={[dark ? '#0A1A16' : '#EFE3BE', 9, 22]} />
      <hemisphereLight args={[dark ? '#5C7FA8' : '#FFF6D8', dark ? '#0B1F17' : '#6A8F3A', dark ? 0.6 : 1.1]} />
      <directionalLight position={[-5, 6, 3]} intensity={dark ? 0.5 : 1.6} color={dark ? '#BFD6FF' : '#FFE6A8'} />
      <Sky dark={dark} />
      <Ground dark={dark} />
      <Crops dark={dark} tint={tint} />
      <CropToken crop={crop} />
      <Rig />
    </Canvas>
  );
}
