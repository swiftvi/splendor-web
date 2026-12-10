import { useEffect, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { FlyingTokenEffect, useGameStore } from '../store/useGameStore';
import { SculptedChipVisual } from './TokenBank';
import { requestRenderFrame } from './renderScheduler';

function FlyingChip({ effect }: { effect: FlyingTokenEffect }) {
  const ref = useRef<THREE.Group>(null);
  const duration = 0.58;

  useFrame(() => {
    const group = ref.current;
    if (!group) return;
    const elapsedSec = (performance.now() - effect.createdAt) / 1000 - effect.delay;
    if (elapsedSec < 0) {
      group.visible = false;
      requestRenderFrame();
      return;
    }
    const rawT = Math.min(1, elapsedSec / duration);
    if (rawT >= 1) {
      if (group.visible) {
        group.visible = false;
        requestRenderFrame();
      }
      return;
    }

    group.visible = true;
    // Cubic ease-out for crisp toss feel
    const t = 1 - Math.pow(1 - rawT, 3);
    const x = THREE.MathUtils.lerp(effect.from[0], effect.to[0], t);
    const z = THREE.MathUtils.lerp(effect.from[2], effect.to[2], t);
    const baseY = THREE.MathUtils.lerp(effect.from[1], effect.to[1], t);
    const arc = Math.sin(rawT * Math.PI) * 1.45;

    group.position.set(x, baseY + arc, z);
    group.rotation.set(
      Math.sin(rawT * Math.PI) * 0.45,
      rawT * Math.PI * 2.0,
      Math.sin(rawT * Math.PI) * 0.25,
    );
    requestRenderFrame();
  });

  return (
    <group ref={ref} position={effect.from} visible={false}>
      <SculptedChipVisual
        color={effect.color}
        showCrystal
        showBottomDisc
      />
    </group>
  );
}

export function FlyingTokens() {
  const flyingTokens = useGameStore((s) => s.flyingTokens);
  const pruneExpiredFlyingTokens = useGameStore(
    (s) => s.pruneExpiredFlyingTokens,
  );

  useEffect(() => {
    if (flyingTokens.length === 0) return;
    const timer = setTimeout(() => {
      pruneExpiredFlyingTokens();
    }, 1500);
    return () => clearTimeout(timer);
  }, [flyingTokens, pruneExpiredFlyingTokens]);

  return (
    <group>
      {flyingTokens.map((ef) => (
        <FlyingChip key={ef.id} effect={ef} />
      ))}
    </group>
  );
}
