import type { ReactionKind, ThrowCoordinates } from '../types/game';

/** Anti-spam cooldown between throws per player (5 seconds). */
export const THROW_COOLDOWN_MS = 5000;

/** Exact animation duration in milliseconds for each Ultimate Throw Attack. */
export const THROW_DURATION_MS: Record<ReactionKind, number> = {
  banana: 2500,
  cake: 3000,
  poop: 3500,
};

/** Exact Phase 3 impact timestamp in milliseconds (for screen shake, camera zoom & avatar reaction). */
export const THROW_IMPACT_MS: Record<ReactionKind, number> = {
  banana: 1000,
  cake: 1120,
  poop: 1260,
};

/**
 * Measures sender and target avatar centers relative to the `.table-felt` stage
 * and computes a smooth curved apex midpoint for 3D parabolic flight.
 */
export function measureThrowCoordinates(
  fromId: string,
  targetId: string,
  targetIsBottom: boolean
): ThrowCoordinates {
  if (typeof document === 'undefined') {
    return {
      fromX: 320,
      fromY: targetIsBottom ? 110 : 420,
      toX: 320,
      toY: targetIsBottom ? 420 : 110,
      midX: 365,
      midY: 200,
    };
  }

  const stageEl = document.querySelector('.table-felt');
  const stageRect = stageEl?.getBoundingClientRect();
  const stageW = stageRect?.width || 640;
  const stageH = stageRect?.height || 520;
  const originLeft = stageRect?.left || 0;
  const originTop = stageRect?.top || 0;

  const findAvatarCenter = (
    playerId: string,
    fallbackX: number,
    fallbackY: number
  ): { x: number; y: number } => {
    const escaped =
      typeof CSS !== 'undefined' && typeof CSS.escape === 'function'
        ? CSS.escape(playerId)
        : playerId.replace(/"/g, '\\"');
    const el = document.querySelector(`[data-avatar-id="${escaped}"]`);
    if (!el) return { x: fallbackX, y: fallbackY };
    const rect = el.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0) {
      return { x: fallbackX, y: fallbackY };
    }
    return {
      x: Math.round(rect.left + rect.width / 2 - originLeft),
      y: Math.round(rect.top + rect.height / 2 - originTop),
    };
  };

  const minSafeX = 48;
  const maxSafeX = Math.max(minSafeX, stageW - 48);
  const minSafeY = Math.max(62, Math.round(stageH * 0.13));
  const maxSafeY = Math.max(minSafeY + 20, Math.min(stageH - 54, Math.round(stageH * 0.9)));

  const clampPoint = (pt: { x: number; y: number }) => ({
    x: Math.max(minSafeX, Math.min(maxSafeX, pt.x)),
    y: Math.max(minSafeY, Math.min(maxSafeY, pt.y)),
  });

  const fromCenter = clampPoint(
    findAvatarCenter(
      fromId,
      stageW * 0.5,
      targetIsBottom ? minSafeY + 24 : maxSafeY - 20
    )
  );
  const toCenter = clampPoint(
    findAvatarCenter(
      targetId,
      stageW * 0.5,
      targetIsBottom ? maxSafeY - 20 : minSafeY + 24
    )
  );

  const dx = toCenter.x - fromCenter.x;
  const dy = toCenter.y - fromCenter.y;
  const dist = Math.hypot(dx, dy);

  // Moderate arc lift so the 3D projectile arcs visibly across the table without going off-screen
  const arcLift = Math.max(28, Math.min(72, dist * 0.18));
  // Subtle lateral curve so vertical throws still feel dynamic and 3D
  const lateralOffset =
    Math.abs(dx) < 40 ? (targetIsBottom ? -42 : 42) : dx > 0 ? -16 : 16;

  const midX = Math.max(
    minSafeX,
    Math.min(maxSafeX, Math.round((fromCenter.x + toCenter.x) / 2 + lateralOffset))
  );
  const midY = Math.max(
    minSafeY,
    Math.min(maxSafeY, Math.round((fromCenter.y + toCenter.y) / 2 - arcLift))
  );

  return {
    fromX: fromCenter.x,
    fromY: fromCenter.y,
    toX: toCenter.x,
    toY: toCenter.y,
    midX,
    midY,
  };
}
