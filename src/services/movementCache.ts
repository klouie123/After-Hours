import type { MovementServerMessage, MovementSnapshotMessage } from '../../shared/manorMovement.ts';

/**
 * Pure cache reducer keeping the latest client-side 3D movement snapshot
 * synchronized across `movement:snapshot` and `movement:delta` frames
 * without importing 3D engine or waypoint runtime code into the 2D entry bundle.
 *
 * Enforces strict Ghost Realm quarantine so living and ghost actors can never
 * cross-contaminate the client snapshot cache.
 */
export function mergeMovementMessageIntoSnapshot(
  prev: MovementSnapshotMessage | null,
  message: MovementServerMessage
): MovementSnapshotMessage | null {
  if (message.type === 'movement:snapshot') {
    if (message.zone === 'ghost_realm') {
      const sanitized: Record<string, MovementSnapshotMessage['actors'][string]> = {};
      for (const [id, actor] of Object.entries(message.actors)) {
        if (actor.zone === 'ghost_realm') {
          sanitized[id] = actor;
        }
      }
      return { ...message, actors: sanitized };
    }
    const sanitized: Record<string, MovementSnapshotMessage['actors'][string]> = {};
    for (const [id, actor] of Object.entries(message.actors)) {
      if (actor.zone !== 'ghost_realm') {
        sanitized[id] = actor;
      }
    }
    return { ...message, actors: sanitized };
  }
  if (!prev || prev.roomId !== message.roomId) {
    return prev;
  }
  const nextActors = { ...prev.actors };
  for (const update of message.updates) {
    if (prev.zone === 'ghost_realm') {
      if (update.zone === 'ghost_realm') {
        nextActors[update.id] = update;
      } else {
        delete nextActors[update.id];
      }
    } else if (update.zone === 'ghost_realm') {
      delete nextActors[update.id];
    } else {
      nextActors[update.id] = update;
    }
  }
  return {
    ...prev,
    ts: message.ts,
    actors: nextActors,
  };
}
