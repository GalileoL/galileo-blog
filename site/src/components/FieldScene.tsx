import { OrbitControls } from '@react-three/drei/core/OrbitControls.js';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import { DynamicDrawUsage, Spherical } from 'three';
import type { BufferAttribute } from 'three';
import { combineWaves, fieldBounds, phaseSpeed } from '../lib/surface';
import type { FieldParams } from '../lib/surface';

export type ViewAction = 'left' | 'right' | 'up' | 'down' | 'in' | 'out' | 'reset';
export type ViewCommand = { action: ViewAction; sequence: number };

const cameraStart = [8, 8, 11] as const;
const pointsPerSide = 57;
const pointCount = pointsPerSide * pointsPerSide;

function makeGrid() {
  const positions = new Float32Array(pointCount * 3);
  const distances = new Float32Array(pointCount * 2);
  const colors = new Float32Array(pointCount * 3);
  const indices: number[] = [];
  const step = (2 * fieldBounds) / (pointsPerSide - 1);

  for (let row = 0; row < pointsPerSide; row++) {
    for (let column = 0; column < pointsPerSide; column++) {
      const index = row * pointsPerSide + column;
      positions[index * 3] = -fieldBounds + step * column;
      positions[index * 3 + 2] = -fieldBounds + step * row;
      if (column > 0) indices.push(index - 1, index);
      if (row > 0) indices.push(index - pointsPerSide, index);
    }
  }

  return { positions, colors, distances, indices: Uint16Array.from(indices) };
}

function WaveMesh({ params, running, reset }: { params: FieldParams; running: boolean; reset: number }) {
  const grid = useMemo(makeGrid, []);
  const colors = useRef<BufferAttribute>(null);
  const positions = useRef<BufferAttribute>(null);
  const phase = useRef(0);
  const invalidate = useThree((state) => state.invalidate);

  useEffect(() => {
    phase.current = 0;
    invalidate();
  }, [reset, invalidate]);

  useEffect(() => {
    const offset = params.separation / 2;
    for (let index = 0; index < pointCount; index++) {
      const x = grid.positions[index * 3];
      const z = grid.positions[index * 3 + 2];
      grid.distances[index * 2] = params.frequency * Math.hypot(x + offset, z);
      grid.distances[index * 2 + 1] = params.frequency * Math.hypot(x - offset, z);
    }
    invalidate();
  }, [grid, params.frequency, params.separation, invalidate]);

  useEffect(() => invalidate(), [params.amplitude, invalidate]);

  useFrame((_, delta) => {
    if (!positions.current || !colors.current) return;
    if (running) phase.current += Math.min(delta, 0.05) * phaseSpeed;

    for (let index = 0; index < pointCount; index++) {
      const left = grid.distances[index * 2] - phase.current;
      const right = grid.distances[index * 2 + 1] - phase.current;
      const wave = combineWaves(left, right);
      const light = (wave + 1) * 0.5;
      const channel = index * 3;
      grid.positions[channel + 1] = params.amplitude * wave;
      grid.colors[channel] = 0.10 + light * 0.61;
      grid.colors[channel + 1] = 0.21 + light * 0.65;
      grid.colors[channel + 2] = 0.06 + light * 0.23;
    }

    positions.current.needsUpdate = true;
    colors.current.needsUpdate = true;
  });

  return (
    <lineSegments frustumCulled={false}>
      <bufferGeometry>
        <bufferAttribute ref={positions} attach="attributes-position" args={[grid.positions, 3]} usage={DynamicDrawUsage} />
        <bufferAttribute ref={colors} attach="attributes-color" args={[grid.colors, 3]} usage={DynamicDrawUsage} />
        <bufferAttribute attach="index" args={[grid.indices, 1]} />
      </bufferGeometry>
      <lineBasicMaterial vertexColors transparent opacity={0.78} />
    </lineSegments>
  );
}

function View({ command, active }: { command: ViewCommand; active: boolean }) {
  const { camera, size, invalidate } = useThree();
  const zoom = Math.min(size.width / 16.8, size.height / 11);
  const previous = useRef(-1);

  useEffect(() => {
    if (!('isOrthographicCamera' in camera)) return;

    if (previous.current !== command.sequence) {
      previous.current = command.sequence;
      const position = new Spherical().setFromVector3(camera.position);
      switch (command.action) {
        case 'left': position.theta -= 0.18; break;
        case 'right': position.theta += 0.18; break;
        case 'up': position.phi = Math.max(0.18, position.phi - 0.14); break;
        case 'down': position.phi = Math.min(Math.PI / 2 - 0.05, position.phi + 0.14); break;
        case 'in': camera.zoom = Math.min(zoom * 2.4, camera.zoom * 1.15); break;
        case 'out': camera.zoom = Math.max(zoom * 0.55, camera.zoom / 1.15); break;
        case 'reset': position.setFromCartesianCoords(...cameraStart); camera.zoom = zoom; break;
      }
      camera.position.setFromSpherical(position);
    }

    camera.zoom = Math.min(zoom * 2.4, Math.max(zoom * 0.55, camera.zoom));
    camera.lookAt(0, 0, 0);
    camera.updateProjectionMatrix();
    invalidate();
  }, [camera, command, invalidate, zoom]);

  // Reframe when the viewport changes, including entry to and exit from fullscreen.
  useEffect(() => {
    if (!('isOrthographicCamera' in camera)) return;
    camera.zoom = zoom;
    camera.updateProjectionMatrix();
    invalidate();
  }, [camera, invalidate, zoom]);

  return <OrbitControls enabled={active} enablePan={false} enableDamping={false}
    minPolarAngle={0.18} maxPolarAngle={Math.PI / 2 - 0.05} minZoom={zoom * 0.55} maxZoom={zoom * 2.4}
    enableZoom={false} />;
}

function Ground({ params }: { params: FieldParams }) {
  const markerY = -1.65;
  return (
    <>
      <gridHelper args={[12, 12, '#5e7248', '#384431']} position={[0, markerY, 0]} />
      {[-1, 1].map((side) => (
        <mesh key={side} position={[side * params.separation / 2, markerY + 0.01, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <ringGeometry args={[0.14, 0.24, 24]} />
          <meshBasicMaterial color="#d9f492" />
        </mesh>
      ))}
    </>
  );
}

function ContextWatcher({ onFailure }: { onFailure: () => void }) {
  const canvas = useThree((state) => state.gl.domElement);
  useEffect(() => {
    canvas.addEventListener('webglcontextlost', onFailure);
    return () => canvas.removeEventListener('webglcontextlost', onFailure);
  }, [canvas, onFailure]);
  return null;
}

interface Props {
  params: FieldParams;
  active: boolean;
  running: boolean;
  command: ViewCommand;
  reset: number;
  onFailure: () => void;
  onReady: () => void;
}

export default function FieldScene({ params, active, running, command, reset, onFailure, onReady }: Props) {
  return (
    <Canvas
      orthographic
      camera={{ position: [...cameraStart], near: 0.1, far: 100 }}
      frameloop={!active ? 'never' : running ? 'always' : 'demand'}
      dpr={[1, 1.5]}
      gl={{ antialias: true, alpha: true, powerPreference: 'low-power' }}
      onCreated={onReady}
    >
      <ContextWatcher onFailure={onFailure} />
      <Ground params={params} />
      <WaveMesh params={params} running={active && running} reset={reset} />
      <View active={active} command={command} />
    </Canvas>
  );
}
