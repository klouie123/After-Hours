import type { MovementServerMessage, MovementSnapshotMessage } from '../../shared/manorMovement.ts';

/**
 * Pure cache reducer keeping the latest client-side 3D movement snapshot
 * synchronized across `movement:snapshot` and `movement:delta` frames
 * without importing 3D engine or waypoint runtime code into the 2D entry bundle.
 */
export function mergeMovementMessageIntoSnapshot(
  prev: MovementSnapshotMessage | null,
  message: MovementServerMessage
): MovementSnapshotMessage | null {
  if (message.type === 'movement:snapshot') {
    return message;
  }
  if (!prev || prev.roomId !== message.roomId) {
    return prev;
  }
  const nextActors = { ...prev.actors };
  for (const update of message.updates) {
    nextActors[update.id] = update;
  }
  return {
    ...prev,
    ts: message.ts,
    actors: nextActors,
  };
}
