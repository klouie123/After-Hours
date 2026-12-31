// server.ts
import express from "express";
import http from "node:http";
import crypto4 from "node:crypto";
import path from "node:path";
import fs from "node:fs";
import { WebSocketServer, WebSocket } from "ws";
import { z as z2 } from "zod";
import "dotenv/config";

// server/gameManager.ts
import crypto from "node:crypto";

// shared/types.ts
function normalizeGameMode(mode) {
  return mode === "3d" ? "3d" : "2d";
}

// shared/botConfig.ts
var BOT_DIFFICULTIES = Object.freeze([
  "EASY",
  "NORMAL",
  "HARD"
]);
var BOT_PERSONALITIES = Object.freeze([
  "QUIET",
  "TALKATIVE",
  "SUSPICIOUS",
  "DEFENSIVE",
  "ANALYTICAL",
  "MANIPULATIVE",
  "FRIENDLY",
  "UNPREDICTABLE"
]);
var BOT_LANGUAGES = Object.freeze([
  "ENGLISH",
  "FILIPINO"
]);
var DEFAULT_BOT_DIFFICULTY = "NORMAL";
var DEFAULT_BOT_PERSONALITY = "UNPREDICTABLE";
var DEFAULT_BOT_LANGUAGE = "ENGLISH";
var BOT_NAME_POOL = Object.freeze([
  "Victor",
  "Elena",
  "Marcus",
  "Isabella",
  "Adrian",
  "Evelyn",
  "Lucian",
  "Clara",
  "Sebastian",
  "Amelia",
  "Julian",
  "Celeste",
  "Dorian",
  "Nadia",
  "Arthur",
  "Vivienne",
  "Vincent",
  "Helena",
  "Theodore",
  "Beatrice"
]);
function isValidBotDifficulty(value) {
  return value === "EASY" || value === "NORMAL" || value === "HARD";
}
function isValidBotPersonality(value) {
  return value === "QUIET" || value === "TALKATIVE" || value === "SUSPICIOUS" || value === "DEFENSIVE" || value === "ANALYTICAL" || value === "MANIPULATIVE" || value === "FRIENDLY" || value === "UNPREDICTABLE";
}
function isValidBotLanguage(value) {
  return value === "ENGLISH" || value === "FILIPINO";
}
function normalizeBotDifficulty(value) {
  return isValidBotDifficulty(value) ? value : DEFAULT_BOT_DIFFICULTY;
}
function normalizeBotPersonality(value) {
  return isValidBotPersonality(value) ? value : DEFAULT_BOT_PERSONALITY;
}
function normalizeBotLanguage(value) {
  return isValidBotLanguage(value) ? value : DEFAULT_BOT_LANGUAGE;
}
function defaultPersonalityForProfile(profile) {
  if (profile === "defensive") return "DEFENSIVE";
  if (profile === "aggressive") return "SUSPICIOUS";
  return "UNPREDICTABLE";
}
function deriveProfileFromPersonality(personality) {
  if (personality === "DEFENSIVE" || personality === "QUIET" || personality === "FRIENDLY") {
    return "defensive";
  }
  if (personality === "SUSPICIOUS" || personality === "MANIPULATIVE") {
    return "aggressive";
  }
  return "random";
}
function pickNextBotName(existingNames) {
  const used = /* @__PURE__ */ new Set();
  for (const name of existingNames) {
    if (typeof name === "string") {
      used.add(name.trim().toLowerCase());
    }
  }
  for (const candidate of BOT_NAME_POOL) {
    if (!used.has(candidate.toLowerCase())) {
      return candidate;
    }
  }
  let n = 1;
  while (used.has(`bot guest ${n}`)) {
    n += 1;
  }
  return `Bot Guest ${n}`;
}

// shared/manorMovement.ts
var NIGHT_ACTION_CUTOFF_MS = 1e4;
var VOTING_RESULTS_REVEAL_MS = 5e3;
var EXILE_CINEMATIC_MS = 1e4;
var EXILE_DOOR_EXIT_Z = 10.4;
var MOVEMENT_SIM_INTERVAL_MS = 50;
var MOVEMENT_BROADCAST_INTERVAL_MS = 80;
var MOVEMENT_ALLOWED_PHASES = /* @__PURE__ */ new Set([
  "LOBBY",
  "MORNING_ANNOUNCEMENT",
  "NIGHT_INTRO"
]);
function isMovementAllowedInPhase(phase) {
  return MOVEMENT_ALLOWED_PHASES.has(phase);
}
function getZoneForPhase(phase) {
  return phase === "LOBBY" || phase === "MORNING_ANNOUNCEMENT" ? "foyer" : "council";
}
function isBedroomZone(zone) {
  return typeof zone === "string" && zone.startsWith("bedroom:");
}
function buildBedroomZoneId(roomId, matchId, playerId) {
  const safeRoom = roomId.replace(/:/g, "_");
  const safeMatch = matchId.replace(/:/g, "_");
  const safePlayer = playerId.replace(/:/g, "_");
  return `bedroom:${safeRoom}:${safeMatch}:${safePlayer}`;
}
function parseBedroomZone(zone) {
  if (!zone.startsWith("bedroom:")) return null;
  const rest = zone.slice("bedroom:".length);
  if (!rest) return null;
  const parts = rest.split(":");
  if (parts.length === 1) {
    return parts[0] ? { roomId: null, matchId: null, ownerId: parts[0] } : null;
  }
  if (parts.length === 3 && parts[0] && parts[1] && parts[2]) {
    return { roomId: parts[0], matchId: parts[1], ownerId: parts[2] };
  }
  return null;
}
function canViewerObserveActor(viewerPlayerId, isViewerAlive, isDisplayMode, actorZone, scope) {
  if (!isDisplayMode && !viewerPlayerId) {
    return false;
  }
  if (actorZone === "foyer" || actorZone === "council") {
    if (isDisplayMode) return true;
    if (scope?.phase === "LOBBY" || scope?.phase === "GAME_OVER" || scope?.isViewerCurrentlyExiling) {
      return true;
    }
    return isViewerAlive;
  }
  if (actorZone === "ghost_realm") {
    if (isDisplayMode || !viewerPlayerId) return false;
    if (scope?.phase === "GAME_OVER") return false;
    if (scope?.isViewerCurrentlyExiling) return false;
    return !isViewerAlive;
  }
  if (actorZone.startsWith("bedroom:")) {
    if (isDisplayMode || !viewerPlayerId || !isViewerAlive) return false;
    const parsed = parseBedroomZone(actorZone);
    if (!parsed) return false;
    if (scope?.roomId && parsed.roomId && parsed.roomId !== scope.roomId.replace(/:/g, "_")) {
      return false;
    }
    if (scope?.matchId && parsed.matchId && parsed.matchId !== scope.matchId.replace(/:/g, "_")) {
      return false;
    }
    const safeViewer = viewerPlayerId.replace(/:/g, "_");
    return parsed.ownerId === viewerPlayerId || parsed.ownerId === safeViewer;
  }
  return false;
}
var MANOR_DAIS_RADIUS = 5.65;
var MANOR_PILLAR_RING_RADIUS = 8.3;
var MANOR_OUTER_WALL_RADIUS = 10.6;
var MANOR_PROMENADE_RING_RADIUS = 5.05;
var MANOR_PROMENADE_RING_COUNT = 16;
var MANOR_ALCOVE_RADIUS = 6.25;
var MANOR_MIN_ACTOR_SEPARATION = 0.85;
var MANOR_PILLAR_CLEARANCE_RADIUS = 0.92;
var MANOR_SEAT_CLEARANCE_RADIUS = 0.56;
var FOYER_HALF_WIDTH = 11.2;
var FOYER_HALF_DEPTH = 8.8;
var FOYER_ACTOR_RADIUS = 0.42;
var FOYER_WALKABLE_BOUNDS = {
  minX: -FOYER_HALF_WIDTH + 0.95,
  maxX: FOYER_HALF_WIDTH - 0.95,
  minZ: -FOYER_HALF_DEPTH + 0.95,
  maxZ: FOYER_HALF_DEPTH - 0.95
};
var FOYER_OBSTACLES = [
  // Grand central hearth & mantelpiece along the west wall
  { id: "fireplace", minX: -11.2, maxX: -9.05, minZ: -2.55, maxZ: 2.55, height: 4.1 },
  // Flanking grand staircases on east and west corners rising toward upper gallery
  { id: "stair_west_north", minX: -10.8, maxX: -6.2, minZ: -8.6, maxZ: -5.4, height: 3.4 },
  { id: "stair_east_north", minX: 6.2, maxX: 10.8, minZ: -8.6, maxZ: -5.4, height: 3.4 },
  // East reading lounge cabinet / credenza opposite the fireplace
  { id: "east_credenza", minX: 9.7, maxX: 11.1, minZ: -2.2, maxZ: 2.2, height: 1.5 },
  // South entrance vestibule pilasters flanking massive double front doors
  { id: "entry_pillar_l", minX: -3.2, maxX: -2.2, minZ: 7.45, maxZ: 8.6, height: 6.5 },
  { id: "entry_pillar_r", minX: 2.2, maxX: 3.2, minZ: 7.45, maxZ: 8.6, height: 6.5 },
  // Cozy lounge seating flanking the fireplace hearth (with wide center walkway!)
  { id: "sofa_north", minX: -7.1, maxX: -4.2, minZ: -3.3, maxZ: -2.15, height: 0.95 },
  { id: "sofa_south", minX: -7.1, maxX: -4.2, minZ: 2.15, maxZ: 3.3, height: 0.95 },
  { id: "coffee_table_west", minX: -6.55, maxX: -4.75, minZ: -0.75, maxZ: 0.75, height: 0.55 },
  // East side sitting cluster
  { id: "sofa_east", minX: 5.5, maxX: 6.75, minZ: -1.75, maxZ: 1.75, height: 0.95 },
  { id: "coffee_table_east", minX: 3.9, maxX: 5.05, minZ: -0.95, maxZ: 0.95, height: 0.55 },
  // Structural gothic columns flanking the central passage
  { id: "col_nw", minX: -3.15, maxX: -2.15, minZ: -5.3, maxZ: -4.3, height: 6.8 },
  { id: "col_ne", minX: 2.15, maxX: 3.15, minZ: -5.3, maxZ: -4.3, height: 6.8 },
  { id: "col_sw", minX: -3.15, maxX: -2.15, minZ: 3.7, maxZ: 4.7, height: 6.8 },
  { id: "col_se", minX: 2.15, maxX: 3.15, minZ: 3.7, maxZ: 4.7, height: 6.8 }
];
var FOYER_WAYPOINTS = [
  { id: "foyer_center", kind: "foyer_center", x: 0, z: 0, yaw: Math.PI, neighbors: ["foyer_passage", "foyer_entry", "foyer_lounge_w", "foyer_lounge_e", "foyer_nw", "foyer_ne"] },
  { id: "foyer_passage", kind: "foyer_passage", x: 0, z: -5.6, yaw: Math.PI, neighbors: ["foyer_center", "foyer_nw", "foyer_ne"] },
  { id: "foyer_entry", kind: "foyer_entry", x: 0, z: 5.8, yaw: Math.PI, neighbors: ["foyer_center", "foyer_sw", "foyer_se"] },
  { id: "foyer_nw", kind: "foyer_stair", x: -4.6, z: -4.3, yaw: Math.PI * 0.75, neighbors: ["foyer_center", "foyer_passage", "foyer_hearth_n"] },
  { id: "foyer_ne", kind: "foyer_stair", x: 4.6, z: -4.3, yaw: -Math.PI * 0.75, neighbors: ["foyer_center", "foyer_passage", "foyer_east_n"] },
  { id: "foyer_lounge_w", kind: "foyer_lounge", x: -2.6, z: 0, yaw: -Math.PI / 2, neighbors: ["foyer_center", "foyer_hearth_n", "foyer_hearth_s", "foyer_sw"] },
  { id: "foyer_hearth_n", kind: "foyer_lounge", x: -8, z: -1.35, yaw: -Math.PI / 2, neighbors: ["foyer_nw", "foyer_lounge_w", "foyer_hearth_s"] },
  { id: "foyer_hearth_s", kind: "foyer_lounge", x: -8, z: 1.35, yaw: -Math.PI / 2, neighbors: ["foyer_sw", "foyer_lounge_w", "foyer_hearth_n"] },
  { id: "foyer_sw", kind: "foyer_entry", x: -5.4, z: 5.5, yaw: 0.4, neighbors: ["foyer_entry", "foyer_lounge_w", "foyer_hearth_s"] },
  { id: "foyer_lounge_e", kind: "foyer_lounge", x: 2.5, z: 0, yaw: Math.PI / 2, neighbors: ["foyer_center", "foyer_east_n", "foyer_east_s", "foyer_se"] },
  { id: "foyer_east_n", kind: "foyer_lounge", x: 7.9, z: -2.8, yaw: -Math.PI / 2, neighbors: ["foyer_ne", "foyer_lounge_e", "foyer_east_s"] },
  { id: "foyer_east_s", kind: "foyer_lounge", x: 7.9, z: 2.8, yaw: -Math.PI / 2, neighbors: ["foyer_se", "foyer_lounge_e", "foyer_east_n"] },
  { id: "foyer_se", kind: "foyer_entry", x: 5.4, z: 5.5, yaw: -0.4, neighbors: ["foyer_entry", "foyer_lounge_e", "foyer_east_s"] }
];
var FOYER_SPAWN_RING = [
  { x: 0, z: 2.6, yaw: Math.PI },
  { x: -1.4, z: 2.2, yaw: Math.PI * 0.9 },
  { x: 1.4, z: 2.2, yaw: -Math.PI * 0.9 },
  { x: -2.4, z: 0.9, yaw: Math.PI * 0.7 },
  { x: 2.4, z: 0.9, yaw: -Math.PI * 0.7 },
  { x: 0, z: 0.5, yaw: Math.PI },
  { x: -1.5, z: -1.2, yaw: Math.PI * 0.85 },
  { x: 1.5, z: -1.2, yaw: -Math.PI * 0.85 },
  { x: 0, z: -2.8, yaw: 0 },
  { x: -3.2, z: -1.5, yaw: Math.PI * 0.55 },
  { x: 3, z: -2.4, yaw: -Math.PI * 0.65 },
  { x: -1.2, z: 4.3, yaw: Math.PI },
  { x: 1.2, z: 4.3, yaw: Math.PI },
  { x: -4.4, z: 4.8, yaw: 0.6 },
  { x: 4.4, z: 4.8, yaw: -0.6 },
  { x: -4.4, z: -4.1, yaw: Math.PI * 0.6 },
  { x: 4.4, z: -4.1, yaw: -Math.PI * 0.6 },
  { x: -7.8, z: -0.1, yaw: -Math.PI / 2 },
  { x: 7.8, z: -2.4, yaw: -Math.PI / 2 },
  { x: 7.8, z: 2.4, yaw: -Math.PI / 2 }
];
var HUMAN_MAX_SPEED_MPS = 2.75;
var HUMAN_ACCEL_MPS2 = 12;
var HUMAN_DECEL_MPS2 = 14;
var ALCOVE_ANGLES = [
  Math.PI * 0.625,
  Math.PI * 0.875,
  Math.PI * 1.125,
  Math.PI * 1.375
];
function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}
function roundCoord(value) {
  return Math.round(value * 1e3) / 1e3;
}
function computeManorSeatRadius(playerCount) {
  return clamp(3.25 + Math.max(0, playerCount - 6) * 0.048, 3.25, 3.92);
}
function computeSeatYaw(x, z3) {
  return Math.atan2(-x, -z3);
}
function computeDirectionYaw(dx, dz) {
  return Math.atan2(dx, dz);
}
function normalizeAngleDelta(delta) {
  let d = delta;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}
function computeFoyerSpawnPosition(slotIndex, _playerCount) {
  const idx = (slotIndex % FOYER_SPAWN_RING.length + FOYER_SPAWN_RING.length) % FOYER_SPAWN_RING.length;
  const slot = FOYER_SPAWN_RING[idx];
  return {
    x: roundCoord(slot.x),
    z: roundCoord(slot.z),
    yaw: roundCoord(slot.yaw)
  };
}
function isValidFoyerPosition(x, z3, radius = FOYER_ACTOR_RADIUS) {
  if (!Number.isFinite(x) || !Number.isFinite(z3)) return false;
  if (x < FOYER_WALKABLE_BOUNDS.minX || x > FOYER_WALKABLE_BOUNDS.maxX || z3 < FOYER_WALKABLE_BOUNDS.minZ || z3 > FOYER_WALKABLE_BOUNDS.maxZ) {
    return false;
  }
  for (const obs of FOYER_OBSTACLES) {
    if (x > obs.minX - radius && x < obs.maxX + radius && z3 > obs.minZ - radius && z3 < obs.maxZ + radius) {
      return false;
    }
  }
  return true;
}
function clampAndSlideFoyerStep(curX, curZ, targetX, targetZ, radius = FOYER_ACTOR_RADIUS) {
  const cx = clamp(targetX, FOYER_WALKABLE_BOUNDS.minX, FOYER_WALKABLE_BOUNDS.maxX);
  const cz = clamp(targetZ, FOYER_WALKABLE_BOUNDS.minZ, FOYER_WALKABLE_BOUNDS.maxZ);
  if (isValidFoyerPosition(cx, cz, radius)) {
    return { x: cx, z: cz };
  }
  if (isValidFoyerPosition(cx, curZ, radius)) {
    return { x: cx, z: curZ };
  }
  if (isValidFoyerPosition(curX, cz, radius)) {
    return { x: curX, z: cz };
  }
  return { x: curX, z: curZ };
}
function connectBidirectional(nodes, aId, bId) {
  const a = nodes[aId];
  const b = nodes[bId];
  if (!a || !b || aId === bId) return;
  if (!a.neighbors.includes(bId)) a.neighbors.push(bId);
  if (!b.neighbors.includes(aId)) b.neighbors.push(aId);
}
function findNearestWaypointId(nodes, candidateIds, x, z3) {
  let bestId = null;
  let bestDistSq = Infinity;
  for (const id of candidateIds) {
    const n = nodes[id];
    if (!n) continue;
    const dx = n.x - x;
    const dz = n.z - z3;
    const dSq = dx * dx + dz * dz;
    if (dSq < bestDistSq) {
      bestDistSq = dSq;
      bestId = id;
    }
  }
  return bestId;
}
function buildFoyerWaypointGraph(playerCount) {
  const count = Math.max(1, Math.min(20, playerCount));
  const nodes = {};
  const ringNodeIds = [];
  const alcoveNodeIds = [];
  for (const wp of FOYER_WAYPOINTS) {
    nodes[wp.id] = {
      id: wp.id,
      kind: wp.kind,
      x: wp.x,
      z: wp.z,
      yaw: wp.yaw,
      neighbors: [...wp.neighbors]
    };
    if (wp.kind === "foyer_lounge" || wp.kind === "foyer_center") {
      ringNodeIds.push(wp.id);
    } else {
      alcoveNodeIds.push(wp.id);
    }
  }
  for (const wp of FOYER_WAYPOINTS) {
    for (const nextId of wp.neighbors) {
      connectBidirectional(nodes, wp.id, nextId);
    }
  }
  return {
    zone: "foyer",
    playerCount: count,
    seatRadius: computeManorSeatRadius(count),
    tableRadius: 0,
    daisRadius: 0,
    pillarRingRadius: 0,
    outerWallRadius: Math.hypot(FOYER_HALF_WIDTH, FOYER_HALF_DEPTH),
    nodes,
    seatNodeIds: [],
    standNodeIds: [],
    ringNodeIds,
    alcoveNodeIds
  };
}
function buildManorWaypointGraph(playerCount) {
  const count = Math.max(1, Math.min(20, playerCount));
  const seatRadius = computeManorSeatRadius(count);
  const tableRadius = clamp(seatRadius - 0.72, 2.25, 3.15);
  const standRadius = Math.min(MANOR_PROMENADE_RING_RADIUS - 0.35, seatRadius + 0.82);
  const nodes = {};
  const seatNodeIds = [];
  const standNodeIds = [];
  const ringNodeIds = [];
  const alcoveNodeIds = [];
  for (let j = 0; j < MANOR_PROMENADE_RING_COUNT; j++) {
    const theta = j / MANOR_PROMENADE_RING_COUNT * Math.PI * 2;
    const x = roundCoord(Math.sin(theta) * MANOR_PROMENADE_RING_RADIUS);
    const z3 = roundCoord(Math.cos(theta) * MANOR_PROMENADE_RING_RADIUS);
    const id = `ring_${j}`;
    nodes[id] = {
      id,
      kind: "ring",
      x,
      z: z3,
      yaw: roundCoord(computeSeatYaw(x, z3)),
      neighbors: []
    };
    ringNodeIds.push(id);
  }
  for (let j = 0; j < ringNodeIds.length; j++) {
    connectBidirectional(nodes, ringNodeIds[j], ringNodeIds[(j + 1) % ringNodeIds.length]);
  }
  ALCOVE_ANGLES.forEach((theta, k) => {
    const x = roundCoord(Math.sin(theta) * MANOR_ALCOVE_RADIUS);
    const z3 = roundCoord(Math.cos(theta) * MANOR_ALCOVE_RADIUS);
    const id = `alcove_${k}`;
    nodes[id] = {
      id,
      kind: "alcove",
      x,
      z: z3,
      yaw: roundCoord(computeSeatYaw(x, z3)),
      neighbors: []
    };
    alcoveNodeIds.push(id);
    const nearestRing = findNearestWaypointId(nodes, ringNodeIds, x, z3);
    if (nearestRing) connectBidirectional(nodes, id, nearestRing);
  });
  const slotTotal = Math.max(count, 6);
  const baseAngleOffset = Math.PI / slotTotal;
  for (let i = 0; i < count; i++) {
    const theta = i / count * Math.PI * 2 + baseAngleOffset;
    const sx = roundCoord(Math.sin(theta) * seatRadius);
    const sz = roundCoord(Math.cos(theta) * seatRadius);
    const seatId = `seat_${i}`;
    nodes[seatId] = {
      id: seatId,
      kind: "seat",
      x: sx,
      z: sz,
      yaw: roundCoord(computeSeatYaw(sx, sz)),
      seatIndex: i,
      neighbors: []
    };
    seatNodeIds.push(seatId);
    const tx = roundCoord(Math.sin(theta) * standRadius);
    const tz = roundCoord(Math.cos(theta) * standRadius);
    const standId = `stand_${i}`;
    nodes[standId] = {
      id: standId,
      kind: "stand",
      x: tx,
      z: tz,
      yaw: roundCoord(computeSeatYaw(tx, tz)),
      seatIndex: i,
      neighbors: []
    };
    standNodeIds.push(standId);
    connectBidirectional(nodes, seatId, standId);
    const nearestRing = findNearestWaypointId(nodes, ringNodeIds, tx, tz);
    if (nearestRing) connectBidirectional(nodes, standId, nearestRing);
  }
  return {
    zone: "council",
    playerCount: count,
    seatRadius,
    tableRadius,
    daisRadius: MANOR_DAIS_RADIUS,
    pillarRingRadius: MANOR_PILLAR_RING_RADIUS,
    outerWallRadius: MANOR_OUTER_WALL_RADIUS,
    nodes,
    seatNodeIds,
    standNodeIds,
    ringNodeIds,
    alcoveNodeIds
  };
}
function isValidWaypointId(graph, nodeId) {
  return typeof nodeId === "string" && Object.prototype.hasOwnProperty.call(graph.nodes, nodeId);
}
function isValidManorPosition(graph, x, z3, options) {
  if (!Number.isFinite(x) || !Number.isFinite(z3)) return false;
  if (graph.zone === "foyer") {
    return isValidFoyerPosition(x, z3);
  }
  if (graph.zone === "ghost_realm") {
    return isValidGhostRealmPosition(x, z3);
  }
  if (isBedroomZone(graph.zone)) {
    return isValidBedroomPosition(x, z3);
  }
  const r = Math.hypot(x, z3);
  if (r > graph.outerWallRadius - 1.1) return false;
  if (r < graph.tableRadius + 0.12) return false;
  for (let i = 0; i < 8; i++) {
    if (i === 4) continue;
    const angle = i / 8 * Math.PI * 2;
    const px = Math.sin(angle) * graph.pillarRingRadius;
    const pz = Math.cos(angle) * graph.pillarRingRadius;
    if (Math.hypot(x - px, z3 - pz) < MANOR_PILLAR_CLEARANCE_RADIUS) {
      return false;
    }
  }
  for (const seatId of graph.seatNodeIds) {
    const seatNode = graph.nodes[seatId];
    if (!seatNode) continue;
    if (options?.allowSeatSlotIndex !== void 0 && seatNode.seatIndex === options.allowSeatSlotIndex) {
      continue;
    }
    if (Math.hypot(x - seatNode.x, z3 - seatNode.z) < MANOR_SEAT_CLEARANCE_RADIUS) {
      return false;
    }
  }
  return true;
}
function findShortestWaypointPath(graph, fromNodeId, toNodeId) {
  if (!isValidWaypointId(graph, fromNodeId) || !isValidWaypointId(graph, toNodeId)) {
    return [];
  }
  if (fromNodeId === toNodeId) return [fromNodeId];
  const queue = [fromNodeId];
  const visited = /* @__PURE__ */ new Set([fromNodeId]);
  const parent = /* @__PURE__ */ new Map();
  while (queue.length > 0) {
    const cur = queue.shift();
    const node = graph.nodes[cur];
    if (!node) continue;
    const neighbors = node.neighbors.slice().sort();
    for (const next of neighbors) {
      if (visited.has(next)) continue;
      visited.add(next);
      parent.set(next, cur);
      if (next === toNodeId) {
        const path2 = [toNodeId];
        let step = cur;
        while (step !== void 0) {
          path2.push(step);
          step = parent.get(step);
        }
        path2.reverse();
        return path2;
      }
      queue.push(next);
    }
  }
  return [];
}
var BEDROOM_HALF_WIDTH = 5.2;
var BEDROOM_HALF_DEPTH = 4.6;
var BEDROOM_ACTOR_RADIUS = 0.36;
var BED_MATTRESS_TOP_Y = 0.62;
var BEDROOM_WALKABLE_BOUNDS = {
  minX: -BEDROOM_HALF_WIDTH + 0.45,
  maxX: BEDROOM_HALF_WIDTH - 0.45,
  minZ: -BEDROOM_HALF_DEPTH + 0.45,
  maxZ: BEDROOM_HALF_DEPTH - 0.45
};
var BEDROOM_OBSTACLES = [
  // Four-poster gothic bed against north wall
  { id: "bed", minX: -1.35, maxX: 1.35, minZ: -4.25, maxZ: -1.65, height: 2.35 },
  // Matching bedside nightstands
  { id: "nightstand_west", minX: -2.35, maxX: -1.55, minZ: -4.1, maxZ: -3.25, height: 0.72 },
  { id: "nightstand_east", minX: 1.55, maxX: 2.35, minZ: -4.1, maxZ: -3.25, height: 0.72 },
  // Carved oak wardrobe on west wall
  { id: "wardrobe", minX: -5.1, maxX: -4.05, minZ: -1.25, maxZ: 1.35, height: 2.45 },
  // Writing desk & chair on east wall
  { id: "desk", minX: 3.65, maxX: 5.05, minZ: -1.1, maxZ: 1.2, height: 0.85 },
  // Hope chest in south-west corner
  { id: "chest", minX: -4.25, maxX: -2.35, minZ: 3.15, maxZ: 4.15, height: 0.72 },
  // Small private stone hearth in south-east corner
  { id: "hearth", minX: 2.15, maxX: 4.15, minZ: 3.35, maxZ: 4.45, height: 2.15 }
];
var BEDROOM_BED_ANCHOR = {
  nodeId: "bed_sleep",
  x: 0,
  z: -2.95,
  /** Facing south (toward foot of bed) while supine; head rests on north pillow. */
  yaw: 0,
  mattressTopY: BED_MATTRESS_TOP_Y,
  pillowZ: -3.72
};
var BEDROOM_SPAWN_POS = {
  nodeId: "bedroom_spawn",
  x: 0,
  z: 1.9,
  yaw: Math.PI
};
var BEDROOM_WAYPOINTS = [
  { id: "bed_sleep", kind: "bedroom_bed", x: BEDROOM_BED_ANCHOR.x, z: BEDROOM_BED_ANCHOR.z, yaw: BEDROOM_BED_ANCHOR.yaw, neighbors: ["bedroom_center"] },
  { id: "bedroom_spawn", kind: "bedroom_floor", x: 0, z: 1.9, yaw: Math.PI, neighbors: ["bedroom_center", "bedroom_south_west", "bedroom_south_east"] },
  { id: "bedroom_center", kind: "bedroom_floor", x: 0, z: 0.35, yaw: Math.PI, neighbors: ["bedroom_spawn", "bedroom_west", "bedroom_east", "bedroom_north_west", "bedroom_north_east"] },
  { id: "bedroom_west", kind: "bedroom_floor", x: -2.2, z: 0.35, yaw: -Math.PI * 0.5, neighbors: ["bedroom_center", "bedroom_south_west", "bedroom_north_west"] },
  { id: "bedroom_east", kind: "bedroom_floor", x: 2.1, z: 0.35, yaw: Math.PI * 0.5, neighbors: ["bedroom_center", "bedroom_south_east", "bedroom_north_east"] },
  { id: "bedroom_south_west", kind: "bedroom_floor", x: -2, z: 2, yaw: Math.PI * 0.75, neighbors: ["bedroom_spawn", "bedroom_west"] },
  { id: "bedroom_south_east", kind: "bedroom_floor", x: 1.9, z: 2, yaw: -Math.PI * 0.75, neighbors: ["bedroom_spawn", "bedroom_east"] },
  { id: "bedroom_north_west", kind: "bedroom_floor", x: -2.2, z: -1, yaw: Math.PI * 0.2, neighbors: ["bedroom_center", "bedroom_west", "bedroom_bedside_west"] },
  { id: "bedroom_north_east", kind: "bedroom_floor", x: 2.1, z: -1, yaw: -Math.PI * 0.2, neighbors: ["bedroom_center", "bedroom_east", "bedroom_bedside_east"] },
  { id: "bedroom_bedside_west", kind: "bedroom_floor", x: -1.95, z: -2.25, yaw: Math.PI * 0.5, neighbors: ["bedroom_north_west"] },
  { id: "bedroom_bedside_east", kind: "bedroom_floor", x: 1.95, z: -2.25, yaw: -Math.PI * 0.5, neighbors: ["bedroom_north_east"] }
];
var BEDROOM_ROAM_NODE_IDS = BEDROOM_WAYPOINTS.filter((n) => n.kind === "bedroom_floor").map((n) => n.id);
function buildBedroomWaypointGraph() {
  const nodes = {};
  for (const raw of BEDROOM_WAYPOINTS) {
    nodes[raw.id] = {
      ...raw,
      neighbors: raw.neighbors.slice()
    };
  }
  return {
    zone: "foyer",
    // Base public type preserved; bedroom checks use BEDROOM_WAYPOINTS directly.
    playerCount: 1,
    seatRadius: 0,
    tableRadius: 0,
    daisRadius: 0,
    pillarRingRadius: 0,
    outerWallRadius: BEDROOM_HALF_WIDTH,
    nodes,
    seatNodeIds: [],
    standNodeIds: BEDROOM_ROAM_NODE_IDS.slice(),
    ringNodeIds: BEDROOM_ROAM_NODE_IDS.slice(),
    alcoveNodeIds: []
  };
}
function isValidBedroomPosition(x, z3) {
  if (!Number.isFinite(x) || !Number.isFinite(z3)) return false;
  if (x < BEDROOM_WALKABLE_BOUNDS.minX || x > BEDROOM_WALKABLE_BOUNDS.maxX || z3 < BEDROOM_WALKABLE_BOUNDS.minZ || z3 > BEDROOM_WALKABLE_BOUNDS.maxZ) {
    return false;
  }
  for (const obs of BEDROOM_OBSTACLES) {
    if (x > obs.minX - BEDROOM_ACTOR_RADIUS && x < obs.maxX + BEDROOM_ACTOR_RADIUS && z3 > obs.minZ - BEDROOM_ACTOR_RADIUS && z3 < obs.maxZ + BEDROOM_ACTOR_RADIUS) {
      return false;
    }
  }
  return true;
}
function clampAndSlideBedroomStep(curX, curZ, nextX, nextZ) {
  const cx = clamp(nextX, BEDROOM_WALKABLE_BOUNDS.minX, BEDROOM_WALKABLE_BOUNDS.maxX);
  const cz = clamp(nextZ, BEDROOM_WALKABLE_BOUNDS.minZ, BEDROOM_WALKABLE_BOUNDS.maxZ);
  if (isValidBedroomPosition(cx, cz)) {
    return { x: cx, z: cz };
  }
  if (isValidBedroomPosition(cx, curZ)) {
    return { x: cx, z: curZ };
  }
  if (isValidBedroomPosition(curX, cz)) {
    return { x: curX, z: cz };
  }
  return { x: curX, z: curZ };
}
function smoothstep01(t) {
  const c = clamp(t, 0, 1);
  return c * c * (3 - 2 * c);
}
function samplePolyline(points, u) {
  if (points.length === 0) return { x: 0, z: 0, yaw: 0 };
  if (points.length === 1) return { x: points[0].x, z: points[0].z, yaw: 0 };
  const cumLengths = [0];
  let total = 0;
  for (let i = 1; i < points.length; i++) {
    const len = Math.hypot(points[i].x - points[i - 1].x, points[i].z - points[i - 1].z);
    total += len;
    cumLengths.push(total);
  }
  if (total <= 1e-6) {
    const last2 = points[points.length - 1];
    return { x: last2.x, z: last2.z, yaw: 0 };
  }
  const targetDist = clamp(u, 0, 1) * total;
  for (let i = 1; i < points.length; i++) {
    const segStart = cumLengths[i - 1];
    const segEnd = cumLengths[i];
    if (targetDist <= segEnd || i === points.length - 1) {
      const segLen = Math.max(1e-6, segEnd - segStart);
      const frac = clamp((targetDist - segStart) / segLen, 0, 1);
      const a = points[i - 1];
      const b = points[i];
      return {
        x: roundCoord(a.x + (b.x - a.x) * frac),
        z: roundCoord(a.z + (b.z - a.z) * frac),
        yaw: roundCoord(computeDirectionYaw(b.x - a.x, b.z - a.z))
      };
    }
  }
  const last = points[points.length - 1];
  const prev = points[points.length - 2];
  return {
    x: last.x,
    z: last.z,
    yaw: roundCoord(computeDirectionYaw(last.x - prev.x, last.z - prev.z))
  };
}
function evaluateExileTimeline(rawProgress, seatIndex, playerCount, councilGraph) {
  const progress = clamp(Number.isFinite(rawProgress) ? rawProgress : 0, 0, 1);
  const graph = councilGraph ?? buildManorWaypointGraph(playerCount);
  const safeCount = Math.max(1, graph.playerCount);
  const safeSeatIndex = (seatIndex % safeCount + safeCount) % safeCount;
  const seatId = `seat_${safeSeatIndex}`;
  const seatNode = graph.nodes[seatId] ?? graph.nodes.seat_0;
  const standId = `stand_${safeSeatIndex}`;
  const standNode = graph.nodes[standId] ?? seatNode;
  const pathIds = findShortestWaypointPath(graph, seatNode.id, "ring_8");
  const councilWaypoints = pathIds.length > 0 ? pathIds.map((id) => ({ x: graph.nodes[id].x, z: graph.nodes[id].z })) : [
    { x: seatNode.x, z: seatNode.z },
    { x: standNode.x, z: standNode.z }
  ];
  councilWaypoints.push({ x: 0, z: -9.85 });
  const passageDoorOpen = progress < 0.06 ? 0 : progress < 0.24 ? smoothstep01((progress - 0.06) / 0.18) : 1;
  const frontDoorOpen = progress < 0.54 ? 0 : progress < 0.68 ? smoothstep01((progress - 0.54) / 0.14) : progress < 0.88 ? 1 : progress < 0.98 ? 1 - smoothstep01((progress - 0.88) / 0.1) : 0;
  const exteriorFade = progress < 0.76 ? 0 : progress < 0.88 ? smoothstep01((progress - 0.76) / 0.12) : 1;
  const inCutTransition = progress >= 0.415 && progress < 0.445;
  if (progress <= 0.12) {
    const turnAlpha = progress <= 0.05 ? 0 : smoothstep01((progress - 0.05) / 0.07);
    const outYaw = computeDirectionYaw(standNode.x - seatNode.x, standNode.z - seatNode.z);
    const yaw = roundCoord(seatNode.yaw + normalizeAngleDelta(outYaw - seatNode.yaw) * turnAlpha);
    return {
      progress,
      zone: "council",
      pose: progress < 0.05 ? "seated" : "standing",
      nodeId: seatNode.id,
      x: seatNode.x,
      z: seatNode.z,
      yaw,
      speed: 0,
      passageDoorOpen,
      frontDoorOpen: 0,
      exteriorFade: 0,
      inCutTransition: false
    };
  }
  if (progress < 0.42) {
    const u = (progress - 0.12) / 0.3;
    const sampled = samplePolyline(councilWaypoints, u);
    const nearest = findNearestWaypointId(graph.nodes, Object.keys(graph.nodes), sampled.x, sampled.z) ?? "ring_8";
    return {
      progress,
      zone: "council",
      pose: "walking",
      nodeId: nearest,
      x: sampled.x,
      z: sampled.z,
      yaw: sampled.yaw,
      speed: 2.35,
      passageDoorOpen,
      frontDoorOpen: 0,
      exteriorFade: 0,
      inCutTransition
    };
  }
  if (progress < 0.88) {
    const u = (progress - 0.42) / 0.46;
    const startZ = -4;
    const z3 = roundCoord(startZ + (EXILE_DOOR_EXIT_Z - startZ) * u);
    return {
      progress,
      zone: "foyer",
      pose: "walking",
      nodeId: z3 < -2 ? "foyer_passage" : z3 < 3 ? "foyer_center" : "foyer_entry",
      x: 0,
      z: z3,
      yaw: 0,
      speed: 2.8,
      passageDoorOpen: 1,
      frontDoorOpen,
      exteriorFade,
      inCutTransition
    };
  }
  return {
    progress,
    zone: "foyer",
    pose: "standing",
    nodeId: "foyer_entry",
    x: 0,
    z: EXILE_DOOR_EXIT_Z,
    yaw: 0,
    speed: 0,
    passageDoorOpen: 1,
    frontDoorOpen,
    exteriorFade: 1,
    inCutTransition: false
  };
}
var GHOST_REALM_HALF_WIDTH = 9.2;
var GHOST_REALM_HALF_DEPTH = 8.4;
var GHOST_REALM_ACTOR_RADIUS = 0.4;
var GHOST_REALM_WALKABLE_BOUNDS = {
  minX: -GHOST_REALM_HALF_WIDTH + 0.9,
  maxX: GHOST_REALM_HALF_WIDTH - 0.9,
  minZ: -GHOST_REALM_HALF_DEPTH + 0.9,
  maxZ: GHOST_REALM_HALF_DEPTH - 0.9
};
var GHOST_REALM_OBSTACLES = [
  // Central sunken moonlit cenotaph & reflecting basin
  { id: "central_basin", minX: -1.35, maxX: 1.35, minZ: -1.35, maxZ: 1.35, height: 0.72 },
  // Four gothic cloister pillars framing the courtyard
  { id: "pillar_nw", minX: -5.15, maxX: -4.25, minZ: -4.55, maxZ: -3.65, height: 5.4 },
  { id: "pillar_ne", minX: 4.25, maxX: 5.15, minZ: -4.55, maxZ: -3.65, height: 5.4 },
  { id: "pillar_sw", minX: -5.15, maxX: -4.25, minZ: 3.65, maxZ: 4.55, height: 5.4 },
  { id: "pillar_se", minX: 4.25, maxX: 5.15, minZ: 3.65, maxZ: 4.55, height: 5.4 },
  // Side architectural stone plinths & north memorial wall buttress (decorative only)
  { id: "west_plinth", minX: -7.9, maxX: -6.95, minZ: -1.1, maxZ: 1.1, height: 1.6 },
  { id: "east_plinth", minX: 6.95, maxX: 7.9, minZ: -1.1, maxZ: 1.1, height: 1.6 },
  { id: "north_memorial", minX: -1.8, maxX: 1.8, minZ: -7.25, maxZ: -6.25, height: 2.6 }
];
var GHOST_REALM_WAYPOINTS = [
  { id: "ghost_south", kind: "ghost_center", x: 0, z: 3.15, yaw: Math.PI, neighbors: ["ghost_sw", "ghost_se", "ghost_south_deep"] },
  { id: "ghost_north", kind: "ghost_center", x: 0, z: -3.15, yaw: 0, neighbors: ["ghost_nw", "ghost_ne", "ghost_north_arc"] },
  { id: "ghost_west", kind: "ghost_center", x: -3.15, z: 0, yaw: Math.PI * 0.5, neighbors: ["ghost_nw", "ghost_sw", "ghost_outer_w"] },
  { id: "ghost_east", kind: "ghost_center", x: 3.15, z: 0, yaw: -Math.PI * 0.5, neighbors: ["ghost_ne", "ghost_se", "ghost_outer_e"] },
  { id: "ghost_nw", kind: "ghost_cloister", x: -2.65, z: -2.65, yaw: Math.PI * 0.25, neighbors: ["ghost_north", "ghost_west"] },
  { id: "ghost_ne", kind: "ghost_cloister", x: 2.65, z: -2.65, yaw: -Math.PI * 0.25, neighbors: ["ghost_north", "ghost_east"] },
  { id: "ghost_sw", kind: "ghost_cloister", x: -2.65, z: 2.65, yaw: Math.PI * 0.75, neighbors: ["ghost_south", "ghost_west"] },
  { id: "ghost_se", kind: "ghost_cloister", x: 2.65, z: 2.65, yaw: -Math.PI * 0.75, neighbors: ["ghost_south", "ghost_east"] },
  { id: "ghost_outer_w", kind: "ghost_cloister", x: -5.65, z: 0, yaw: Math.PI * 0.5, neighbors: ["ghost_west", "ghost_alcove_nw", "ghost_alcove_sw"] },
  { id: "ghost_outer_e", kind: "ghost_cloister", x: 5.65, z: 0, yaw: -Math.PI * 0.5, neighbors: ["ghost_east", "ghost_alcove_ne", "ghost_alcove_se"] },
  { id: "ghost_south_deep", kind: "ghost_alcove", x: 0, z: 5.65, yaw: Math.PI, neighbors: ["ghost_south", "ghost_alcove_sw", "ghost_alcove_se"] },
  { id: "ghost_north_arc", kind: "ghost_alcove", x: 0, z: -5.15, yaw: 0, neighbors: ["ghost_north", "ghost_alcove_nw", "ghost_alcove_ne"] },
  { id: "ghost_alcove_nw", kind: "ghost_alcove", x: -6.25, z: -5.45, yaw: Math.PI * 0.25, neighbors: ["ghost_outer_w", "ghost_north_arc"] },
  { id: "ghost_alcove_ne", kind: "ghost_alcove", x: 6.25, z: -5.45, yaw: -Math.PI * 0.25, neighbors: ["ghost_outer_e", "ghost_north_arc"] },
  { id: "ghost_alcove_sw", kind: "ghost_alcove", x: -6.25, z: 5.45, yaw: Math.PI * 0.75, neighbors: ["ghost_outer_w", "ghost_south_deep"] },
  { id: "ghost_alcove_se", kind: "ghost_alcove", x: 6.25, z: 5.45, yaw: -Math.PI * 0.75, neighbors: ["ghost_outer_e", "ghost_south_deep"] }
];
var GHOST_REALM_ROAM_NODE_IDS = GHOST_REALM_WAYPOINTS.map((n) => n.id);
function buildGhostRealmWaypointGraph() {
  const nodes = {};
  for (const raw of GHOST_REALM_WAYPOINTS) {
    nodes[raw.id] = {
      ...raw,
      neighbors: raw.neighbors.slice()
    };
  }
  return {
    zone: "ghost_realm",
    playerCount: 1,
    seatRadius: 0,
    tableRadius: 0,
    daisRadius: 0,
    pillarRingRadius: 0,
    outerWallRadius: GHOST_REALM_HALF_WIDTH,
    nodes,
    seatNodeIds: [],
    standNodeIds: GHOST_REALM_ROAM_NODE_IDS.slice(),
    ringNodeIds: GHOST_REALM_ROAM_NODE_IDS.slice(),
    alcoveNodeIds: GHOST_REALM_WAYPOINTS.filter((n) => n.kind === "ghost_alcove").map((n) => n.id)
  };
}
function isValidGhostRealmPosition(x, z3, radius = GHOST_REALM_ACTOR_RADIUS) {
  if (!Number.isFinite(x) || !Number.isFinite(z3)) return false;
  if (x < GHOST_REALM_WALKABLE_BOUNDS.minX || x > GHOST_REALM_WALKABLE_BOUNDS.maxX || z3 < GHOST_REALM_WALKABLE_BOUNDS.minZ || z3 > GHOST_REALM_WALKABLE_BOUNDS.maxZ) {
    return false;
  }
  for (const obs of GHOST_REALM_OBSTACLES) {
    if (x > obs.minX - radius && x < obs.maxX + radius && z3 > obs.minZ - radius && z3 < obs.maxZ + radius) {
      return false;
    }
  }
  return true;
}
function clampAndSlideGhostRealmStep(curX, curZ, targetX, targetZ, radius = GHOST_REALM_ACTOR_RADIUS) {
  const cx = clamp(targetX, GHOST_REALM_WALKABLE_BOUNDS.minX, GHOST_REALM_WALKABLE_BOUNDS.maxX);
  const cz = clamp(targetZ, GHOST_REALM_WALKABLE_BOUNDS.minZ, GHOST_REALM_WALKABLE_BOUNDS.maxZ);
  if (isValidGhostRealmPosition(cx, cz, radius)) {
    return { x: cx, z: cz };
  }
  if (isValidGhostRealmPosition(cx, curZ, radius)) {
    return { x: cx, z: curZ };
  }
  if (isValidGhostRealmPosition(curX, cz, radius)) {
    return { x: curX, z: cz };
  }
  return { x: curX, z: curZ };
}
var GHOST_SPAWN_RING = [
  { x: 0, z: 3.15, yaw: Math.PI, nodeId: "ghost_south" },
  { x: -2.65, z: 2.65, yaw: Math.PI * 0.75, nodeId: "ghost_sw" },
  { x: 2.65, z: 2.65, yaw: -Math.PI * 0.75, nodeId: "ghost_se" },
  { x: -3.15, z: 0, yaw: Math.PI * 0.5, nodeId: "ghost_west" },
  { x: 3.15, z: 0, yaw: -Math.PI * 0.5, nodeId: "ghost_east" },
  { x: -2.65, z: -2.65, yaw: Math.PI * 0.25, nodeId: "ghost_nw" },
  { x: 2.65, z: -2.65, yaw: -Math.PI * 0.25, nodeId: "ghost_ne" },
  { x: 0, z: -3.15, yaw: 0, nodeId: "ghost_north" },
  { x: -5.65, z: 0, yaw: Math.PI * 0.5, nodeId: "ghost_outer_w" },
  { x: 5.65, z: 0, yaw: -Math.PI * 0.5, nodeId: "ghost_outer_e" },
  { x: 0, z: 5.65, yaw: Math.PI, nodeId: "ghost_south_deep" },
  { x: 0, z: -5.15, yaw: 0, nodeId: "ghost_north_arc" }
];
function computeGhostSpawnPosition(slotIndex, playerCount = 20) {
  const safeCount = Math.max(1, playerCount);
  const slot = (slotIndex % safeCount + safeCount) % safeCount;
  const candidate = GHOST_SPAWN_RING[slot % GHOST_SPAWN_RING.length];
  if (candidate && isValidGhostRealmPosition(candidate.x, candidate.z)) {
    return candidate;
  }
  const angle = slot / Math.max(6, safeCount) * Math.PI * 2;
  const rx = roundCoord(Math.sin(angle) * 3.15);
  const rz = roundCoord(Math.cos(angle) * 3.15);
  if (isValidGhostRealmPosition(rx, rz)) {
    return { x: rx, z: rz, yaw: roundCoord(computeSeatYaw(rx, rz)), nodeId: "ghost_south" };
  }
  return { x: 0, z: 3.15, yaw: Math.PI, nodeId: "ghost_south" };
}

// server/movementManager.ts
var BOT_WALK_SPEED_MPS = 1.45;
var BOT_RETURN_SPEED_MPS = 2.05;
var BOT_TURN_SPEED_RAD_SEC = 10.5;
var HUMAN_TURN_SPEED_RAD_SEC = 13.5;
var MIN_STEP_DT_SEC = 5e-3;
var MAX_STEP_DT_SEC = 0.5;
var RESUME_STEP_DT_SEC = 0.05;
var HITCH_CLAMP_DT_SEC = 0.15;
var EMIT_POS_EPSILON = 0.015;
var EMIT_YAW_EPSILON = 0.03;
var ARRIVAL_EPSILON = 0.04;
var HUMAN_INPUT_STALE_MS = 1200;
function blendActorYaw(currentYaw, targetYaw, turnSpeedRadSec, dtSec) {
  const diff = normalizeAngleDelta(targetYaw - currentYaw);
  const maxStep = turnSpeedRadSec * dtSec;
  if (Math.abs(diff) <= maxStep || Math.abs(diff) < 1e-3) {
    return targetYaw;
  }
  return currentYaw + Math.sign(diff) * maxStep;
}
function hashString(input) {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}
function nextMovementRng(state) {
  let t = state + 1831565813 >>> 0;
  let r = Math.imul(t ^ t >>> 15, 1 | t);
  r = r + Math.imul(r ^ r >>> 7, 61 | r) ^ r;
  return {
    value: ((r ^ r >>> 14) >>> 0) / 4294967296,
    next: t
  };
}
function toPublicActor(actor) {
  return {
    id: actor.id,
    zone: actor.zone,
    isBot: actor.isBot,
    nodeId: actor.nodeId,
    targetNodeId: actor.targetNodeId,
    x: Math.round(actor.x * 1e3) / 1e3,
    z: Math.round(actor.z * 1e3) / 1e3,
    yaw: Math.round(actor.yaw * 1e3) / 1e3,
    pose: actor.pose,
    speed: Math.round(actor.speed * 100) / 100,
    updatedAt: actor.updatedAt
  };
}
function markEmitted(actor) {
  actor.lastEmittedX = actor.x;
  actor.lastEmittedZ = actor.z;
  actor.lastEmittedYaw = actor.yaw;
  actor.lastEmittedPose = actor.pose;
  actor.lastEmittedZone = actor.zone;
  actor.lastEmittedTargetNodeId = actor.targetNodeId;
}
function hasMaterialChange(actor) {
  return Math.hypot(actor.x - actor.lastEmittedX, actor.z - actor.lastEmittedZ) > EMIT_POS_EPSILON || Math.abs(normalizeAngleDelta(actor.yaw - actor.lastEmittedYaw)) > EMIT_YAW_EPSILON || actor.pose !== actor.lastEmittedPose || actor.zone !== actor.lastEmittedZone || actor.targetNodeId !== actor.lastEmittedTargetNodeId;
}
function getGraphForZone(state, zone) {
  if (zone === "foyer") return state.foyerGraph;
  if (zone === "ghost_realm") return state.ghostRealmGraph;
  if (isBedroomZone(zone)) return state.bedroomGraph;
  return state.councilGraph;
}
function isNightBedroomPhase(phase) {
  return phase === "NIGHT_INTRO" || phase === "NIGHT_ACTIONS" || phase === "NIGHT_RESOLUTION";
}
function isPlayerCurrentlyExiling(room, playerId) {
  return Boolean(
    playerId && room.phase === "EXECUTION" && room.judgment?.exilePlayerId === playerId
  );
}
function shouldActorResideInGhostRealm(room, playerId, isAlive) {
  if (isAlive) return false;
  if (room.phase === "LOBBY" || room.phase === "GAME_OVER") return false;
  if (isPlayerCurrentlyExiling(room, playerId)) return false;
  return true;
}
function resolveMatchId(room) {
  return typeof room.matchId === "string" && room.matchId.trim().length > 0 ? room.matchId.trim() : "m1";
}
function sanitizeInputVector(rawDx, rawDz) {
  if (typeof rawDx !== "number" || typeof rawDz !== "number") return null;
  if (!Number.isFinite(rawDx) || !Number.isFinite(rawDz)) return null;
  const clampedDx = Math.max(-1, Math.min(1, rawDx));
  const clampedDz = Math.max(-1, Math.min(1, rawDz));
  const mag = Math.hypot(clampedDx, clampedDz);
  if (mag > 1) {
    return { dx: clampedDx / mag, dz: clampedDz / mag };
  }
  if (mag < 0.01) {
    return { dx: 0, dz: 0 };
  }
  return { dx: clampedDx, dz: clampedDz };
}
var MovementManager = class {
  constructor() {
    this.rooms = /* @__PURE__ */ new Map();
  }
  hasRoomState(roomId) {
    return this.rooms.has(roomId);
  }
  getRoomStateCount() {
    return this.rooms.size;
  }
  getBotState(roomId, actorId) {
    return this.getActorState(roomId, actorId);
  }
  getActorState(roomId, actorId) {
    const actor = this.rooms.get(roomId)?.actors.get(actorId);
    return actor ? toPublicActor(actor) : null;
  }
  setGhostBotTargetWaypoint(room, botId, destinationNodeId, now = Date.now()) {
    if (room.settings.gameMode !== "3d" || room.pause.isPaused) return false;
    const player = room.players.get(botId);
    if (!player || !player.isBot || player.isAlive) return false;
    const state = this.ensureRoomState(room, now);
    const actor = state.actors.get(botId);
    if (!actor || actor.zone !== "ghost_realm") return false;
    if (!isValidWaypointId(state.ghostRealmGraph, destinationNodeId)) return false;
    if (actor.nodeId === destinationNodeId && !actor.targetNodeId && actor.pathQueue.length === 0) {
      return true;
    }
    const currentDest = actor.pathQueue.length > 0 ? actor.pathQueue[actor.pathQueue.length - 1] : actor.targetNodeId;
    if (currentDest === destinationNodeId) {
      return true;
    }
    const path2 = findShortestWaypointPath(state.ghostRealmGraph, actor.nodeId, destinationNodeId);
    if (path2.length <= 1) {
      return actor.nodeId === destinationNodeId;
    }
    actor.pathQueue = path2.slice(1);
    actor.targetNodeId = actor.pathQueue[0];
    actor.pose = "walking";
    actor.speed = BOT_WALK_SPEED_MPS;
    actor.updatedAt = now;
    return true;
  }
  getGraph(roomId, zone) {
    const state = this.rooms.get(roomId);
    if (!state) return null;
    if (zone === "foyer") return state.foyerGraph;
    if (zone === "council") return state.councilGraph;
    if (zone === "ghost_realm") return state.ghostRealmGraph;
    if (zone && isBedroomZone(zone)) return state.bedroomGraph;
    return state.activeZone === "foyer" ? state.foyerGraph : state.councilGraph;
  }
  removeBot(roomId, botId) {
    const state = this.rooms.get(roomId);
    if (!state) return;
    state.actors.delete(botId);
    state.bedrooms.delete(botId);
  }
  getBedroomAssignment(roomId, playerId) {
    const rec = this.rooms.get(roomId)?.bedrooms.get(playerId);
    return rec ? { ...rec } : null;
  }
  getAllBedroomAssignments(roomId) {
    const state = this.rooms.get(roomId);
    if (!state) return [];
    return Array.from(state.bedrooms.values()).map((rec) => ({ ...rec }));
  }
  /**
   * Server-side authorization check for any direct bedroom access attempt.
   * Strictly rejects Display Mode, eliminated players, unauthorized players, and cross-room/cross-match IDs.
   */
  requestBedroomAccess(room, viewerPlayerId, requestedBedroomId, isDisplayMode) {
    if (room.settings.gameMode !== "3d") {
      return { ok: false, reason: "Bedrooms are only available in 3D mode." };
    }
    if (isDisplayMode || !viewerPlayerId) {
      return { ok: false, reason: "Display mode and unauthenticated sockets cannot access private bedrooms." };
    }
    const player = room.players.get(viewerPlayerId);
    if (!player || !player.isAlive) {
      return { ok: false, reason: "Only living participants may access their assigned private bedroom." };
    }
    const state = this.rooms.get(room.id);
    if (!state) {
      return { ok: false, reason: "Room movement state not initialized." };
    }
    const assignment = state.bedrooms.get(viewerPlayerId);
    if (!assignment) {
      return { ok: false, reason: "No bedroom is currently assigned to you." };
    }
    if (requestedBedroomId !== assignment.bedroomId) {
      return { ok: false, reason: "Access to another participant or match bedroom is forbidden." };
    }
    const parsed = parseBedroomZone(requestedBedroomId);
    if (!parsed || parsed.ownerId !== viewerPlayerId.replace(/:/g, "_") || parsed.roomId !== null && parsed.roomId !== state.roomId.replace(/:/g, "_") || parsed.matchId !== null && parsed.matchId !== state.matchId.replace(/:/g, "_")) {
      return { ok: false, reason: "Invalid or unauthorized bedroom identifier." };
    }
    return { ok: true, assignment: { ...assignment } };
  }
  resetMatchBedrooms(roomId, newMatchId) {
    const state = this.rooms.get(roomId);
    if (!state) return;
    state.matchId = newMatchId;
    state.bedrooms.clear();
    state.activeExile = null;
  }
  cleanupRoom(roomId) {
    this.rooms.delete(roomId);
  }
  dispose() {
    this.rooms.clear();
  }
  /**
   * Server-only authoritative zone assignment (prepared for Stage 7C bedrooms & 7E Ghost Realm).
   * Clients can never invoke this directly.
   */
  setActorZone(room, actorId, targetZone, now = Date.now()) {
    if (room.settings.gameMode !== "3d") return false;
    const state = this.ensureRoomState(room, now);
    const actor = state.actors.get(actorId);
    if (!actor) return false;
    actor.zone = targetZone;
    actor.pathQueue = [];
    actor.targetNodeId = null;
    actor.vx = 0;
    actor.vz = 0;
    actor.inputDx = 0;
    actor.inputDz = 0;
    actor.speed = 0;
    actor.updatedAt = now;
    markEmitted(actor);
    return true;
  }
  /**
   * Filters any outbound `movement:snapshot` or `movement:delta` message strictly
   * against the recipient socket's identity, living status, room/match scope, and display-mode role.
   */
  filterMessageForViewer(room, message, viewerPlayerId, isDisplayMode) {
    if (room.settings.gameMode !== "3d") return null;
    if (!isDisplayMode && !viewerPlayerId) return null;
    const state = this.rooms.get(room.id);
    const isViewerCurrentlyExiling = isPlayerCurrentlyExiling(room, viewerPlayerId);
    const scope = {
      roomId: room.id,
      matchId: state?.matchId ?? resolveMatchId(room),
      isViewerCurrentlyExiling,
      phase: room.phase
    };
    const viewer = viewerPlayerId ? room.players.get(viewerPlayerId) ?? null : null;
    const isViewerAlive = viewer ? Boolean(viewer.isAlive) : false;
    if (message.type === "movement:snapshot") {
      const filteredActors = {};
      for (const [id, actor] of Object.entries(message.actors)) {
        if (canViewerObserveActor(viewerPlayerId, isViewerAlive, isDisplayMode, actor.zone, scope)) {
          filteredActors[id] = actor;
        }
      }
      let resolvedZone = message.zone;
      if (!isDisplayMode && viewerPlayerId && !isViewerAlive && !isViewerCurrentlyExiling && room.phase !== "LOBBY" && room.phase !== "GAME_OVER") {
        resolvedZone = "ghost_realm";
      } else if (!canViewerObserveActor(viewerPlayerId, isViewerAlive, isDisplayMode, message.zone, scope)) {
        resolvedZone = state?.activeZone ?? getZoneForPhase(room.phase);
      }
      return {
        type: "movement:snapshot",
        roomId: message.roomId,
        zone: resolvedZone,
        ts: message.ts,
        actors: filteredActors
      };
    }
    const filteredUpdates = message.updates.filter(
      (actor) => canViewerObserveActor(viewerPlayerId, isViewerAlive, isDisplayMode, actor.zone, scope)
    );
    if (filteredUpdates.length === 0) return null;
    return {
      type: "movement:delta",
      roomId: message.roomId,
      ts: message.ts,
      updates: filteredUpdates
    };
  }
  /**
   * Builds a zone-filtered snapshot for a specific viewer socket (or Display Mode when omitted).
   * - Ghost viewers (eliminated & not actively exiling) receive `'ghost_realm'` ONLY with zero living/bedroom actors.
   * - Living viewers during night phases receive ONLY their own private bedroom snapshot (zero `'ghost_realm'`).
   * - Display Mode receives `'foyer'` / `'council'` ONLY with zero bedroom or Ghost Realm actors.
   */
  buildSnapshot(room, now = Date.now(), viewer) {
    if (room.settings.gameMode !== "3d") return null;
    const state = this.ensureRoomState(room, now);
    this.syncExileFromRoom(state, room, now);
    const viewerPlayerId = viewer?.playerId ?? null;
    const isDisplayMode = viewer ? viewer.isDisplayMode : true;
    if (!isDisplayMode && !viewerPlayerId) return null;
    const isViewerCurrentlyExiling = isPlayerCurrentlyExiling(room, viewerPlayerId);
    const scope = {
      roomId: room.id,
      matchId: state.matchId,
      isViewerCurrentlyExiling,
      phase: room.phase
    };
    const viewerPlayer = viewerPlayerId ? room.players.get(viewerPlayerId) ?? null : null;
    const isViewerAlive = viewerPlayer ? Boolean(viewerPlayer.isAlive) : false;
    const actors = {};
    for (const actor of state.actors.values()) {
      if (canViewerObserveActor(viewerPlayerId, isViewerAlive, isDisplayMode, actor.zone, scope)) {
        actors[actor.id] = toPublicActor(actor);
      }
    }
    let snapshotZone = state.activeZone;
    const viewerActor = viewerPlayerId ? state.actors.get(viewerPlayerId) ?? null : null;
    if (!isDisplayMode && viewerPlayerId && !isViewerAlive && !isViewerCurrentlyExiling && room.phase !== "GAME_OVER" && (room.phase !== "LOBBY" || viewerActor?.zone === "ghost_realm")) {
      snapshotZone = "ghost_realm";
    } else if (isNightBedroomPhase(room.phase) && !isDisplayMode && viewerPlayerId && isViewerAlive) {
      const ownBedroom = state.bedrooms.get(viewerPlayerId);
      if (ownBedroom) {
        snapshotZone = ownBedroom.zone;
      }
    }
    return {
      type: "movement:snapshot",
      roomId: room.id,
      zone: snapshotZone,
      ts: now,
      actors
    };
  }
  /**
   * Processes an authenticated human player's movement INTENT (`{ dx, dz, seq }`).
   * Strictly ignores any spoofed `playerId`, `zone`, `x`, `z`, `speed`, or `yaw`.
   */
  applyHumanInput(room, playerId, rawInput, now = Date.now()) {
    if (room.settings.gameMode !== "3d") {
      return { ok: false, reason: "Movement is disabled in 2D rooms." };
    }
    const player = room.players.get(playerId);
    if (!player || player.isBot) {
      return { ok: false, reason: "Only human participants can submit movement input." };
    }
    if (room.pause.isPaused) {
      return { ok: false, reason: "Movement is frozen while paused." };
    }
    const seq = typeof rawInput.seq === "number" && Number.isInteger(rawInput.seq) && rawInput.seq >= 0 ? rawInput.seq : null;
    if (seq === null) {
      return { ok: false, reason: "Invalid input sequence number." };
    }
    const vec = sanitizeInputVector(rawInput.dx, rawInput.dz);
    if (!vec) {
      return { ok: false, reason: "Invalid movement direction vector." };
    }
    const state = this.ensureRoomState(room, now);
    this.syncExileFromRoom(state, room, now);
    const actor = state.actors.get(playerId);
    if (!actor || actor.isBot) {
      return { ok: false, reason: "Human movement state missing." };
    }
    const inGhostRealm = shouldActorResideInGhostRealm(room, playerId, player.isAlive) && actor.zone === "ghost_realm";
    if (!player.isAlive && !inGhostRealm) {
      return { ok: false, reason: "Eliminated players cannot roam outside the Ghost Realm." };
    }
    if (player.isAlive && !isMovementAllowedInPhase(room.phase)) {
      return { ok: false, reason: "Movement is not permitted in this phase." };
    }
    const ownBedroom = state.bedrooms.get(playerId);
    const inAllowedFoyer = player.isAlive && (room.phase === "LOBBY" || room.phase === "MORNING_ANNOUNCEMENT") && actor.zone === "foyer";
    const inOwnBedroomIntro = player.isAlive && room.phase === "NIGHT_INTRO" && ownBedroom !== void 0 && actor.zone === ownBedroom.zone;
    if (!inGhostRealm && !inAllowedFoyer && !inOwnBedroomIntro) {
      return { ok: false, reason: "Free roaming is restricted to your active allowed zone." };
    }
    if (seq <= actor.lastInputSeq && actor.lastInputSeq !== -1) {
      return { ok: false, reason: "Stale movement input sequence." };
    }
    actor.lastInputSeq = seq;
    actor.inputDx = vec.dx;
    actor.inputDz = vec.dz;
    actor.lastInputAtMs = now;
    if (vec.dx === 0 && vec.dz === 0) {
      actor.updatedAt = now;
    }
    return { ok: true };
  }
  /**
   * Validates whether a bot destination node is legally reachable and free of invalid collisions.
   */
  validateDestination(room, botId, destinationNodeId, now = Date.now()) {
    if (room.settings.gameMode !== "3d") {
      return { ok: false, reason: "Movement is disabled in 2D rooms." };
    }
    const player = room.players.get(botId);
    if (!player || !player.isBot) {
      return { ok: false, reason: "Unknown bot player." };
    }
    const state = this.ensureRoomState(room, now);
    const actor = state.actors.get(botId);
    if (!actor) {
      return { ok: false, reason: "Bot movement state missing." };
    }
    const graph = getGraphForZone(state, actor.zone);
    if (!isValidWaypointId(graph, destinationNodeId)) {
      return { ok: false, reason: "Invalid waypoint id." };
    }
    const destNode = graph.nodes[destinationNodeId];
    const destValid = isBedroomZone(actor.zone) ? isValidBedroomPosition(destNode.x, destNode.z) : isValidManorPosition(graph, destNode.x, destNode.z, { allowSeatSlotIndex: actor.seatSlotIndex });
    if (!destValid) {
      return { ok: false, reason: "Destination lies outside valid walkable manor bounds." };
    }
    if (actor.zone === "council" && destinationNodeId !== actor.seatNodeId) {
      if (!isMovementAllowedInPhase(room.phase)) {
        return { ok: false, reason: "Movement is not permitted in this phase." };
      }
      if (!player.isAlive) {
        return { ok: false, reason: "Eliminated bots must remain seated." };
      }
      if (room.pause.isPaused) {
        return { ok: false, reason: "Movement is frozen while paused." };
      }
      if (destNode.kind === "seat") {
        return { ok: false, reason: "Cannot occupy another player seat." };
      }
      if (this.isNodeCrowded(state, graph, botId, destinationNodeId)) {
        return { ok: false, reason: "Waypoint is currently occupied." };
      }
    } else if (actor.zone === "foyer") {
      if (!isMovementAllowedInPhase(room.phase)) {
        return { ok: false, reason: "Movement is not permitted in this phase." };
      }
      if (!player.isAlive) {
        return { ok: false, reason: "Eliminated bots cannot roam the foyer." };
      }
      if (room.pause.isPaused) {
        return { ok: false, reason: "Movement is frozen while paused." };
      }
      if (this.isNodeCrowded(state, graph, botId, destinationNodeId)) {
        return { ok: false, reason: "Waypoint is currently occupied." };
      }
    } else if (actor.zone === "ghost_realm") {
      if (!shouldActorResideInGhostRealm(room, botId, player.isAlive)) {
        return { ok: false, reason: "Bot is not authorized inside the Ghost Realm." };
      }
      if (room.pause.isPaused) {
        return { ok: false, reason: "Movement is frozen while paused." };
      }
      if (this.isNodeCrowded(state, graph, botId, destinationNodeId)) {
        return { ok: false, reason: "Waypoint is currently occupied." };
      }
    } else if (isBedroomZone(actor.zone)) {
      if (room.phase !== "NIGHT_INTRO") {
        return { ok: false, reason: "Bedroom roaming is only permitted during Nightfall exploration." };
      }
      if (!player.isAlive) {
        return { ok: false, reason: "Eliminated bots cannot roam private bedrooms." };
      }
      if (room.pause.isPaused) {
        return { ok: false, reason: "Movement is frozen while paused." };
      }
      if (destinationNodeId === BEDROOM_BED_ANCHOR.nodeId) {
        return { ok: false, reason: "Bots cannot manually wander onto the sleeping bed anchor." };
      }
    }
    const path2 = findShortestWaypointPath(graph, actor.nodeId, destinationNodeId);
    if (path2.length === 0) {
      return { ok: false, reason: "No valid path to destination." };
    }
    return { ok: true, path: path2 };
  }
  /**
   * Assigns an authorized bot destination explicitly (also used by behavioral tests).
   */
  assignDestination(room, botId, destinationNodeId, now = Date.now()) {
    const check = this.validateDestination(room, botId, destinationNodeId, now);
    if (!check.ok) return false;
    const state = this.ensureRoomState(room, now);
    const actor = state.actors.get(botId);
    if (!actor) return false;
    const remaining = check.path.slice(1);
    if (remaining.length === 0) {
      actor.pathQueue = [];
      actor.targetNodeId = null;
      actor.pose = actor.zone === "council" && destinationNodeId === actor.seatNodeId ? "seated" : "standing";
      actor.speed = 0;
      actor.updatedAt = now;
      return true;
    }
    actor.pathQueue = remaining;
    actor.targetNodeId = remaining[0];
    actor.pose = "walking";
    actor.speed = actor.zone === "council" && destinationNodeId === actor.seatNodeId ? BOT_RETURN_SPEED_MPS : BOT_WALK_SPEED_MPS;
    actor.updatedAt = now;
    return true;
  }
  onPauseChanged(room, now = Date.now()) {
    if (room.settings.gameMode !== "3d") return;
    const state = this.rooms.get(room.id);
    if (!state) return;
    state.wasPaused = room.pause.isPaused;
    state.lastTickAtMs = now;
    if (room.pause.isPaused) {
      for (const actor of state.actors.values()) {
        actor.vx = 0;
        actor.vz = 0;
        actor.inputDx = 0;
        actor.inputDz = 0;
      }
    }
  }
  /**
   * Coordinates zone transitions & cancels incompatible movement on every phase change.
   * - Entering `'foyer'` (`LOBBY`, `MORNING_ANNOUNCEMENT`): places living humans & bots at collision-free foyer spawns.
   * - Entering `NIGHT_INTRO`: assigns unique private bedrooms to living humans & bots and places them inside to explore.
   * - Entering `NIGHT_ACTIONS` / `NIGHT_RESOLUTION`: automatically places every living participant in bed (`pose: 'sleeping'`).
   * - Entering `'council'` (`ROLE_ASSIGNMENT`, `DISCUSSION`, etc.): seats living humans & bots cleanly at their unique chairs.
   * - Staying within `'council'`: preserves Stage 6D.1 no-teleport rule (mid-segment actors return smoothly along valid waypoints).
   */
  onPhaseTransition(room, now = Date.now()) {
    if (room.settings.gameMode !== "3d") return null;
    const state = this.ensureRoomState(room, now);
    const prevPhase = state.lastPhase;
    const prevZone = state.activeZone;
    const nextZone = getZoneForPhase(room.phase);
    const enteringNightBedroom = isNightBedroomPhase(room.phase);
    state.lastPhase = room.phase;
    state.activeZone = nextZone;
    state.lastTickAtMs = now;
    this.syncExileFromRoom(state, room, now);
    const zoneChanged = prevZone !== state.activeZone;
    const allowed = isMovementAllowedInPhase(room.phase);
    const updates = [];
    for (const actor of state.actors.values()) {
      const player = room.players.get(actor.id);
      if (!player) continue;
      actor.inputDx = 0;
      actor.inputDz = 0;
      actor.vx = 0;
      actor.vz = 0;
      if (state.activeExile && state.activeExile.playerId === actor.id) {
        this.applyExileStep(state, room, actor, now);
        if (prevPhase !== room.phase || zoneChanged || hasMaterialChange(actor)) {
          markEmitted(actor);
          updates.push(toPublicActor(actor));
        }
        continue;
      }
      if (!player.isAlive) {
        if (shouldActorResideInGhostRealm(room, actor.id, player.isAlive)) {
          state.bedrooms.delete(actor.id);
          if (actor.zone !== "ghost_realm" || !isValidGhostRealmPosition(actor.x, actor.z)) {
            this.placeActorInGhostRealmSpawn(state, actor, room.players.size, now);
            actor.dwellUntilMs = now + 700 + Math.floor(actor.seatSlotIndex * 180);
          }
          if (prevPhase !== room.phase || zoneChanged || hasMaterialChange(actor)) {
            markEmitted(actor);
            updates.push(toPublicActor(actor));
          }
          continue;
        }
        if (actor.zone === "council" && this.isActorStationaryAtSeat(state, actor)) {
          const seatNode = state.councilGraph.nodes[actor.seatNodeId];
          actor.pathQueue = [];
          actor.targetNodeId = null;
          if (seatNode) {
            actor.x = seatNode.x;
            actor.z = seatNode.z;
            actor.yaw = seatNode.yaw;
          }
          actor.pose = "seated";
          actor.speed = 0;
        } else if (actor.zone !== "council") {
          this.placeActorAtCouncilSeat(state, actor, now);
        } else {
          this.beginSmoothCouncilSeatReturn(state, actor);
        }
        actor.dwellUntilMs = now;
        actor.updatedAt = now;
        if (prevPhase !== room.phase || zoneChanged || hasMaterialChange(actor)) {
          markEmitted(actor);
          updates.push(toPublicActor(actor));
        }
        continue;
      }
      if (enteringNightBedroom) {
        const assignment = this.ensureBedroomAssignment(state, actor.id, now);
        if (room.phase === "NIGHT_INTRO") {
          if (actor.zone !== assignment.zone || prevPhase !== "NIGHT_INTRO") {
            this.placeActorInBedroomSpawn(state, actor, assignment.zone, now);
            actor.dwellUntilMs = now + 700 + Math.floor(actor.seatSlotIndex * 180);
          }
        } else {
          this.placeActorInBedroomBed(actor, assignment.zone, now);
          actor.dwellUntilMs = now;
        }
        if (prevPhase !== room.phase || hasMaterialChange(actor)) {
          markEmitted(actor);
          updates.push(toPublicActor(actor));
        }
        continue;
      }
      if (zoneChanged || actor.zone !== nextZone) {
        if (nextZone === "foyer") {
          this.placeActorAtFoyerSpawn(state, actor, room.players.size, now);
          actor.dwellUntilMs = now + 900 + Math.floor(actor.seatSlotIndex * 280);
        } else {
          this.placeActorAtCouncilSeat(state, actor, now);
          actor.dwellUntilMs = now;
        }
        if (prevPhase !== room.phase || hasMaterialChange(actor)) {
          markEmitted(actor);
          updates.push(toPublicActor(actor));
        }
        continue;
      }
      if (!allowed) {
        if (actor.zone === "council") {
          if (this.isActorStationaryAtSeat(state, actor)) {
            const seatNode = state.councilGraph.nodes[actor.seatNodeId];
            actor.pathQueue = [];
            actor.targetNodeId = null;
            if (seatNode) {
              actor.x = seatNode.x;
              actor.z = seatNode.z;
              actor.yaw = seatNode.yaw;
            }
            actor.pose = "seated";
            actor.speed = 0;
          } else {
            this.beginSmoothCouncilSeatReturn(state, actor);
          }
        }
        actor.dwellUntilMs = now;
        actor.updatedAt = now;
        if (prevPhase !== room.phase || hasMaterialChange(actor)) {
          markEmitted(actor);
          updates.push(toPublicActor(actor));
        }
      } else if (prevPhase !== room.phase) {
        actor.dwellUntilMs = now + 900 + Math.floor(actor.seatSlotIndex * 280);
      }
    }
    if (updates.length === 0) return null;
    return {
      type: "movement:delta",
      roomId: room.id,
      ts: now,
      updates
    };
  }
  /**
   * Advances all eligible human & bot actors by one bounded step.
   * Supports decoupled high-frequency physics simulation (e.g. 20Hz) with optional
   * throttled delta collection (`collectDelta: false` skips emission while preserving
   * `lastEmitted*` state for the next broadcast tick).
   */
  tickRoom(room, now = Date.now(), options) {
    if (room.settings.gameMode !== "3d") return null;
    const collectDelta = options?.collectDelta !== false;
    const state = this.ensureRoomState(room, now);
    if (room.pause.isPaused) {
      state.wasPaused = true;
      this.syncExileFromRoom(state, room, now);
      state.lastTickAtMs = now;
      return null;
    }
    const rawDtSec = (now - state.lastTickAtMs) / 1e3;
    let dtSec = rawDtSec;
    if (state.wasPaused) {
      dtSec = RESUME_STEP_DT_SEC;
    } else if (rawDtSec > 0.6) {
      dtSec = HITCH_CLAMP_DT_SEC;
    } else if (rawDtSec > MAX_STEP_DT_SEC) {
      dtSec = MAX_STEP_DT_SEC;
    } else if (rawDtSec < MIN_STEP_DT_SEC) {
      dtSec = MIN_STEP_DT_SEC;
    }
    state.wasPaused = false;
    state.lastTickAtMs = now;
    if (state.lastPhase !== room.phase) {
      const transitionDelta = this.onPhaseTransition(room, now);
      if (transitionDelta) {
        return transitionDelta;
      }
    }
    this.syncExileFromRoom(state, room, now);
    const movementAllowed = isMovementAllowedInPhase(room.phase);
    const updates = [];
    const emitActor = (actor) => {
      if (!collectDelta) return;
      if (hasMaterialChange(actor)) {
        markEmitted(actor);
        updates.push(toPublicActor(actor));
      }
    };
    const orderedActors = Array.from(state.actors.values()).sort(
      (a, b) => a.seatSlotIndex - b.seatSlotIndex || a.id.localeCompare(b.id)
    );
    for (const actor of orderedActors) {
      const player = room.players.get(actor.id);
      if (!player) {
        state.actors.delete(actor.id);
        continue;
      }
      actor.isBot = Boolean(player.isBot);
      if (shouldActorResideInGhostRealm(room, actor.id, player.isAlive)) {
        state.bedrooms.delete(actor.id);
        if (actor.zone !== "ghost_realm" || !isValidGhostRealmPosition(actor.x, actor.z)) {
          this.placeActorInGhostRealmSpawn(state, actor, room.players.size, now);
          actor.dwellUntilMs = now + 700 + Math.floor(actor.seatSlotIndex * 180);
        } else if (actor.isBot) {
          if (actor.targetNodeId && actor.pathQueue.length > 0) {
            this.stepActorAlongPath(state, state.ghostRealmGraph, actor, BOT_WALK_SPEED_MPS, dtSec, now, false);
          } else if (now >= actor.dwellUntilMs) {
            this.chooseNextGhostBotMove(state, actor, now);
          }
        } else {
          this.stepHumanGhostActor(state, actor, dtSec, now);
        }
        emitActor(actor);
        continue;
      }
      if (actor.zone === "ghost_realm") {
        if (!player.isAlive && room.phase === "LOBBY") {
          continue;
        }
        if (state.activeZone === "foyer") {
          this.placeActorAtFoyerSpawn(state, actor, room.players.size, now);
        } else {
          this.placeActorAtCouncilSeat(state, actor, now);
        }
        emitActor(actor);
        continue;
      }
      if (isBedroomZone(actor.zone)) {
        if (!player.isAlive) {
          this.placeActorAtCouncilSeat(state, actor, now);
          emitActor(actor);
          continue;
        }
        if (room.phase === "NIGHT_ACTIONS" || room.phase === "NIGHT_RESOLUTION") {
          this.placeActorInBedroomBed(actor, actor.zone, now);
          emitActor(actor);
          continue;
        }
        if (room.phase === "NIGHT_INTRO") {
          if (actor.isBot) {
            if (actor.targetNodeId && actor.pathQueue.length > 0) {
              this.stepActorAlongPath(state, state.bedroomGraph, actor, BOT_WALK_SPEED_MPS, dtSec, now, false);
            } else if (now >= actor.dwellUntilMs) {
              this.chooseNextBedroomBotMove(state, actor, now);
            }
          } else {
            this.stepHumanBedroomActor(state, actor, dtSec, now);
          }
          emitActor(actor);
          continue;
        }
        if (state.activeZone === "foyer") {
          this.placeActorAtFoyerSpawn(state, actor, room.players.size, now);
        } else {
          this.placeActorAtCouncilSeat(state, actor, now);
        }
        emitActor(actor);
        continue;
      }
      if (state.activeExile && state.activeExile.playerId === actor.id) {
        this.applyExileStep(state, room, actor, now);
        emitActor(actor);
        continue;
      }
      if (!movementAllowed || !player.isAlive || actor.zone === "council") {
        actor.inputDx = 0;
        actor.inputDz = 0;
        actor.vx = 0;
        actor.vz = 0;
        if (actor.zone === "council" && this.isActorStationaryAtSeat(state, actor)) {
          const seatNode = state.councilGraph.nodes[actor.seatNodeId];
          if (seatNode) {
            actor.x = seatNode.x;
            actor.z = seatNode.z;
            actor.yaw = seatNode.yaw;
            actor.pose = "seated";
            actor.speed = 0;
            if (hasMaterialChange(actor)) {
              actor.updatedAt = now;
              emitActor(actor);
            }
            continue;
          }
        }
        if (actor.zone !== "council") {
          this.placeActorAtCouncilSeat(state, actor, now);
        } else {
          if (actor.pathQueue.length === 0 && !actor.targetNodeId) {
            this.beginSmoothCouncilSeatReturn(state, actor);
          }
          this.stepActorAlongPath(state, state.councilGraph, actor, BOT_RETURN_SPEED_MPS, dtSec, now, true);
        }
        emitActor(actor);
        continue;
      }
      if (actor.isBot) {
        if (actor.targetNodeId && actor.pathQueue.length > 0) {
          this.stepActorAlongPath(state, state.foyerGraph, actor, BOT_WALK_SPEED_MPS, dtSec, now, false);
        } else if (now >= actor.dwellUntilMs) {
          this.chooseNextFoyerBotMove(state, actor, now);
        }
      } else {
        this.stepHumanFoyerActor(state, actor, dtSec, now);
      }
      emitActor(actor);
    }
    if (!collectDelta || updates.length === 0) return null;
    return {
      type: "movement:delta",
      roomId: room.id,
      ts: now,
      updates
    };
  }
  isActorStationaryAtSeat(state, actor) {
    if (actor.zone !== "council") return false;
    if (actor.nodeId !== actor.seatNodeId) return false;
    if (actor.pathQueue.length > 0 || actor.targetNodeId !== null) return false;
    const seatNode = state.councilGraph.nodes[actor.seatNodeId];
    if (!seatNode) return false;
    return Math.hypot(actor.x - seatNode.x, actor.z - seatNode.z) <= ARRIVAL_EPSILON;
  }
  placeActorAtCouncilSeat(state, actor, now) {
    const seatNode = state.councilGraph.nodes[actor.seatNodeId] ?? state.councilGraph.nodes.seat_0;
    actor.zone = "council";
    actor.pathQueue = [];
    actor.targetNodeId = null;
    actor.nodeId = seatNode.id;
    actor.x = seatNode.x;
    actor.z = seatNode.z;
    actor.yaw = seatNode.yaw;
    actor.vx = 0;
    actor.vz = 0;
    actor.inputDx = 0;
    actor.inputDz = 0;
    actor.pose = "seated";
    actor.speed = 0;
    actor.updatedAt = now;
  }
  placeActorAtFoyerSpawn(state, actor, playerCount, now) {
    const spawn = computeFoyerSpawnPosition(actor.seatSlotIndex, playerCount);
    const nearest = findNearestWaypointId(
      state.foyerGraph.nodes,
      Object.keys(state.foyerGraph.nodes),
      spawn.x,
      spawn.z
    );
    actor.zone = "foyer";
    actor.pathQueue = [];
    actor.targetNodeId = null;
    actor.nodeId = nearest ?? "foyer_center";
    actor.x = spawn.x;
    actor.z = spawn.z;
    actor.yaw = spawn.yaw;
    actor.vx = 0;
    actor.vz = 0;
    actor.inputDx = 0;
    actor.inputDz = 0;
    actor.pose = "standing";
    actor.speed = 0;
    actor.updatedAt = now;
  }
  ensureBedroomAssignment(state, playerId, now) {
    const existing = state.bedrooms.get(playerId);
    if (existing && existing.matchId === state.matchId && existing.roomId === state.roomId) {
      return existing;
    }
    const bedroomId = buildBedroomZoneId(state.roomId, state.matchId, playerId);
    const created = {
      bedroomId,
      zone: bedroomId,
      roomId: state.roomId,
      matchId: state.matchId,
      playerId,
      createdAt: now
    };
    state.bedrooms.set(playerId, created);
    return created;
  }
  placeActorInBedroomSpawn(state, actor, bedroomZone, now) {
    actor.zone = bedroomZone;
    actor.pathQueue = [];
    actor.targetNodeId = null;
    actor.nodeId = BEDROOM_SPAWN_POS.nodeId;
    actor.x = BEDROOM_SPAWN_POS.x;
    actor.z = BEDROOM_SPAWN_POS.z;
    actor.yaw = BEDROOM_SPAWN_POS.yaw;
    actor.vx = 0;
    actor.vz = 0;
    actor.inputDx = 0;
    actor.inputDz = 0;
    actor.pose = "standing";
    actor.speed = 0;
    actor.updatedAt = now;
    if (!isValidBedroomPosition(actor.x, actor.z)) {
      const center = state.bedroomGraph.nodes.bedroom_center;
      if (center) {
        actor.x = center.x;
        actor.z = center.z;
        actor.nodeId = center.id;
      }
    }
  }
  placeActorInBedroomBed(actor, bedroomZone, now) {
    actor.zone = bedroomZone;
    actor.pathQueue = [];
    actor.targetNodeId = null;
    actor.nodeId = BEDROOM_BED_ANCHOR.nodeId;
    actor.x = BEDROOM_BED_ANCHOR.x;
    actor.z = BEDROOM_BED_ANCHOR.z;
    actor.yaw = BEDROOM_BED_ANCHOR.yaw;
    actor.vx = 0;
    actor.vz = 0;
    actor.inputDx = 0;
    actor.inputDz = 0;
    actor.pose = "sleeping";
    actor.speed = 0;
    actor.updatedAt = now;
  }
  placeActorInGhostRealmSpawn(state, actor, playerCount, now) {
    const spawn = computeGhostSpawnPosition(actor.seatSlotIndex, playerCount);
    const nearest = findNearestWaypointId(
      state.ghostRealmGraph.nodes,
      GHOST_REALM_ROAM_NODE_IDS.slice(),
      spawn.x,
      spawn.z
    );
    actor.zone = "ghost_realm";
    actor.pathQueue = [];
    actor.targetNodeId = null;
    actor.nodeId = nearest ?? spawn.nodeId;
    actor.x = spawn.x;
    actor.z = spawn.z;
    actor.yaw = spawn.yaw;
    actor.vx = 0;
    actor.vz = 0;
    actor.inputDx = 0;
    actor.inputDz = 0;
    actor.pose = "standing";
    actor.speed = 0;
    actor.updatedAt = now;
  }
  stepHumanGhostActor(state, actor, dtSec, now) {
    const inputFresh = now - actor.lastInputAtMs <= HUMAN_INPUT_STALE_MS;
    const intentDx = inputFresh ? actor.inputDx : 0;
    const intentDz = inputFresh ? actor.inputDz : 0;
    if (!inputFresh) {
      actor.inputDx = 0;
      actor.inputDz = 0;
    }
    const targetVx = intentDx * HUMAN_MAX_SPEED_MPS;
    const targetVz = intentDz * HUMAN_MAX_SPEED_MPS;
    const accelRate = Math.hypot(intentDx, intentDz) > 0.01 ? HUMAN_ACCEL_MPS2 : HUMAN_DECEL_MPS2;
    const dvMax = accelRate * dtSec;
    const dvx = targetVx - actor.vx;
    const dvz = targetVz - actor.vz;
    const dvMag = Math.hypot(dvx, dvz);
    if (dvMag <= dvMax) {
      actor.vx = targetVx;
      actor.vz = targetVz;
    } else if (dvMag > 0) {
      actor.vx += dvx / dvMag * dvMax;
      actor.vz += dvz / dvMag * dvMax;
    }
    const curSpeed = Math.hypot(actor.vx, actor.vz);
    if (curSpeed < 0.03) {
      const wasMoving = actor.speed > 0 || actor.pose !== "standing";
      actor.vx = 0;
      actor.vz = 0;
      actor.speed = 0;
      actor.pose = "standing";
      if (wasMoving) actor.updatedAt = now;
      return;
    }
    const rawNextX = actor.x + actor.vx * dtSec;
    const rawNextZ = actor.z + actor.vz * dtSec;
    const slid = clampAndSlideGhostRealmStep(actor.x, actor.z, rawNextX, rawNextZ, GHOST_REALM_ACTOR_RADIUS);
    if (Math.abs(slid.x - rawNextX) > 1e-3) actor.vx = 0;
    if (Math.abs(slid.z - rawNextZ) > 1e-3) actor.vz = 0;
    const movedDist = Math.hypot(slid.x - actor.x, slid.z - actor.z);
    actor.x = slid.x;
    actor.z = slid.z;
    const actualSpeed = dtSec > 0 ? movedDist / dtSec : 0;
    if (actualSpeed < 0.05) {
      actor.speed = 0;
      actor.pose = "standing";
    } else {
      actor.speed = Math.min(HUMAN_MAX_SPEED_MPS, actualSpeed);
      const targetYaw = computeDirectionYaw(actor.vx || intentDx, actor.vz || intentDz);
      actor.yaw = blendActorYaw(actor.yaw, targetYaw, HUMAN_TURN_SPEED_RAD_SEC, dtSec);
      actor.pose = "walking";
    }
    const nearest = findNearestWaypointId(
      state.ghostRealmGraph.nodes,
      GHOST_REALM_ROAM_NODE_IDS.slice(),
      actor.x,
      actor.z
    );
    if (nearest) actor.nodeId = nearest;
    actor.updatedAt = now;
  }
  stepHumanBedroomActor(state, actor, dtSec, now) {
    const inputFresh = now - actor.lastInputAtMs <= HUMAN_INPUT_STALE_MS;
    const intentDx = inputFresh ? actor.inputDx : 0;
    const intentDz = inputFresh ? actor.inputDz : 0;
    if (!inputFresh) {
      actor.inputDx = 0;
      actor.inputDz = 0;
    }
    const targetVx = intentDx * HUMAN_MAX_SPEED_MPS;
    const targetVz = intentDz * HUMAN_MAX_SPEED_MPS;
    const accelRate = Math.hypot(intentDx, intentDz) > 0.01 ? HUMAN_ACCEL_MPS2 : HUMAN_DECEL_MPS2;
    const dvMax = accelRate * dtSec;
    const dvx = targetVx - actor.vx;
    const dvz = targetVz - actor.vz;
    const dvMag = Math.hypot(dvx, dvz);
    if (dvMag <= dvMax) {
      actor.vx = targetVx;
      actor.vz = targetVz;
    } else if (dvMag > 0) {
      actor.vx += dvx / dvMag * dvMax;
      actor.vz += dvz / dvMag * dvMax;
    }
    const curSpeed = Math.hypot(actor.vx, actor.vz);
    if (curSpeed < 0.03) {
      const wasMoving = actor.speed > 0 || actor.pose !== "standing";
      actor.vx = 0;
      actor.vz = 0;
      actor.speed = 0;
      actor.pose = "standing";
      if (wasMoving) actor.updatedAt = now;
      return;
    }
    const rawNextX = actor.x + actor.vx * dtSec;
    const rawNextZ = actor.z + actor.vz * dtSec;
    const slid = clampAndSlideBedroomStep(actor.x, actor.z, rawNextX, rawNextZ);
    if (Math.abs(slid.x - rawNextX) > 1e-3) actor.vx = 0;
    if (Math.abs(slid.z - rawNextZ) > 1e-3) actor.vz = 0;
    const movedDist = Math.hypot(slid.x - actor.x, slid.z - actor.z);
    actor.x = slid.x;
    actor.z = slid.z;
    const actualSpeed = dtSec > 0 ? movedDist / dtSec : 0;
    if (actualSpeed < 0.05) {
      actor.speed = 0;
      actor.pose = "standing";
    } else {
      actor.speed = Math.min(HUMAN_MAX_SPEED_MPS, actualSpeed);
      const targetYaw = computeDirectionYaw(actor.vx || intentDx, actor.vz || intentDz);
      actor.yaw = blendActorYaw(actor.yaw, targetYaw, HUMAN_TURN_SPEED_RAD_SEC, dtSec);
      actor.pose = "walking";
    }
    const nearest = findNearestWaypointId(
      state.bedroomGraph.nodes,
      BEDROOM_ROAM_NODE_IDS.slice(),
      actor.x,
      actor.z
    );
    if (nearest) actor.nodeId = nearest;
    actor.updatedAt = now;
  }
  beginSmoothCouncilSeatReturn(state, actor) {
    const returnPath = findShortestWaypointPath(state.councilGraph, actor.nodeId, actor.seatNodeId);
    const returnSteps = returnPath.length > 1 ? returnPath.slice(1) : [actor.seatNodeId];
    actor.pathQueue = returnSteps;
    actor.targetNodeId = returnSteps[0];
    actor.pose = "walking";
    actor.speed = BOT_RETURN_SPEED_MPS;
  }
  stepHumanFoyerActor(state, actor, dtSec, now) {
    const inputFresh = now - actor.lastInputAtMs <= HUMAN_INPUT_STALE_MS;
    const intentDx = inputFresh ? actor.inputDx : 0;
    const intentDz = inputFresh ? actor.inputDz : 0;
    if (!inputFresh) {
      actor.inputDx = 0;
      actor.inputDz = 0;
    }
    const targetVx = intentDx * HUMAN_MAX_SPEED_MPS;
    const targetVz = intentDz * HUMAN_MAX_SPEED_MPS;
    const accelRate = Math.hypot(intentDx, intentDz) > 0.01 ? HUMAN_ACCEL_MPS2 : HUMAN_DECEL_MPS2;
    const dvMax = accelRate * dtSec;
    const dvx = targetVx - actor.vx;
    const dvz = targetVz - actor.vz;
    const dvMag = Math.hypot(dvx, dvz);
    if (dvMag <= dvMax) {
      actor.vx = targetVx;
      actor.vz = targetVz;
    } else if (dvMag > 0) {
      actor.vx += dvx / dvMag * dvMax;
      actor.vz += dvz / dvMag * dvMax;
    }
    const curSpeed = Math.hypot(actor.vx, actor.vz);
    if (curSpeed < 0.03) {
      const wasMoving = actor.speed > 0 || actor.pose !== "standing";
      actor.vx = 0;
      actor.vz = 0;
      actor.speed = 0;
      actor.pose = "standing";
      if (wasMoving) actor.updatedAt = now;
      return;
    }
    const rawNextX = actor.x + actor.vx * dtSec;
    const rawNextZ = actor.z + actor.vz * dtSec;
    const slid = clampAndSlideFoyerStep(actor.x, actor.z, rawNextX, rawNextZ, FOYER_ACTOR_RADIUS);
    if (Math.abs(slid.x - rawNextX) > 1e-3) actor.vx = 0;
    if (Math.abs(slid.z - rawNextZ) > 1e-3) actor.vz = 0;
    const movedDist = Math.hypot(slid.x - actor.x, slid.z - actor.z);
    actor.x = slid.x;
    actor.z = slid.z;
    const actualSpeed = dtSec > 0 ? movedDist / dtSec : 0;
    if (actualSpeed < 0.05) {
      actor.speed = 0;
      actor.pose = "standing";
    } else {
      actor.speed = Math.min(HUMAN_MAX_SPEED_MPS, actualSpeed);
      const targetYaw = computeDirectionYaw(actor.vx || intentDx, actor.vz || intentDz);
      actor.yaw = blendActorYaw(actor.yaw, targetYaw, HUMAN_TURN_SPEED_RAD_SEC, dtSec);
      actor.pose = "walking";
    }
    const nearest = findNearestWaypointId(
      state.foyerGraph.nodes,
      Object.keys(state.foyerGraph.nodes),
      actor.x,
      actor.z
    );
    if (nearest) actor.nodeId = nearest;
    actor.updatedAt = now;
  }
  ensureRoomState(room, now) {
    const orderedPlayers = Array.from(room.players.values()).sort(
      (a, b) => a.seatIndex - b.seatIndex || a.id.localeCompare(b.id)
    );
    const rosterSignature = orderedPlayers.map((p) => `${p.id}:${p.seatIndex}:${p.isBot ? "B" : "H"}:${p.isAlive ? 1 : 0}`).join("|");
    const activeZone = getZoneForPhase(room.phase);
    const matchId = resolveMatchId(room);
    let state = this.rooms.get(room.id);
    if (!state) {
      const count = Math.max(1, orderedPlayers.length);
      state = {
        roomId: room.id,
        matchId,
        rosterSignature,
        activeZone,
        councilGraph: buildManorWaypointGraph(count),
        foyerGraph: buildFoyerWaypointGraph(count),
        bedroomGraph: buildBedroomWaypointGraph(),
        ghostRealmGraph: buildGhostRealmWaypointGraph(),
        bedrooms: /* @__PURE__ */ new Map(),
        activeExile: null,
        lastPhase: room.phase,
        wasPaused: room.pause.isPaused,
        lastTickAtMs: now,
        actors: /* @__PURE__ */ new Map()
      };
      this.rooms.set(room.id, state);
      this.syncExileFromRoom(state, room, now);
      this.syncActorsWithRoster(state, orderedPlayers, room.phase, now);
      return state;
    }
    if (state.matchId !== matchId) {
      state.matchId = matchId;
      state.bedrooms.clear();
      state.activeExile = null;
    }
    if (state.rosterSignature !== rosterSignature) {
      const count = Math.max(1, orderedPlayers.length);
      state.rosterSignature = rosterSignature;
      state.councilGraph = buildManorWaypointGraph(count);
      state.foyerGraph = buildFoyerWaypointGraph(count);
      this.syncActorsWithRoster(state, orderedPlayers, room.phase, now);
    }
    return state;
  }
  syncExileFromRoom(state, room, now) {
    const j = room.judgment;
    if (room.settings.gameMode !== "3d" || room.phase !== "EXECUTION" || !j || j.stage !== "exile" || !j.exilePlayerId) {
      state.activeExile = null;
      if (!isNightBedroomPhase(room.phase)) {
        state.activeZone = getZoneForPhase(room.phase);
      }
      return;
    }
    const durationMs = j.exileDurationMs > 0 ? j.exileDurationMs : 1e4;
    const startsAt = j.exileStartsAt ?? now;
    const endsAt = j.exileEndsAt ?? startsAt + durationMs;
    if (!state.activeExile || state.activeExile.eventId !== j.eventId) {
      state.activeExile = {
        eventId: j.eventId,
        playerId: j.exilePlayerId,
        startsAt,
        endsAt,
        durationMs,
        frozenProgress: null
      };
    } else {
      state.activeExile.startsAt = startsAt;
      state.activeExile.endsAt = endsAt;
      state.activeExile.durationMs = durationMs;
    }
    let progress;
    if (room.pause.isPaused) {
      if (state.activeExile.frozenProgress !== null) {
        progress = state.activeExile.frozenProgress;
      } else {
        const refNow = typeof room.pause.pausedAt === "number" ? room.pause.pausedAt : state.lastTickAtMs;
        progress = Math.max(0, Math.min(1, (refNow - startsAt) / durationMs));
        state.activeExile.frozenProgress = progress;
      }
    } else {
      state.activeExile.frozenProgress = null;
      progress = Math.max(0, Math.min(1, (now - startsAt) / durationMs));
    }
    const exiledActor = state.actors.get(state.activeExile.playerId);
    if (exiledActor) {
      const frame = evaluateExileTimeline(
        progress,
        exiledActor.seatSlotIndex,
        state.councilGraph.playerCount,
        state.councilGraph
      );
      state.activeZone = frame.zone;
    } else {
      state.activeZone = progress < 0.42 ? "council" : "foyer";
    }
  }
  applyExileStep(state, room, actor, now) {
    const active = state.activeExile;
    if (!active) return;
    const rawProgress = room.pause.isPaused && active.frozenProgress !== null ? active.frozenProgress : Math.max(0, Math.min(1, (now - active.startsAt) / active.durationMs));
    const frame = evaluateExileTimeline(
      rawProgress,
      actor.seatSlotIndex,
      state.councilGraph.playerCount,
      state.councilGraph
    );
    actor.zone = frame.zone;
    actor.nodeId = frame.nodeId;
    actor.targetNodeId = null;
    actor.pathQueue = [];
    actor.x = frame.x;
    actor.z = frame.z;
    actor.yaw = frame.yaw;
    actor.pose = frame.pose;
    actor.speed = frame.speed;
    actor.vx = 0;
    actor.vz = 0;
    actor.inputDx = 0;
    actor.inputDz = 0;
    actor.updatedAt = now;
    state.activeZone = frame.zone;
  }
  syncActorsWithRoster(state, orderedPlayers, phase, now) {
    const liveIds = /* @__PURE__ */ new Set();
    const playerCount = Math.max(1, orderedPlayers.length);
    const inNightBedroom = isNightBedroomPhase(phase);
    orderedPlayers.forEach((player, slotIdx) => {
      liveIds.add(player.id);
      const seatNodeId = `seat_${slotIdx}`;
      const seatNode = state.councilGraph.nodes[seatNodeId] ?? state.councilGraph.nodes.seat_0;
      const existing = state.actors.get(player.id);
      if (!existing) {
        const seed = ((player.botSeed ?? hashString(player.id)) ^ 2654435769) >>> 0;
        const r = nextMovementRng(seed);
        const startInGhostRealm = !player.isAlive && phase !== "LOBBY" && phase !== "GAME_OVER" && !(state.activeExile && state.activeExile.playerId === player.id);
        let initialZone = startInGhostRealm ? "ghost_realm" : player.isAlive ? state.activeZone : "council";
        const foyerSpawn = computeFoyerSpawnPosition(slotIdx, playerCount);
        const ghostSpawn = computeGhostSpawnPosition(slotIdx, playerCount);
        let initialX = startInGhostRealm ? ghostSpawn.x : initialZone === "foyer" ? foyerSpawn.x : seatNode.x;
        let initialZ = startInGhostRealm ? ghostSpawn.z : initialZone === "foyer" ? foyerSpawn.z : seatNode.z;
        let initialYaw = startInGhostRealm ? ghostSpawn.yaw : initialZone === "foyer" ? foyerSpawn.yaw : seatNode.yaw;
        let initialPose = startInGhostRealm || initialZone === "foyer" ? "standing" : "seated";
        let initialNodeId = startInGhostRealm ? ghostSpawn.nodeId : initialZone === "foyer" ? findNearestWaypointId(
          state.foyerGraph.nodes,
          Object.keys(state.foyerGraph.nodes),
          initialX,
          initialZ
        ) ?? "foyer_center" : seatNode.id;
        if (player.isAlive && inNightBedroom) {
          const assignment = this.ensureBedroomAssignment(state, player.id, now);
          initialZone = assignment.zone;
          if (phase === "NIGHT_INTRO") {
            initialX = BEDROOM_SPAWN_POS.x;
            initialZ = BEDROOM_SPAWN_POS.z;
            initialYaw = BEDROOM_SPAWN_POS.yaw;
            initialPose = "standing";
            initialNodeId = BEDROOM_SPAWN_POS.nodeId;
          } else {
            initialX = BEDROOM_BED_ANCHOR.x;
            initialZ = BEDROOM_BED_ANCHOR.z;
            initialYaw = BEDROOM_BED_ANCHOR.yaw;
            initialPose = "sleeping";
            initialNodeId = BEDROOM_BED_ANCHOR.nodeId;
          }
        }
        const actor = {
          id: player.id,
          isBot: Boolean(player.isBot),
          zone: initialZone,
          seatSlotIndex: slotIdx,
          seatNodeId: seatNode.id,
          nodeId: initialNodeId,
          targetNodeId: null,
          pathQueue: [],
          x: initialX,
          z: initialZ,
          vx: 0,
          vz: 0,
          inputDx: 0,
          inputDz: 0,
          lastInputSeq: -1,
          lastInputAtMs: 0,
          yaw: initialYaw,
          pose: initialPose,
          speed: 0,
          dwellUntilMs: now + 900 + Math.floor(r.value * 2800),
          rngState: r.next,
          updatedAt: now,
          lastEmittedX: initialX,
          lastEmittedZ: initialZ,
          lastEmittedYaw: initialYaw,
          lastEmittedPose: initialPose,
          lastEmittedZone: initialZone,
          lastEmittedTargetNodeId: null
        };
        state.actors.set(player.id, actor);
        return;
      }
      existing.isBot = Boolean(player.isBot);
      existing.seatSlotIndex = slotIdx;
      existing.seatNodeId = seatNode.id;
      if (!player.isAlive && phase !== "LOBBY" && phase !== "GAME_OVER" && !(state.activeExile && state.activeExile.playerId === player.id)) {
        if (existing.zone !== "ghost_realm" || !isValidGhostRealmPosition(existing.x, existing.z)) {
          state.bedrooms.delete(player.id);
          this.placeActorInGhostRealmSpawn(state, existing, playerCount, now);
          markEmitted(existing);
        }
        return;
      }
      const graph = getGraphForZone(state, existing.zone);
      if (existing.zone === "council") {
        if (!isValidWaypointId(graph, existing.nodeId)) {
          this.placeActorAtCouncilSeat(state, existing, now);
          markEmitted(existing);
        } else if (existing.pose === "seated" && existing.nodeId === seatNode.id) {
          existing.x = seatNode.x;
          existing.z = seatNode.z;
          existing.yaw = seatNode.yaw;
        }
      } else if (existing.zone === "foyer" && !isValidFoyerPosition(existing.x, existing.z)) {
        this.placeActorAtFoyerSpawn(state, existing, playerCount, now);
        markEmitted(existing);
      } else if (existing.zone === "ghost_realm" && !isValidGhostRealmPosition(existing.x, existing.z)) {
        this.placeActorInGhostRealmSpawn(state, existing, playerCount, now);
        markEmitted(existing);
      } else if (isBedroomZone(existing.zone) && existing.pose !== "sleeping" && !isValidBedroomPosition(existing.x, existing.z)) {
        this.placeActorInBedroomSpawn(state, existing, existing.zone, now);
        markEmitted(existing);
      }
    });
    for (const id of state.actors.keys()) {
      if (!liveIds.has(id)) {
        state.actors.delete(id);
        state.bedrooms.delete(id);
      }
    }
  }
  stepActorAlongPath(state, graph, actor, speedMps, dtSec, now, returningToSeat) {
    const nextNodeId = actor.pathQueue[0] ?? actor.targetNodeId;
    if (!nextNodeId || !isValidWaypointId(graph, nextNodeId)) {
      actor.pathQueue = [];
      actor.targetNodeId = null;
      actor.speed = 0;
      actor.pose = actor.zone === "council" && actor.nodeId === actor.seatNodeId ? "seated" : "standing";
      actor.updatedAt = now;
      return;
    }
    const targetNode = graph.nodes[nextNodeId];
    const dx = targetNode.x - actor.x;
    const dz = targetNode.z - actor.z;
    const dist = Math.hypot(dx, dz);
    const maxMove = speedMps * dtSec;
    if (dist <= Math.max(ARRIVAL_EPSILON, maxMove)) {
      actor.x = targetNode.x;
      actor.z = targetNode.z;
      actor.nodeId = targetNode.id;
      actor.pathQueue.shift();
      if (actor.pathQueue.length > 0) {
        const upcoming = graph.nodes[actor.pathQueue[0]];
        actor.targetNodeId = actor.pathQueue[0];
        if (upcoming) {
          const targetYaw2 = computeDirectionYaw(upcoming.x - actor.x, upcoming.z - actor.z);
          actor.yaw = blendActorYaw(actor.yaw, targetYaw2, BOT_TURN_SPEED_RAD_SEC, dtSec);
        }
        actor.pose = "walking";
        actor.speed = speedMps;
      } else {
        actor.targetNodeId = null;
        actor.speed = 0;
        actor.yaw = targetNode.yaw;
        actor.pose = actor.zone === "council" && targetNode.id === actor.seatNodeId ? "seated" : "standing";
        if (!returningToSeat) {
          const r = nextMovementRng(actor.rngState);
          actor.rngState = r.next;
          actor.dwellUntilMs = now + 2200 + Math.floor(r.value * 4e3);
        }
      }
      actor.updatedAt = now;
      return;
    }
    const stepX = actor.x + dx / dist * maxMove;
    const stepZ = actor.z + dz / dist * maxMove;
    if (isBedroomZone(actor.zone)) {
      if (isValidBedroomPosition(stepX, stepZ)) {
        actor.x = stepX;
        actor.z = stepZ;
      } else {
        const slid = clampAndSlideBedroomStep(actor.x, actor.z, stepX, stepZ);
        actor.x = slid.x;
        actor.z = slid.z;
      }
    } else if (actor.zone === "ghost_realm") {
      if (isValidGhostRealmPosition(stepX, stepZ)) {
        actor.x = stepX;
        actor.z = stepZ;
      } else {
        const slid = clampAndSlideGhostRealmStep(actor.x, actor.z, stepX, stepZ, GHOST_REALM_ACTOR_RADIUS);
        actor.x = slid.x;
        actor.z = slid.z;
      }
    } else if (isValidManorPosition(graph, stepX, stepZ, { allowSeatSlotIndex: actor.seatSlotIndex })) {
      actor.x = stepX;
      actor.z = stepZ;
    } else if (actor.zone === "foyer") {
      const slid = clampAndSlideFoyerStep(actor.x, actor.z, stepX, stepZ, FOYER_ACTOR_RADIUS);
      actor.x = slid.x;
      actor.z = slid.z;
    } else {
      actor.pathQueue = [];
      actor.targetNodeId = null;
      actor.speed = 0;
      actor.pose = actor.nodeId === actor.seatNodeId ? "seated" : "standing";
      actor.updatedAt = now;
      return;
    }
    const targetYaw = computeDirectionYaw(dx, dz);
    actor.yaw = blendActorYaw(actor.yaw, targetYaw, BOT_TURN_SPEED_RAD_SEC, dtSec);
    actor.pose = "walking";
    actor.speed = speedMps;
    actor.updatedAt = now;
  }
  chooseNextFoyerBotMove(state, actor, now) {
    const rChoice = nextMovementRng(actor.rngState);
    actor.rngState = rChoice.next;
    const rPick = nextMovementRng(actor.rngState);
    actor.rngState = rPick.next;
    const rDwell = nextMovementRng(actor.rngState);
    actor.rngState = rDwell.next;
    if (rChoice.value < 0.24) {
      actor.dwellUntilMs = now + 2e3 + Math.floor(rDwell.value * 3200);
      return;
    }
    const candidates = Object.keys(state.foyerGraph.nodes).filter((nodeId) => {
      if (nodeId === actor.nodeId) return false;
      if (this.isNodeCrowded(state, state.foyerGraph, actor.id, nodeId)) return false;
      return true;
    });
    if (candidates.length === 0) {
      actor.dwellUntilMs = now + 1800 + Math.floor(rDwell.value * 2400);
      return;
    }
    const destId = candidates[Math.floor(rPick.value * candidates.length) % candidates.length];
    const path2 = findShortestWaypointPath(state.foyerGraph, actor.nodeId, destId);
    if (path2.length <= 1) {
      actor.dwellUntilMs = now + 1800;
      return;
    }
    actor.pathQueue = path2.slice(1);
    actor.targetNodeId = actor.pathQueue[0];
    actor.pose = "walking";
    actor.speed = BOT_WALK_SPEED_MPS;
    actor.updatedAt = now;
  }
  chooseNextBedroomBotMove(state, actor, now) {
    const rChoice = nextMovementRng(actor.rngState);
    actor.rngState = rChoice.next;
    const rPick = nextMovementRng(actor.rngState);
    actor.rngState = rPick.next;
    const rDwell = nextMovementRng(actor.rngState);
    actor.rngState = rDwell.next;
    if (rChoice.value < 0.28) {
      actor.dwellUntilMs = now + 1200 + Math.floor(rDwell.value * 2e3);
      return;
    }
    const candidates = BEDROOM_ROAM_NODE_IDS.filter((nodeId) => nodeId !== actor.nodeId);
    if (candidates.length === 0) {
      actor.dwellUntilMs = now + 1500;
      return;
    }
    const destId = candidates[Math.floor(rPick.value * candidates.length) % candidates.length];
    const path2 = findShortestWaypointPath(state.bedroomGraph, actor.nodeId, destId);
    if (path2.length <= 1) {
      actor.dwellUntilMs = now + 1200;
      return;
    }
    actor.pathQueue = path2.slice(1);
    actor.targetNodeId = actor.pathQueue[0];
    actor.pose = "walking";
    actor.speed = BOT_WALK_SPEED_MPS;
    actor.updatedAt = now;
  }
  chooseNextGhostBotMove(state, actor, now) {
    const rChoice = nextMovementRng(actor.rngState);
    actor.rngState = rChoice.next;
    const rPick = nextMovementRng(actor.rngState);
    actor.rngState = rPick.next;
    const rDwell = nextMovementRng(actor.rngState);
    actor.rngState = rDwell.next;
    if (rChoice.value < 0.25) {
      actor.dwellUntilMs = now + 1800 + Math.floor(rDwell.value * 2600);
      return;
    }
    const candidates = GHOST_REALM_ROAM_NODE_IDS.filter((nodeId) => {
      if (nodeId === actor.nodeId) return false;
      if (this.isNodeCrowded(state, state.ghostRealmGraph, actor.id, nodeId)) return false;
      return true;
    });
    if (candidates.length === 0) {
      actor.dwellUntilMs = now + 1600 + Math.floor(rDwell.value * 1800);
      return;
    }
    const destId = candidates[Math.floor(rPick.value * candidates.length) % candidates.length];
    const path2 = findShortestWaypointPath(state.ghostRealmGraph, actor.nodeId, destId);
    if (path2.length <= 1) {
      actor.dwellUntilMs = now + 1600;
      return;
    }
    actor.pathQueue = path2.slice(1);
    actor.targetNodeId = actor.pathQueue[0];
    actor.pose = "walking";
    actor.speed = BOT_WALK_SPEED_MPS;
    actor.updatedAt = now;
  }
  isNodeCrowded(state, graph, ignoreActorId, nodeId) {
    const node = graph.nodes[nodeId];
    if (!node) return true;
    for (const other of state.actors.values()) {
      if (other.id === ignoreActorId) continue;
      if (other.zone !== graph.zone) continue;
      const otherDest = other.pathQueue.length > 0 ? other.pathQueue[other.pathQueue.length - 1] : other.nodeId;
      if (otherDest === nodeId) return true;
      if (Math.hypot(other.x - node.x, other.z - node.z) < MANOR_MIN_ACTOR_SEPARATION) {
        return true;
      }
    }
    return false;
  }
};

// server/ghostEvidenceManager.ts
import { z } from "zod";

// server/rateLimiter.ts
var FixedWindowRateLimiter = class {
  constructor(options) {
    this.buckets = /* @__PURE__ */ new Map();
    this.cleanupTimer = null;
    this.windowMs = Math.max(100, options.windowMs);
    this.max = Math.max(1, options.max);
    this.maxEntries = Math.max(100, options.maxEntries ?? 1e4);
    this.nowFn = options.nowFn ?? (() => Date.now());
    const cleanupIntervalMs = options.cleanupIntervalMs ?? 6e4;
    if (cleanupIntervalMs > 0) {
      this.cleanupTimer = setInterval(() => this.pruneExpired(), cleanupIntervalMs);
      this.cleanupTimer.unref?.();
    }
  }
  check(key) {
    const now = this.nowFn();
    const safeKey = key || "unknown";
    const existing = this.buckets.get(safeKey);
    if (!existing || now >= existing.resetAt) {
      if (!existing && this.buckets.size >= this.maxEntries) {
        this.pruneExpired(now);
        if (this.buckets.size >= this.maxEntries) {
          const oldestKey = this.buckets.keys().next().value;
          if (oldestKey !== void 0) {
            this.buckets.delete(oldestKey);
          }
        }
      }
      const resetAt = now + this.windowMs;
      this.buckets.set(safeKey, { count: 1, resetAt });
      return {
        allowed: true,
        remaining: Math.max(0, this.max - 1),
        retryAfterSec: 0,
        resetAt
      };
    }
    if (existing.count >= this.max) {
      const retryAfterSec = Math.max(1, Math.ceil((existing.resetAt - now) / 1e3));
      return {
        allowed: false,
        remaining: 0,
        retryAfterSec,
        resetAt: existing.resetAt
      };
    }
    existing.count += 1;
    this.buckets.delete(safeKey);
    this.buckets.set(safeKey, existing);
    return {
      allowed: true,
      remaining: Math.max(0, this.max - existing.count),
      retryAfterSec: 0,
      resetAt: existing.resetAt
    };
  }
  pruneExpired(now = this.nowFn()) {
    for (const [k, entry] of this.buckets.entries()) {
      if (now >= entry.resetAt) {
        this.buckets.delete(k);
      }
    }
  }
  deleteByPrefix(prefix) {
    if (!prefix) return 0;
    let deleted = 0;
    for (const k of this.buckets.keys()) {
      if (k.startsWith(prefix)) {
        this.buckets.delete(k);
        deleted += 1;
      }
    }
    return deleted;
  }
  size() {
    return this.buckets.size;
  }
  dispose() {
    if (this.cleanupTimer) {
      clearInterval(this.cleanupTimer);
      this.cleanupTimer = null;
    }
    this.buckets.clear();
  }
};
function getClientIp(req) {
  const ip = typeof req.ip === "string" && req.ip.trim() ? req.ip.trim() : "";
  if (ip) return ip;
  const remote = req.socket?.remoteAddress;
  return typeof remote === "string" && remote.trim() ? remote.trim() : "unknown";
}
function createRateLimitMiddleware(params) {
  const message = params.message ?? "Too many requests. Please slow down and try again.";
  return (req, res, next) => {
    const result = params.limiter.check(params.keyFn(req));
    res.setHeader("X-RateLimit-Remaining", String(result.remaining));
    if (!result.allowed) {
      res.setHeader("Retry-After", String(result.retryAfterSec));
      res.status(429).json({
        error: message,
        retryAfterSec: result.retryAfterSec
      });
      return;
    }
    next();
  };
}
var GHOST_TASK_RATE_LIMIT_MESSAGE = "Too many ghost task submissions. Please wait a moment.";
function buildGhostTaskRateLimitKey(roomId, playerId) {
  return `ghost:${roomId}:${playerId}`;
}
function createDefaultRateLimitSuite() {
  const roomCreate = new FixedWindowRateLimiter({ windowMs: 15 * 6e4, max: 20 });
  const roomJoin = new FixedWindowRateLimiter({ windowMs: 5 * 6e4, max: 60 });
  const roomDisplay = new FixedWindowRateLimiter({ windowMs: 5 * 6e4, max: 30 });
  const roomLeave = new FixedWindowRateLimiter({ windowMs: 6e4, max: 30 });
  const reconnect = new FixedWindowRateLimiter({ windowMs: 5 * 6e4, max: 120 });
  const chatPerPlayer = new FixedWindowRateLimiter({ windowMs: 1e4, max: 10 });
  const chatPerRoom = new FixedWindowRateLimiter({ windowMs: 1e4, max: 80 });
  const gameAction = new FixedWindowRateLimiter({ windowMs: 1e4, max: 20 });
  const gameVote = new FixedWindowRateLimiter({ windowMs: 1e4, max: 20 });
  const gameMutation = new FixedWindowRateLimiter({ windowMs: 3e4, max: 30 });
  const gameState = new FixedWindowRateLimiter({ windowMs: 6e4, max: 120 });
  const ghostTask = new FixedWindowRateLimiter({ windowMs: 1e4, max: 8 });
  const archive = new FixedWindowRateLimiter({ windowMs: 5 * 6e4, max: 30 });
  return {
    roomCreate,
    roomJoin,
    roomDisplay,
    roomLeave,
    reconnect,
    chatPerPlayer,
    chatPerRoom,
    gameAction,
    gameVote,
    gameMutation,
    gameState,
    ghostTask,
    archive,
    disposeAll: () => {
      roomCreate.dispose();
      roomJoin.dispose();
      roomDisplay.dispose();
      roomLeave.dispose();
      reconnect.dispose();
      chatPerPlayer.dispose();
      chatPerRoom.dispose();
      gameAction.dispose();
      gameVote.dispose();
      gameMutation.dispose();
      gameState.dispose();
      ghostTask.dispose();
      archive.dispose();
    }
  };
}

// shared/ghostEvidence.ts
var GHOST_EVIDENCE_STATIONS = [
  {
    stationId: "station_manuscript",
    category: "restore",
    label: "Archivist's Lectern",
    shortLabel: "Lectern",
    taskTitle: "Restore the Ledger",
    instruction: "Order the 3 torn parchment fragments chronologically.",
    anchorX: 0,
    anchorZ: -5.75,
    waypointId: "ghost_north_arc",
    interactionRadius: 2.95,
    minDwellMs: 1800
  },
  {
    stationId: "station_sigil",
    category: "manuscript",
    label: "Astral Astrolabe",
    shortLabel: "Astrolabe",
    taskTitle: "Align the Cipher Rings",
    instruction: "Turn the 3 brass-silver rings to match the reference cipher.",
    anchorX: -6.35,
    anchorZ: 0,
    waypointId: "ghost_outer_w",
    interactionRadius: 2.95,
    minDwellMs: 1800
  },
  {
    stationId: "station_reliquary",
    category: "symbols",
    label: "Sunken Reliquary",
    shortLabel: "Reliquary",
    taskTitle: "Seal the Scattered Shards",
    instruction: "Activate the 3 carved relic symbols in the engraved order.",
    anchorX: 0,
    anchorZ: 0,
    waypointId: "ghost_south",
    interactionRadius: 3.65,
    minDwellMs: 1800
  },
  {
    stationId: "station_memory",
    category: "memories",
    label: "Echoing Mirror",
    shortLabel: "Mirror",
    taskTitle: "Recall the Manor Echo",
    instruction: "Repeat the 4-tone mirror echo sequence in order.",
    anchorX: 6.35,
    anchorZ: 0,
    waypointId: "ghost_outer_e",
    interactionRadius: 2.95,
    minDwellMs: 1800
  },
  {
    stationId: "station_lantern",
    category: "puzzles",
    label: "Vigil Brazier",
    shortLabel: "Brazier",
    taskTitle: "Kindle the Vigil Ember",
    instruction: "Set the twin wick dials to the quiet resonance marks.",
    anchorX: 0,
    anchorZ: 6.55,
    waypointId: "ghost_south_deep",
    interactionRadius: 2.95,
    minDwellMs: 1800
  }
];
var GHOST_STATION_BY_ID = Object.fromEntries(GHOST_EVIDENCE_STATIONS.map((s) => [s.stationId, s]));
var MAX_EVIDENCE_CLUES = 3;
var MAX_ACTIVE_TASKS_PER_GHOST = 3;
var GHOST_TASK_COOLDOWN_MS = 4e3;
var GHOST_TASK_MIN_DWELL_MS = 1800;
function computeEvidenceQuota(initialPlayerCount) {
  const n = Math.max(6, Math.min(20, Math.round(initialPlayerCount)));
  const milestoneUnitSize = Math.max(4, Math.min(12, Math.round(n * 0.6)));
  const maxClues = MAX_EVIDENCE_CLUES;
  const maxUnits = milestoneUnitSize * maxClues;
  const perGhostCap = Math.max(4, Math.min(8, Math.ceil(milestoneUnitSize * 1)));
  return { milestoneUnitSize, maxUnits, perGhostCap, maxClues };
}
function isWithinGhostStationRange(stationId, x, z3, padding = 0) {
  const spec = GHOST_STATION_BY_ID[stationId];
  if (!spec || !Number.isFinite(x) || !Number.isFinite(z3)) return false;
  return Math.hypot(x - spec.anchorX, z3 - spec.anchorZ) <= spec.interactionRadius + padding;
}
function hashEvidenceSeed(input) {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}
function nextEvidenceRand(state) {
  let t = state + 1831565813 >>> 0;
  let r = Math.imul(t ^ t >>> 15, 1 | t);
  r = r + Math.imul(r ^ r >>> 7, 61 | r) ^ r;
  return {
    value: ((r ^ r >>> 14) >>> 0) / 4294967296,
    next: t
  };
}
var FRAGMENT_SETS = [
  ["I. Dusk Seal", "II. Hall Entry", "III. Last Entry"],
  ["I. Wax Stamp", "II. Ink Ledger", "III. Closed Page"],
  ["I. Door Chime", "II. Lamp Lit", "III. Bell Tolls"],
  ["I. Key Taken", "II. Lock Turned", "III. Key Returned"]
];
var SHARD_GLYPHS = ["Moon", "Key", "Bell", "Quill"];
var ECHO_TONES = ["Low", "Mid", "High", "Chime"];
function generateGhostTaskChallenge(seedInput, category) {
  let rng = hashEvidenceSeed(seedInput);
  const drawInt = (maxExclusive) => {
    const r = nextEvidenceRand(rng);
    rng = r.next;
    return Math.floor(r.value * maxExclusive);
  };
  if (category === "restore") {
    const set = FRAGMENT_SETS[drawInt(FRAGMENT_SETS.length)];
    const displayOrder = [0, 1, 2];
    for (let i = displayOrder.length - 1; i > 0; i--) {
      const j = drawInt(i + 1);
      const tmp = displayOrder[i];
      displayOrder[i] = displayOrder[j];
      displayOrder[j] = tmp;
    }
    if (displayOrder[0] === 0 && displayOrder[1] === 1 && displayOrder[2] === 2) {
      displayOrder[0] = 1;
      displayOrder[1] = 0;
    }
    const tokens = displayOrder.map((origIdx) => set[origIdx]);
    const solution = [0, 1, 2].map((origIdx) => displayOrder.indexOf(origIdx));
    return {
      challenge: {
        category,
        tokens,
        pattern: [0, 1, 2],
        expectedLength: 3,
        maxValue: 2
      },
      solution
    };
  }
  if (category === "manuscript") {
    const pattern2 = [drawInt(4), drawInt(4), drawInt(4)];
    return {
      challenge: {
        category,
        tokens: ["Outer", "Middle", "Inner"],
        pattern: pattern2,
        expectedLength: 3,
        maxValue: 3
      },
      solution: pattern2.slice()
    };
  }
  if (category === "symbols") {
    const pool = [0, 1, 2, 3];
    const pattern2 = [];
    for (let i = 0; i < 3; i++) {
      const pickIdx = drawInt(pool.length);
      pattern2.push(pool[pickIdx]);
      pool.splice(pickIdx, 1);
    }
    return {
      challenge: {
        category,
        tokens: [...SHARD_GLYPHS],
        pattern: pattern2,
        expectedLength: 3,
        maxValue: 3
      },
      solution: pattern2.slice()
    };
  }
  if (category === "memories") {
    const pattern2 = [drawInt(4), drawInt(4), drawInt(4), drawInt(4)];
    return {
      challenge: {
        category,
        tokens: [...ECHO_TONES],
        pattern: pattern2,
        expectedLength: 4,
        maxValue: 3
      },
      solution: pattern2.slice()
    };
  }
  const pattern = [drawInt(4), drawInt(4)];
  return {
    challenge: {
      category,
      tokens: ["Left Wick", "Right Wick"],
      pattern,
      expectedLength: 2,
      maxValue: 3
    },
    solution: pattern.slice()
  };
}
function verifyGhostTaskAnswer(challenge, solution, submittedAnswer) {
  if (!Array.isArray(submittedAnswer)) return false;
  if (submittedAnswer.length !== challenge.expectedLength || submittedAnswer.length !== solution.length) {
    return false;
  }
  for (let i = 0; i < solution.length; i++) {
    const val = submittedAnswer[i];
    if (typeof val !== "number" || !Number.isInteger(val) || val < 0 || val > challenge.maxValue) {
      return false;
    }
    if (val !== solution[i]) return false;
  }
  return true;
}

// game/roles/roleRegistry.ts
var ROLE_REGISTRY = {
  assassin: {
    id: "assassin",
    name: "The Assassin",
    faction: "imposter",
    summary: "Commands the shadow syndicate and chooses the sole night target.",
    description: "You lead the Imposter faction. While the town sleeps, you alone decide who will not wake at dawn.",
    abilityName: "Final Verdict",
    abilityDescription: "Choose one living player to eliminate during the night. Only one faction kill occurs per night.",
    winCondition: "Reach numerical parity between surviving Imposters and all other living players.",
    specialInstructions: "Coordinate quietly in Imposter chat. If you are eliminated, the Crew wins immediately even if your allies survive.",
    actsAtNight: true,
    nightPriority: 10,
    leadershipPriority: 100,
    canTargetSelf: false,
    targetRequirement: "alive_other",
    voteWeight: 1,
    appearsSuspiciousToSheriff: true,
    isMvpCore: true
  },
  manipulator: {
    id: "manipulator",
    name: "The Manipulator",
    faction: "imposter",
    summary: "Corrupts nighttime investigations to cast false suspicion.",
    description: "You thrive on broken evidence. You plant misleading traces so investigators chase shadows.",
    abilityName: "False Trail",
    abilityDescription: "Select one living player. Any investigation targeting that player tonight returns inverted results.",
    winCondition: "Reach numerical parity between surviving Imposters and all other living players.",
    specialInstructions: "You do not have an independent kill. Support the Assassin and coordinate through Imposter chat.",
    actsAtNight: true,
    nightPriority: 20,
    leadershipPriority: 80,
    canTargetSelf: true,
    targetRequirement: "alive_any",
    voteWeight: 1,
    appearsSuspiciousToSheriff: true,
    isMvpCore: false
  },
  silencer: {
    id: "silencer",
    name: "The Silencer",
    faction: "imposter",
    summary: "Blocks a chosen player from executing their night ability.",
    description: "You cut the wires before the alarm sounds. One key witness loses their power for the night.",
    abilityName: "Quiet Hour",
    abilityDescription: "Select one living player to block their nighttime ability for tonight.",
    winCondition: "Reach numerical parity between surviving Imposters and all other living players.",
    specialInstructions: "Targeting the right investigator or protector can turn the entire match.",
    actsAtNight: true,
    nightPriority: 30,
    leadershipPriority: 60,
    canTargetSelf: false,
    targetRequirement: "alive_other",
    voteWeight: 1,
    appearsSuspiciousToSheriff: true,
    isMvpCore: false
  },
  accomplice: {
    id: "accomplice",
    name: "The Accomplice",
    faction: "imposter",
    summary: "A concealed operative who appears innocent under scrutiny.",
    description: "You blend effortlessly among the guests. Even the Sheriff finds nothing out of place.",
    abilityName: "Alibi",
    abilityDescription: "Passive concealment. You appear clean to the Sheriff. Protect the Assassin\u2014if the Assassin falls, the Crew wins immediately.",
    winCondition: "Reach numerical parity between surviving Imposters and all other living players.",
    specialInstructions: "Steer daytime suspicion away from your allies without exposing your connection.",
    actsAtNight: false,
    nightPriority: 999,
    leadershipPriority: 40,
    canTargetSelf: false,
    targetRequirement: "none",
    voteWeight: 1,
    appearsSuspiciousToSheriff: false,
    isMvpCore: false
  },
  detective: {
    id: "detective",
    name: "The Detective",
    faction: "crew",
    summary: "Investigates one player each night to uncover their faction.",
    description: "You read what others hide. Each night, examine one guest and receive a private report.",
    abilityName: "Night Inquiry",
    abilityDescription: "Investigate one living player to learn whether they belong to the Imposter faction or not.",
    winCondition: "Eliminate every Imposter from the gathering.",
    specialInstructions: "Your results arrive privately at dawn. Be cautious\u2014Manipulators can distort evidence.",
    actsAtNight: true,
    nightPriority: 40,
    canTargetSelf: false,
    targetRequirement: "alive_other",
    voteWeight: 1,
    appearsSuspiciousToSheriff: false,
    isMvpCore: true
  },
  sheriff: {
    id: "sheriff",
    name: "The Sheriff",
    faction: "crew",
    summary: "Checks whether a guest appears suspicious every other night.",
    description: "Trained to spot deceit, you periodically sweep the guest list for signs of guilt.",
    abilityName: "Suspicion Check",
    abilityDescription: "Every other night, check whether a living player appears suspicious or clean.",
    winCondition: "Eliminate every Imposter from the gathering.",
    specialInstructions: "Some concealed operatives can mask their aura from your check.",
    actsAtNight: true,
    nightPriority: 50,
    canTargetSelf: false,
    cooldownNights: 1,
    targetRequirement: "alive_other",
    voteWeight: 1,
    appearsSuspiciousToSheriff: false,
    isMvpCore: false
  },
  doctor: {
    id: "doctor",
    name: "The Doctor",
    faction: "crew",
    summary: "Shields one player each night from a lethal attack.",
    description: "When morning comes, your quiet intervention may be the only reason someone still breathes.",
    abilityName: "Emergency Care",
    abilityDescription: "Protect one living player from tonight\u2019s attack. You cannot protect the same player two nights in a row.",
    winCondition: "Eliminate every Imposter from the gathering.",
    specialInstructions: "You may protect yourself once, then must choose someone else the following night.",
    actsAtNight: true,
    nightPriority: 60,
    canTargetSelf: true,
    noConsecutiveRepeat: true,
    targetRequirement: "alive_any",
    voteWeight: 1,
    appearsSuspiciousToSheriff: false,
    isMvpCore: true
  },
  bodyguard: {
    id: "bodyguard",
    name: "The Bodyguard",
    faction: "crew",
    summary: "Steps in front of a lethal attack once per match.",
    description: "Sworn to protect one guest at all costs, you take the blade meant for another.",
    abilityName: "Final Intercept",
    abilityDescription: "Once per match, guard a player. If they are attacked tonight, you intercept the strike in their place.",
    winCondition: "Eliminate every Imposter from the gathering.",
    specialInstructions: "Save your guard for a critical moment\u2014it can only be used once.",
    actsAtNight: true,
    nightPriority: 70,
    canTargetSelf: false,
    usesPerMatch: 1,
    targetRequirement: "alive_other",
    voteWeight: 1,
    appearsSuspiciousToSheriff: false,
    isMvpCore: false
  },
  tracker: {
    id: "tracker",
    name: "The Tracker",
    faction: "crew",
    summary: "Observes whether a player left their room during the night.",
    description: "You watch the hallways and cobblestones for footsteps after midnight.",
    abilityName: "Hallway Watch",
    abilityDescription: "Choose a player to learn whether they visited someone during the night.",
    winCondition: "Eliminate every Imposter from the gathering.",
    specialInstructions: "You learn whether they acted\u2014not necessarily who they visited or why.",
    actsAtNight: true,
    nightPriority: 80,
    canTargetSelf: false,
    targetRequirement: "alive_other",
    voteWeight: 1,
    appearsSuspiciousToSheriff: false,
    isMvpCore: false
  },
  psychic: {
    id: "psychic",
    name: "The Psychic",
    faction: "crew",
    summary: "Receives one private clue about an eliminated guest.",
    description: "When silence settles over the hall, faint echoes remain behind those who have fallen.",
    abilityName: "Lingering Echo",
    abilityDescription: "Once per match, select an eliminated player to receive a private clue linked to their departure.",
    winCondition: "Eliminate every Imposter from the gathering.",
    specialInstructions: "Available once at least one player has been eliminated.",
    actsAtNight: true,
    nightPriority: 90,
    canTargetSelf: false,
    usesPerMatch: 1,
    targetRequirement: "dead_any",
    voteWeight: 1,
    appearsSuspiciousToSheriff: false,
    isMvpCore: false
  },
  mayor: {
    id: "mayor",
    name: "The Mayor",
    faction: "crew",
    summary: "Wields double weight during every daytime elimination vote.",
    description: "Your standing carries uncommon authority. When the council gathers, your ballot counts twice.",
    abilityName: "Decisive Ballot",
    abilityDescription: "Your secret daytime vote automatically counts as two votes.",
    winCondition: "Eliminate every Imposter from the gathering.",
    specialInstructions: "Reveal your office carefully\u2014influence invites danger after dark.",
    actsAtNight: false,
    nightPriority: 999,
    canTargetSelf: false,
    targetRequirement: "none",
    voteWeight: 2,
    appearsSuspiciousToSheriff: false,
    isMvpCore: false
  },
  crew_member: {
    id: "crew_member",
    name: "Guest",
    faction: "crew",
    summary: "Member of the Crew carrying one limited-use Instinct Card.",
    description: "No sworn office shields you tonight, yet your sharp instincts may tip the balance when it counts.",
    abilityName: "Instinct Card",
    abilityDescription: "You are dealt one random single-use Instinct Card to deploy during a quiet hour.",
    winCondition: "Eliminate every Imposter from the gathering.",
    specialInstructions: "Listen closely, challenge contradictions, and vote with discipline.",
    actsAtNight: true,
    nightPriority: 120,
    canTargetSelf: false,
    targetRequirement: "none",
    voteWeight: 1,
    appearsSuspiciousToSheriff: false,
    isMvpCore: true
  },
  joker: {
    id: "joker",
    name: "The Joker",
    faction: "independent",
    summary: "Wins independently if voted out during daytime execution.",
    description: "You care little for who governs the manor. You thrive only when the council condemns you by its own hand.",
    abilityName: "Last Laugh",
    abilityDescription: "No night action. If the room votes you out during the day, you claim an independent victory.",
    winCondition: "Be eliminated by daytime vote. If killed at night, your objective fails.",
    specialInstructions: "Draw suspicion delicately without making yourself an obvious target for the Assassin.",
    actsAtNight: false,
    nightPriority: 999,
    canTargetSelf: false,
    targetRequirement: "none",
    voteWeight: 1,
    appearsSuspiciousToSheriff: true,
    isMvpCore: true
  },
  survivor: {
    id: "survivor",
    name: "The Survivor",
    faction: "independent",
    summary: "Wins independently simply by remaining alive when the match ends.",
    description: "Loyalties shift like fog. Your sole ambition is to step through the iron gate breathing when the night ends.",
    abilityName: "Self-Preservation",
    abilityDescription: "Stay alive until the main conflict resolves between Crew and Imposters.",
    winCondition: "Be alive when the match ends.",
    specialInstructions: "Avoid drawing attention from either side and align with whoever keeps you standing.",
    actsAtNight: false,
    nightPriority: 999,
    canTargetSelf: false,
    targetRequirement: "none",
    voteWeight: 1,
    appearsSuspiciousToSheriff: false,
    isMvpCore: false
  },
  executioner: {
    id: "executioner",
    name: "The Executioner",
    faction: "independent",
    summary: "Assigned a secret quota of marks; wins immediately while alive once voted out.",
    description: "Cold grudges bind you to specific guests in this room. Condemn your full quota in daylight while keeping yourself breathing.",
    abilityName: "Marked Ledger",
    abilityDescription: "Your targets scale by room size (2 in 6\u20138, 3 in 9\u201315, 4 in 16\u201320). Only daytime vote eliminations advance your ledger.",
    winCondition: "Complete your assigned quota of daytime-voted marks while you remain alive.",
    specialInstructions: "If an active mark falls at night or via bodyguard sacrifice, a living replacement mark is assigned automatically.",
    actsAtNight: false,
    nightPriority: 999,
    canTargetSelf: false,
    targetRequirement: "none",
    voteWeight: 1,
    appearsSuspiciousToSheriff: false,
    isMvpCore: false
  }
};
var INSTINCT_CARD_REGISTRY = {
  last_witness: {
    id: "last_witness",
    name: "Last Witness",
    description: "Receive a quiet clue about the previous night\u2019s incident.",
    usageLimit: 1,
    requiresTarget: false,
    targetRequirement: "none"
  },
  self_defense: {
    id: "self_defense",
    name: "Self Defense",
    description: "Guard yourself for one night against a lethal attack.",
    usageLimit: 1,
    requiresTarget: false,
    targetRequirement: "none"
  },
  observation: {
    id: "observation",
    name: "Observation",
    description: "Check whether a living guest performed an action tonight.",
    usageLimit: 1,
    requiresTarget: true,
    targetRequirement: "alive_other"
  },
  anonymous_tip: {
    id: "anonymous_tip",
    name: "Anonymous Tip",
    description: "Deliver one unsigned note to a living guest at dawn.",
    usageLimit: 1,
    requiresTarget: true,
    targetRequirement: "alive_other"
  }
};
var ROLE_PRESETS = {
  6: {
    label: "6 Players \xB7 Intimate",
    playerCount: 6,
    description: "Fast parlor deduction with core MVP roles.",
    roleCounts: {
      assassin: 1,
      detective: 1,
      doctor: 1,
      joker: 1,
      crew_member: 2
    }
  },
  8: {
    label: "8 Players \xB7 Classic",
    playerCount: 8,
    description: "Two Imposters against a balanced Crew and Joker.",
    roleCounts: {
      assassin: 1,
      silencer: 1,
      detective: 1,
      doctor: 1,
      joker: 1,
      crew_member: 3
    }
  },
  10: {
    label: "10 Players \xB7 Intrigue",
    playerCount: 10,
    description: "Adds Manipulator, Sheriff, and deeper investigation mind games.",
    roleCounts: {
      assassin: 1,
      manipulator: 1,
      detective: 1,
      doctor: 1,
      sheriff: 1,
      joker: 1,
      crew_member: 4
    }
  },
  12: {
    label: "12 Players \xB7 Council",
    playerCount: 12,
    description: "Three Imposters with Bodyguard, Mayor, and Survivor.",
    roleCounts: {
      assassin: 1,
      manipulator: 1,
      silencer: 1,
      detective: 1,
      doctor: 1,
      bodyguard: 1,
      mayor: 1,
      survivor: 1,
      crew_member: 4
    }
  },
  15: {
    label: "15 Players \xB7 Grand Gathering",
    playerCount: 15,
    description: "Full social web with Tracker, Psychic, and competing agendas.",
    roleCounts: {
      assassin: 1,
      manipulator: 1,
      silencer: 1,
      detective: 1,
      doctor: 1,
      sheriff: 1,
      bodyguard: 1,
      tracker: 1,
      psychic: 1,
      joker: 1,
      survivor: 1,
      crew_member: 4
    }
  },
  20: {
    label: "20 Players \xB7 After Hours",
    playerCount: 20,
    description: "Experimental flagship distribution: 14 Crew, 4 Imposters, 2 Independent.",
    roleCounts: {
      assassin: 1,
      manipulator: 1,
      silencer: 1,
      accomplice: 1,
      detective: 1,
      doctor: 1,
      sheriff: 1,
      bodyguard: 1,
      joker: 1,
      survivor: 1,
      crew_member: 10
    }
  }
};
var SUPPORTED_MIN_PLAYERS = 6;
var SUPPORTED_MAX_PLAYERS = 20;
var BALANCED_ROLE_COMPOSITIONS = {
  6: {
    assassin: 1,
    detective: 1,
    doctor: 1,
    joker: 1,
    crew_member: 2
  },
  7: {
    assassin: 1,
    detective: 1,
    doctor: 1,
    joker: 1,
    crew_member: 3
  },
  8: {
    assassin: 1,
    silencer: 1,
    detective: 1,
    doctor: 1,
    joker: 1,
    crew_member: 3
  },
  9: {
    assassin: 1,
    silencer: 1,
    detective: 1,
    doctor: 1,
    bodyguard: 1,
    joker: 1,
    crew_member: 3
  },
  10: {
    assassin: 1,
    manipulator: 1,
    detective: 1,
    doctor: 1,
    sheriff: 1,
    joker: 1,
    crew_member: 4
  },
  11: {
    assassin: 1,
    manipulator: 1,
    detective: 1,
    doctor: 1,
    sheriff: 1,
    bodyguard: 1,
    joker: 1,
    crew_member: 4
  },
  12: {
    assassin: 1,
    manipulator: 1,
    silencer: 1,
    detective: 1,
    doctor: 1,
    bodyguard: 1,
    mayor: 1,
    survivor: 1,
    crew_member: 4
  },
  13: {
    assassin: 1,
    manipulator: 1,
    silencer: 1,
    detective: 1,
    doctor: 1,
    sheriff: 1,
    bodyguard: 1,
    mayor: 1,
    survivor: 1,
    crew_member: 4
  },
  14: {
    assassin: 1,
    manipulator: 1,
    silencer: 1,
    detective: 1,
    doctor: 1,
    sheriff: 1,
    bodyguard: 1,
    tracker: 1,
    joker: 1,
    crew_member: 5
  },
  15: {
    assassin: 1,
    manipulator: 1,
    silencer: 1,
    detective: 1,
    doctor: 1,
    sheriff: 1,
    bodyguard: 1,
    tracker: 1,
    mayor: 1,
    joker: 1,
    survivor: 1,
    crew_member: 4
  },
  16: {
    assassin: 1,
    manipulator: 1,
    silencer: 1,
    detective: 1,
    doctor: 1,
    sheriff: 1,
    bodyguard: 1,
    tracker: 1,
    psychic: 1,
    mayor: 1,
    joker: 1,
    survivor: 1,
    crew_member: 4
  },
  17: {
    assassin: 1,
    manipulator: 1,
    silencer: 1,
    accomplice: 1,
    detective: 1,
    doctor: 1,
    sheriff: 1,
    bodyguard: 1,
    tracker: 1,
    mayor: 1,
    joker: 1,
    survivor: 1,
    crew_member: 5
  },
  18: {
    assassin: 1,
    manipulator: 1,
    silencer: 1,
    accomplice: 1,
    detective: 1,
    doctor: 1,
    sheriff: 1,
    bodyguard: 1,
    tracker: 1,
    psychic: 1,
    mayor: 1,
    joker: 1,
    survivor: 1,
    crew_member: 5
  },
  19: {
    assassin: 1,
    manipulator: 1,
    silencer: 1,
    accomplice: 1,
    detective: 1,
    doctor: 1,
    sheriff: 1,
    bodyguard: 1,
    tracker: 1,
    psychic: 1,
    mayor: 1,
    joker: 1,
    survivor: 1,
    crew_member: 6
  },
  20: {
    assassin: 1,
    manipulator: 1,
    silencer: 1,
    accomplice: 1,
    detective: 1,
    doctor: 1,
    sheriff: 1,
    bodyguard: 1,
    tracker: 1,
    psychic: 1,
    mayor: 1,
    joker: 1,
    survivor: 1,
    crew_member: 7
  }
};
function getBalancedRoleCounts(playerCount) {
  const clamped = Math.max(
    SUPPORTED_MIN_PLAYERS,
    Math.min(SUPPORTED_MAX_PLAYERS, Math.floor(playerCount))
  );
  return { ...BALANCED_ROLE_COMPOSITIONS[clamped] };
}
function createDefaultSettings(preset = 6, bounds) {
  const minPlayers = Math.max(
    SUPPORTED_MIN_PLAYERS,
    Math.min(SUPPORTED_MAX_PLAYERS, Math.round(bounds?.minPlayers ?? SUPPORTED_MIN_PLAYERS))
  );
  const maxPlayers = Math.max(
    minPlayers,
    Math.min(SUPPORTED_MAX_PLAYERS, Math.round(bounds?.maxPlayers ?? SUPPORTED_MAX_PLAYERS))
  );
  const balanced = getBalancedRoleCounts(minPlayers);
  const enabledRoles = Object.keys(balanced);
  return {
    gameMode: normalizeGameMode(bounds?.gameMode),
    minPlayers,
    maxPlayers,
    preset,
    enabledRoles,
    roleCounts: balanced,
    discussionDurationSec: 120,
    votingDurationSec: 60,
    nightActionDurationSec: 30,
    morningDurationSec: 20,
    executionDurationSec: 12,
    roleRevealDurationSec: 18,
    nightIntroDurationSec: 15,
    narratorTextSpeed: "normal",
    revealRoleOnElimination: true,
    tieEliminatesNobody: true,
    allowLateJoin: false,
    imposterChatEnabled: true,
    allowInstinctCards: true,
    audioEnabled: true,
    soundEffectsEnabled: true,
    captionsEnabled: true
  };
}
function validateRoleSetup(playerCount, roleCounts) {
  const errors = [];
  if (playerCount < SUPPORTED_MIN_PLAYERS || playerCount > SUPPORTED_MAX_PLAYERS) {
    errors.push(`Player count must be between ${SUPPORTED_MIN_PLAYERS} and ${SUPPORTED_MAX_PLAYERS}.`);
  }
  let total = 0;
  let imposters = 0;
  let crew = 0;
  let assassins = 0;
  let investigative = 0;
  for (const [roleId, countRaw] of Object.entries(roleCounts)) {
    const count = countRaw ?? 0;
    if (count < 0) {
      errors.push(`Invalid negative count for ${roleId}.`);
      continue;
    }
    if (count === 0) continue;
    const def = ROLE_REGISTRY[roleId];
    if (!def) {
      errors.push(`Unknown role: ${roleId}.`);
      continue;
    }
    if (roleId !== "crew_member" && count > 1) {
      errors.push(`Unique role ${def.name} cannot appear more than once.`);
    }
    total += count;
    if (def.faction === "imposter") imposters += count;
    if (def.faction === "crew") crew += count;
    if (roleId === "assassin") assassins += count;
    if (roleId === "detective" || roleId === "sheriff" || roleId === "tracker" || roleId === "psychic") {
      investigative += count;
    }
  }
  if (imposters < 1) {
    errors.push("At least 1 Imposter role is required.");
  }
  if (assassins < 1) {
    errors.push("The Assassin role must be included.");
  }
  if (assassins > 1) {
    errors.push("Only 1 Assassin may lead the Imposter faction.");
  }
  if (crew < 2) {
    errors.push("At least 2 Crew roles are required.");
  }
  if (imposters >= crew) {
    errors.push("Imposters cannot start equal to or outnumbering the Crew.");
  }
  if (total !== playerCount) {
    errors.push(`Configured role slots (${total}) do not match player count (${playerCount}).`);
  }
  if (investigative > Math.max(2, Math.floor(playerCount / 4))) {
    errors.push("Too many investigative roles may imbalance deduction.");
  }
  return { valid: errors.length === 0, errors };
}
function buildBalancedRolePool(playerCount, preferredCounts) {
  const counts = preferredCounts ?? {};
  const exact = Object.values(counts).reduce((sum, n) => sum + (n ?? 0), 0);
  const chosen = exact === playerCount && validateRoleSetup(playerCount, counts).valid ? counts : getBalancedRoleCounts(playerCount);
  const pool = [];
  for (const [roleId, count] of Object.entries(chosen)) {
    for (let i = 0; i < (count ?? 0); i++) {
      pool.push(roleId);
    }
  }
  return pool;
}

// server/ghostEvidenceManager.ts
function emptyLedgerFacts() {
  return {
    anySaveOccurred: false,
    anySilenceOccurred: false,
    anyDeceptionOccurred: false,
    anyMultiStrikeNight: false,
    peacefulNightNumbers: []
  };
}
function resolveMatchId2(room) {
  return typeof room.matchId === "string" && room.matchId.trim().length > 0 ? room.matchId.trim() : "m1";
}
function isPlayerActivelyExiling(room, playerId) {
  return Boolean(room.phase === "EXECUTION" && room.judgment?.exilePlayerId === playerId);
}
function createEmptyGhostEvidenceState(matchId, initialPlayerCount) {
  const quota = computeEvidenceQuota(initialPlayerCount);
  return {
    matchId,
    initialPlayerCount: Math.max(6, Math.min(20, Math.round(initialPlayerCount))),
    milestoneUnitSize: quota.milestoneUnitSize,
    maxUnits: quota.maxUnits,
    perGhostCap: quota.perGhostCap,
    completedUnits: 0,
    unlockedClues: [],
    tasksByPlayer: /* @__PURE__ */ new Map(),
    completedTaskIds: /* @__PURE__ */ new Set(),
    completedCountByPlayer: /* @__PURE__ */ new Map(),
    lastCompletedAtByPlayer: /* @__PURE__ */ new Map(),
    processedIdempotencyKeys: /* @__PURE__ */ new Set(),
    nextTaskOrdinalByPlayer: /* @__PURE__ */ new Map(),
    ledgerFacts: emptyLedgerFacts()
  };
}
function ensureGhostEvidenceState(room) {
  if (room.settings.gameMode !== "3d") return null;
  const matchId = resolveMatchId2(room);
  if (room.ghostEvidence && room.ghostEvidence.matchId === matchId) {
    return room.ghostEvidence;
  }
  const created = createEmptyGhostEvidenceState(matchId, Math.max(6, room.players.size));
  room.ghostEvidence = created;
  return created;
}
function recordNightLedgerFacts(room, facts) {
  const state = ensureGhostEvidenceState(room);
  if (!state) return;
  if (facts.hadSave) state.ledgerFacts.anySaveOccurred = true;
  if (facts.hadSilence) state.ledgerFacts.anySilenceOccurred = true;
  if (facts.hadDeception) state.ledgerFacts.anyDeceptionOccurred = true;
  if (facts.hadMultiStrike) state.ledgerFacts.anyMultiStrikeNight = true;
  if (facts.deathCount === 0 && facts.nightNumber >= 2 && !state.ledgerFacts.peacefulNightNumbers.includes(facts.nightNumber)) {
    state.ledgerFacts.peacefulNightNumbers.push(facts.nightNumber);
  }
}
function ensureGhostTasksAssigned(room, playerId, now = Date.now()) {
  const state = ensureGhostEvidenceState(room);
  if (!state) return [];
  const player = room.players.get(playerId);
  if (!player || player.isAlive) return [];
  if (room.phase === "LOBBY" || room.phase === "GAME_OVER") return [];
  if (isPlayerActivelyExiling(room, playerId)) return [];
  const completedByPlayer = state.completedCountByPlayer.get(playerId) ?? 0;
  const existing = state.tasksByPlayer.get(playerId) ?? [];
  const active = existing.filter((t) => t.status === "assigned" && t.matchId === state.matchId);
  const remainingPersonalAllowance = Math.max(0, state.perGhostCap - completedByPlayer - active.length);
  const remainingSharedAllowance = Math.max(0, state.maxUnits - state.completedUnits - active.length);
  const toAssign = Math.min(
    MAX_ACTIVE_TASKS_PER_GHOST - active.length,
    remainingPersonalAllowance,
    remainingSharedAllowance
  );
  if (toAssign <= 0) {
    state.tasksByPlayer.set(playerId, active);
    return active;
  }
  const usedStationIds = new Set(active.map((t) => t.stationId));
  let ordinal = state.nextTaskOrdinalByPlayer.get(playerId) ?? 0;
  for (let i = 0; i < toAssign; i++) {
    const available = GHOST_EVIDENCE_STATIONS.filter((s) => !usedStationIds.has(s.stationId));
    const pool = available.length > 0 ? available : GHOST_EVIDENCE_STATIONS;
    const seed = `${state.matchId}:${playerId}:task:${ordinal}`;
    const pickIdx = hashEvidenceSeed(seed) % pool.length;
    const spec = pool[pickIdx];
    const { challenge, solution } = generateGhostTaskChallenge(seed, spec.category);
    const taskId = `gt-${state.matchId}-${hashEvidenceSeed(`${seed}:id`).toString(36)}-${ordinal}`;
    const record = {
      taskId,
      ownerPlayerId: playerId,
      matchId: state.matchId,
      stationId: spec.stationId,
      category: spec.category,
      status: "assigned",
      challenge,
      solution,
      assignedAt: now,
      minReadyAt: now + Math.max(GHOST_TASK_MIN_DWELL_MS, spec.minDwellMs)
    };
    active.push(record);
    usedStationIds.add(spec.stationId);
    ordinal += 1;
  }
  state.nextTaskOrdinalByPlayer.set(playerId, ordinal);
  state.tasksByPlayer.set(playerId, active);
  return active;
}
function shiftGhostEvidenceTimersOnResume(room, pausedDurationMs) {
  const state = room.ghostEvidence;
  if (!state || !Number.isFinite(pausedDurationMs) || pausedDurationMs <= 0) return;
  for (const tasks of state.tasksByPlayer.values()) {
    for (const t of tasks) {
      if (t.status === "assigned") {
        t.assignedAt += pausedDurationMs;
        t.minReadyAt += pausedDurationMs;
      }
    }
  }
  for (const [playerId, lastAt] of state.lastCompletedAtByPlayer.entries()) {
    state.lastCompletedAtByPlayer.set(playerId, lastAt + pausedDurationMs);
  }
}
function synthesizeTruthfulClue(room, state, tier, now) {
  const clueId = `${state.matchId}:clue:${tier}`;
  const usedTexts = new Set(state.unlockedClues.map((c) => c.text));
  const deadPlayers = Array.from(room.players.values()).filter((p) => !p.isAlive);
  const deadCount = deadPlayers.length;
  const canShareFallenFactionTally = deadCount >= 2;
  const candidates = [];
  if (canShareFallenFactionTally) {
    let deadCrew = 0;
    let deadImposter = 0;
    let deadIndep = 0;
    for (const p of deadPlayers) {
      const rec = room.roles.get(p.id);
      if (!rec) continue;
      const faction = ROLE_REGISTRY[rec.roleId].faction;
      if (faction === "crew") deadCrew += 1;
      else if (faction === "imposter") deadImposter += 1;
      else deadIndep += 1;
    }
    candidates.push({
      title: "The Fallen Ledger",
      text: `Across ${deadCount} fallen souls recorded in the manor: ${deadCrew} Crew, ${deadImposter} Shadow, and ${deadIndep} Outsider${deadIndep === 1 ? "" : "s"}.`
    });
    candidates.push({
      title: "Shadow Count Among the Fallen",
      text: `${deadImposter} of the ${deadCount} fallen belonged to the Shadow faction.`
    });
  }
  if (state.ledgerFacts.anySaveOccurred) {
    candidates.push({
      title: "An Unseen Shield Held",
      text: "At least once after dusk, a protective vigil prevented bloodshed before dawn."
    });
  }
  if (state.ledgerFacts.anySilenceOccurred) {
    candidates.push({
      title: "Ink Upon a Doorway",
      text: "Silencing ink sealed at least one voice during a past night."
    });
  }
  if (state.ledgerFacts.anyDeceptionOccurred) {
    candidates.push({
      title: "Altered Records",
      text: "Deception tampered with an investigative trail during a settled night."
    });
  }
  if (state.ledgerFacts.anyMultiStrikeNight) {
    candidates.push({
      title: "Crossed Steel in Darkness",
      text: "More than one strike echoed during a single past night."
    });
  }
  if (state.ledgerFacts.peacefulNightNumbers.length > 0) {
    const nightNum = state.ledgerFacts.peacefulNightNumbers[state.ledgerFacts.peacefulNightNumbers.length - 1];
    candidates.push({
      title: "A Quiet Vigil",
      text: `No life was claimed on Night ${nightNum}: either the shadows withheld their hand or protection held.`
    });
  }
  const nightFalls = deadPlayers.filter((p) => p.eliminationReason === "night_attack").length;
  const voteFalls = deadPlayers.filter((p) => p.eliminationReason === "day_vote").length;
  const sacrificeFalls = deadPlayers.filter((p) => p.eliminationReason === "bodyguard_sacrifice").length;
  candidates.push({
    title: "Echo of the Manor Log",
    text: `So far, ${nightFalls} fell after dusk, ${voteFalls} by council verdict, and ${sacrificeFalls} through sacrifice.`
  });
  const aliveCount = Array.from(room.players.values()).filter((p) => p.isAlive).length;
  candidates.push({
    title: "Living Assembly Census",
    text: `${aliveCount} living ${aliveCount === 1 ? "guest remains" : "guests remain"} in the manor.`
  });
  const chosen = candidates.find((c) => !usedTexts.has(c.text)) ?? candidates[candidates.length - 1];
  return {
    clueId,
    tier,
    title: chosen.title,
    text: chosen.text,
    unlockedAt: now,
    unlockedDay: room.dayNumber,
    unlockedPhase: room.phase
  };
}
function submitGhostTaskAction(room, player, params) {
  const now = params.now ?? Date.now();
  if (room.settings.gameMode !== "3d") {
    return { ok: false, status: 400, error: "Ghost tasks are only active in 3D mode." };
  }
  if (params.isDisplayMode || !player) {
    return { ok: false, status: 403, error: "Only eliminated participants can complete ghost tasks." };
  }
  if (player.isAlive) {
    return { ok: false, status: 403, error: "Living participants cannot access Ghost Realm tasks." };
  }
  if (room.phase === "LOBBY" || room.phase === "GAME_OVER") {
    return { ok: false, status: 400, error: "Ghost tasks are closed outside active matches." };
  }
  if (room.pause.isPaused) {
    return { ok: false, status: 409, error: "Ghost tasks are frozen while the game is paused." };
  }
  if (isPlayerActivelyExiling(room, player.id)) {
    return { ok: false, status: 409, error: "Finish the Manor Judgment before entering Ghost Realm tasks." };
  }
  const state = ensureGhostEvidenceState(room);
  if (!state) {
    return { ok: false, status: 400, error: "Forgotten Evidence is not active." };
  }
  const idempotencyKey = typeof params.idempotencyKey === "string" && params.idempotencyKey.trim().length > 0 ? params.idempotencyKey.trim().slice(0, 128) : null;
  if (idempotencyKey && state.processedIdempotencyKeys.has(idempotencyKey)) {
    return {
      ok: true,
      alreadyProcessed: true,
      completedUnits: state.completedUnits,
      maxUnits: state.maxUnits,
      newlyUnlockedClue: null
    };
  }
  if (state.completedTaskIds.has(params.taskId)) {
    return { ok: false, status: 409, error: "This task has already been completed." };
  }
  const playerTasks = state.tasksByPlayer.get(player.id) ?? [];
  const task = playerTasks.find((t) => t.taskId === params.taskId);
  if (!task || task.ownerPlayerId !== player.id || task.matchId !== state.matchId) {
    return { ok: false, status: 404, error: "Ghost task not found or belongs to another match/soul." };
  }
  if (task.status !== "assigned") {
    return { ok: false, status: 409, error: "Ghost task is no longer active." };
  }
  const personalDone = state.completedCountByPlayer.get(player.id) ?? 0;
  if (personalDone >= state.perGhostCap) {
    return { ok: false, status: 409, error: "You have reached your personal evidence contribution cap." };
  }
  if (state.completedUnits >= state.maxUnits) {
    return { ok: false, status: 409, error: "All Forgotten Evidence clues have already been unlocked." };
  }
  if (!params.actorPosition || params.actorPosition.zone !== "ghost_realm") {
    return { ok: false, status: 409, error: "You must be inside the Ghost Realm to complete tasks." };
  }
  if (!isWithinGhostStationRange(task.stationId, params.actorPosition.x, params.actorPosition.z)) {
    return { ok: false, status: 409, error: "Move closer to the assigned evidence shrine first." };
  }
  if (now < task.minReadyAt) {
    return { ok: false, status: 429, error: "Focus on the shrine a moment longer before sealing it." };
  }
  const lastDoneAt = state.lastCompletedAtByPlayer.get(player.id) ?? 0;
  if (lastDoneAt > 0 && now - lastDoneAt < GHOST_TASK_COOLDOWN_MS) {
    return { ok: false, status: 429, error: "Allow the spectral veil to settle before your next task." };
  }
  if (!verifyGhostTaskAnswer(task.challenge, task.solution, params.answer)) {
    return { ok: false, status: 400, error: "The evidence pattern does not match. Check the shrine cue and try again." };
  }
  task.status = "completed";
  task.completedAt = now;
  state.completedTaskIds.add(task.taskId);
  if (idempotencyKey) {
    state.processedIdempotencyKeys.add(idempotencyKey);
    if (state.processedIdempotencyKeys.size > 400) {
      const oldest = state.processedIdempotencyKeys.values().next().value;
      if (oldest) state.processedIdempotencyKeys.delete(oldest);
    }
  }
  state.completedCountByPlayer.set(player.id, personalDone + 1);
  state.lastCompletedAtByPlayer.set(player.id, now);
  state.completedUnits = Math.min(state.maxUnits, state.completedUnits + 1);
  ensureGhostTasksAssigned(room, player.id, now);
  let newlyUnlockedClue = null;
  for (let tierNum = 1; tierNum <= MAX_EVIDENCE_CLUES; tierNum++) {
    const tier = tierNum;
    const threshold = tier * state.milestoneUnitSize;
    const alreadyUnlocked = state.unlockedClues.some((c) => c.tier === tier);
    if (!alreadyUnlocked && state.completedUnits >= threshold) {
      newlyUnlockedClue = synthesizeTruthfulClue(room, state, tier, now);
      state.unlockedClues.push(newlyUnlockedClue);
      break;
    }
  }
  return {
    ok: true,
    alreadyProcessed: false,
    completedUnits: state.completedUnits,
    maxUnits: state.maxUnits,
    newlyUnlockedClue
  };
}
function buildForgottenEvidenceClientDTO(room, player, isDisplayMode) {
  if (room.settings.gameMode !== "3d") return null;
  const state = room.ghostEvidence;
  const unlockedClues = state ? state.unlockedClues.map((c) => ({ ...c })) : [];
  const isGhostViewer = Boolean(
    !isDisplayMode && player && !player.isAlive && !isPlayerActivelyExiling(room, player.id) && room.phase !== "LOBBY" && room.phase !== "GAME_OVER"
  );
  if (!isGhostViewer || !player) {
    return {
      enabled: true,
      unlockedClues
    };
  }
  const activeState = ensureGhostEvidenceState(room);
  if (!activeState) {
    return { enabled: false, unlockedClues: [] };
  }
  const assigned = ensureGhostTasksAssigned(room, player.id);
  const activeTasks = assigned.map((t) => {
    const spec = GHOST_STATION_BY_ID[t.stationId];
    return {
      taskId: t.taskId,
      stationId: t.stationId,
      category: t.category,
      stationLabel: spec.label,
      title: spec.taskTitle,
      instruction: spec.instruction,
      status: t.status,
      challenge: {
        category: t.challenge.category,
        tokens: [...t.challenge.tokens],
        pattern: [...t.challenge.pattern],
        expectedLength: t.challenge.expectedLength,
        maxValue: t.challenge.maxValue
      },
      minReadyAt: t.minReadyAt
    };
  });
  const nextTier = activeState.unlockedClues.length + 1;
  const nextThresholdUnits = nextTier <= MAX_EVIDENCE_CLUES ? nextTier * activeState.milestoneUnitSize : null;
  const lastDoneAt = activeState.lastCompletedAtByPlayer.get(player.id) ?? 0;
  return {
    enabled: true,
    unlockedClues,
    ghostProgress: {
      sharedCompletedUnits: activeState.completedUnits,
      milestoneUnitSize: activeState.milestoneUnitSize,
      maxUnits: activeState.maxUnits,
      nextThresholdUnits,
      cluesUnlockedCount: activeState.unlockedClues.length,
      maxClues: MAX_EVIDENCE_CLUES,
      personalCompletedCount: activeState.completedCountByPlayer.get(player.id) ?? 0,
      personalCap: activeState.perGhostCap,
      activeTasks,
      activeStationIds: activeTasks.map((t) => t.stationId),
      cooldownReadyAt: lastDoneAt > 0 ? lastDoneAt + GHOST_TASK_COOLDOWN_MS : 0
    }
  };
}
function getNextBotGhostTask(room, botId, now) {
  const state = ensureGhostEvidenceState(room);
  if (!state) return null;
  const tasks = ensureGhostTasksAssigned(room, botId, now);
  if (tasks.length === 0) return null;
  const task = tasks[0];
  const spec = GHOST_STATION_BY_ID[task.stationId];
  const lastDoneAt = state.lastCompletedAtByPlayer.get(botId) ?? 0;
  return {
    task,
    waypointId: spec.waypointId,
    cooldownReadyAt: lastDoneAt > 0 ? lastDoneAt + GHOST_TASK_COOLDOWN_MS : 0
  };
}
function serializeGhostEvidenceState(room) {
  const state = room.ghostEvidence;
  if (!state || room.phase === "LOBBY") return void 0;
  const tasksByPlayer = {};
  for (const [pid, list] of state.tasksByPlayer.entries()) {
    tasksByPlayer[pid] = list.map((t) => ({
      ...t,
      challenge: {
        ...t.challenge,
        tokens: [...t.challenge.tokens],
        pattern: [...t.challenge.pattern]
      },
      solution: [...t.solution]
    }));
  }
  return {
    matchId: state.matchId,
    initialPlayerCount: state.initialPlayerCount,
    milestoneUnitSize: state.milestoneUnitSize,
    maxUnits: state.maxUnits,
    perGhostCap: state.perGhostCap,
    completedUnits: state.completedUnits,
    unlockedClues: state.unlockedClues.map((c) => ({ ...c })),
    tasksByPlayer,
    completedTaskIds: Array.from(state.completedTaskIds),
    completedCountByPlayer: Object.fromEntries(state.completedCountByPlayer.entries()),
    lastCompletedAtByPlayer: Object.fromEntries(state.lastCompletedAtByPlayer.entries()),
    processedIdempotencyKeys: Array.from(state.processedIdempotencyKeys).slice(-250),
    nextTaskOrdinalByPlayer: Object.fromEntries(state.nextTaskOrdinalByPlayer.entries()),
    ledgerFacts: {
      ...state.ledgerFacts,
      peacefulNightNumbers: [...state.ledgerFacts.peacefulNightNumbers]
    }
  };
}
function hydrateGhostEvidenceState(raw) {
  if (!raw || typeof raw !== "object" || typeof raw.matchId !== "string") return null;
  const quota = computeEvidenceQuota(
    typeof raw.initialPlayerCount === "number" ? raw.initialPlayerCount : 6
  );
  const tasksByPlayer = /* @__PURE__ */ new Map();
  if (raw.tasksByPlayer && typeof raw.tasksByPlayer === "object") {
    for (const [pid, list] of Object.entries(raw.tasksByPlayer)) {
      if (!Array.isArray(list)) continue;
      tasksByPlayer.set(
        pid,
        list.filter((t) => t && typeof t.taskId === "string" && typeof t.stationId === "string").map((t) => ({
          ...t,
          challenge: {
            ...t.challenge,
            tokens: Array.isArray(t.challenge?.tokens) ? t.challenge.tokens.map(String) : [],
            pattern: Array.isArray(t.challenge?.pattern) ? t.challenge.pattern.map(Number) : []
          },
          solution: Array.isArray(t.solution) ? t.solution.map(Number) : []
        }))
      );
    }
  }
  return {
    matchId: raw.matchId,
    initialPlayerCount: typeof raw.initialPlayerCount === "number" ? Math.max(6, Math.min(20, raw.initialPlayerCount)) : 6,
    milestoneUnitSize: typeof raw.milestoneUnitSize === "number" && raw.milestoneUnitSize >= 4 ? raw.milestoneUnitSize : quota.milestoneUnitSize,
    maxUnits: typeof raw.maxUnits === "number" && raw.maxUnits >= 12 ? raw.maxUnits : quota.maxUnits,
    perGhostCap: typeof raw.perGhostCap === "number" && raw.perGhostCap >= 4 ? raw.perGhostCap : quota.perGhostCap,
    completedUnits: typeof raw.completedUnits === "number" ? Math.max(0, raw.completedUnits) : 0,
    unlockedClues: Array.isArray(raw.unlockedClues) ? raw.unlockedClues.map((c) => ({ ...c })) : [],
    tasksByPlayer,
    completedTaskIds: new Set(Array.isArray(raw.completedTaskIds) ? raw.completedTaskIds.map(String) : []),
    completedCountByPlayer: new Map(
      Object.entries(raw.completedCountByPlayer ?? {}).map(([k, v]) => [k, Number(v) || 0])
    ),
    lastCompletedAtByPlayer: new Map(
      Object.entries(raw.lastCompletedAtByPlayer ?? {}).map(([k, v]) => [k, Number(v) || 0])
    ),
    processedIdempotencyKeys: new Set(
      Array.isArray(raw.processedIdempotencyKeys) ? raw.processedIdempotencyKeys.map(String) : []
    ),
    nextTaskOrdinalByPlayer: new Map(
      Object.entries(raw.nextTaskOrdinalByPlayer ?? {}).map(([k, v]) => [k, Number(v) || 0])
    ),
    ledgerFacts: {
      anySaveOccurred: Boolean(raw.ledgerFacts?.anySaveOccurred),
      anySilenceOccurred: Boolean(raw.ledgerFacts?.anySilenceOccurred),
      anyDeceptionOccurred: Boolean(raw.ledgerFacts?.anyDeceptionOccurred),
      anyMultiStrikeNight: Boolean(raw.ledgerFacts?.anyMultiStrikeNight),
      peacefulNightNumbers: Array.isArray(raw.ledgerFacts?.peacefulNightNumbers) ? raw.ledgerFacts.peacefulNightNumbers.map(Number).filter(Number.isFinite) : []
    }
  };
}
var ghostTaskPayloadSchema = z.object({
  taskId: z.string().min(1).max(128),
  answer: z.array(z.number().int().min(0).max(10)).min(1).max(8),
  idempotencyKey: z.string().max(128).optional()
});
function processGhostTaskWsSubmission(params) {
  const { client, rawMessage, limiter, resolveRoomAndPlayer, submitGhostTask } = params;
  if (!client || client.isDisplayMode || !client.playerId || !client.roomId) {
    return {
      type: "ghost:task_result",
      ok: false,
      status: 401,
      error: "Unauthorized ghost task submission."
    };
  }
  const rateResult = limiter.check(buildGhostTaskRateLimitKey(client.roomId, client.playerId));
  if (!rateResult.allowed) {
    return {
      type: "ghost:task_result",
      ok: false,
      status: 429,
      error: GHOST_TASK_RATE_LIMIT_MESSAGE,
      retryAfterSec: rateResult.retryAfterSec
    };
  }
  const parsed = ghostTaskPayloadSchema.safeParse(rawMessage);
  if (!parsed.success) {
    return {
      type: "ghost:task_result",
      ok: false,
      status: 400,
      error: "Invalid ghost task payload."
    };
  }
  const resolved = resolveRoomAndPlayer(client.roomId, client.playerId);
  if (!resolved || resolved.room.settings.gameMode !== "3d") {
    return {
      type: "ghost:task_result",
      ok: false,
      status: 404,
      error: "Ghost tasks unavailable."
    };
  }
  const result = submitGhostTask(resolved.room, resolved.player, parsed.data);
  if (!result.ok) {
    return {
      type: "ghost:task_result",
      ok: false,
      status: result.status,
      error: result.error
    };
  }
  return {
    type: "ghost:task_result",
    ok: true,
    alreadyProcessed: result.alreadyProcessed,
    clueUnlocked: result.clueUnlocked
  };
}

// server/bots/botObservation.ts
function buildBotObservation(state) {
  if (!state || state.isDisplayMode || !state.self) {
    return null;
  }
  const players = [];
  if (Array.isArray(state.players)) {
    for (const p of state.players) {
      if (!p || typeof p.id !== "string") continue;
      const entry = {
        id: String(p.id),
        seatIndex: Number(p.seatIndex),
        isAlive: Boolean(p.isAlive)
      };
      if (p.eliminationReason !== void 0) {
        entry.eliminationReason = p.eliminationReason;
      }
      if (p.revealedRole !== void 0) {
        entry.revealedRole = p.revealedRole;
      }
      if (p.revealedFaction !== void 0) {
        entry.revealedFaction = p.revealedFaction;
      }
      players.push(Object.freeze(entry));
    }
  }
  let privateRole = null;
  if (state.privateRole) {
    const srcRole = state.privateRole;
    const builtRole = {
      roleId: srcRole.roleId,
      faction: srcRole.faction,
      silencedThisNight: Boolean(srcRole.silencedThisNight)
    };
    if (typeof srcRole.usesRemaining === "number") {
      builtRole.usesRemaining = srcRole.usesRemaining;
    }
    if (typeof srcRole.cooldownRemainingNights === "number") {
      builtRole.cooldownRemainingNights = srcRole.cooldownRemainingNights;
    }
    if (typeof srcRole.lastProtectedTargetId === "string") {
      builtRole.lastProtectedTargetId = srcRole.lastProtectedTargetId;
    }
    if (typeof srcRole.promotedToAssassin === "boolean") {
      builtRole.promotedToAssassin = srcRole.promotedToAssassin;
    }
    if (typeof srcRole.executionerTargetId === "string") {
      builtRole.executionerTargetId = srcRole.executionerTargetId;
    }
    if (Array.isArray(srcRole.executionerTargets)) {
      builtRole.executionerTargetIds = Object.freeze(
        srcRole.executionerTargets.map((t) => String(t.playerId))
      );
    }
    if (Array.isArray(srcRole.executionerCompletedTargetIds)) {
      builtRole.executionerCompletedTargetIds = Object.freeze(
        srcRole.executionerCompletedTargetIds.map(String)
      );
    }
    if (typeof srcRole.executionerQuota === "number") {
      builtRole.executionerQuota = srcRole.executionerQuota;
    }
    if (srcRole.instinctCard) {
      builtRole.instinctCardId = srcRole.instinctCard.id;
      builtRole.instinctCardUsed = Boolean(srcRole.instinctCard.used);
    }
    if (srcRole.faction === "imposter" && Array.isArray(srcRole.fellowImposters)) {
      const fellows = [];
      for (const f of srcRole.fellowImposters) {
        if (!f || typeof f.id !== "string") continue;
        fellows.push(
          Object.freeze({
            id: String(f.id),
            isAlive: Boolean(f.isAlive)
          })
        );
      }
      builtRole.fellowImposters = Object.freeze(fellows);
    }
    privateRole = Object.freeze(builtRole);
  }
  let activePrompt = null;
  if (state.activePrompt) {
    const srcPrompt = state.activePrompt;
    const eligibleTargetIds = [];
    if (Array.isArray(srcPrompt.eligibleTargets)) {
      for (const t of srcPrompt.eligibleTargets) {
        if (t && typeof t.id === "string") {
          eligibleTargetIds.push(String(t.id));
        }
      }
    }
    const builtPrompt = {
      promptId: String(srcPrompt.promptId),
      nightNumber: Number(srcPrompt.nightNumber),
      actionType: srcPrompt.actionType,
      deadlineAt: typeof srcPrompt.deadlineAt === "number" ? srcPrompt.deadlineAt : null,
      eligibleTargetIds: Object.freeze(eligibleTargetIds),
      requiresTarget: Boolean(srcPrompt.requiresTarget),
      allowsSkip: Boolean(srcPrompt.allowsSkip),
      allowMessage: Boolean(srcPrompt.allowMessage),
      submitted: Boolean(srcPrompt.submitted)
    };
    if (srcPrompt.roleId !== void 0) {
      builtPrompt.roleId = srcPrompt.roleId;
    }
    if (srcPrompt.instinctCardId !== void 0) {
      builtPrompt.instinctCardId = srcPrompt.instinctCardId;
    }
    activePrompt = Object.freeze(builtPrompt);
  }
  const privateEvents = [];
  if (Array.isArray(state.privateEvents)) {
    for (const ev of state.privateEvents) {
      if (!ev || typeof ev.id !== "string") continue;
      privateEvents.push(
        Object.freeze({
          id: String(ev.id),
          type: ev.type,
          message: String(ev.message),
          nightNumber: Number(ev.nightNumber)
        })
      );
    }
  }
  let voteStatus = null;
  if (state.voteStatus) {
    voteStatus = Object.freeze({
      votingOpen: Boolean(state.voteStatus.votingOpen),
      hasVoted: Boolean(state.voteStatus.hasVoted),
      myVoteTargetId: typeof state.voteStatus.myVoteTargetId === "string" ? state.voteStatus.myVoteTargetId : null,
      votesCastCount: Number(state.voteStatus.votesCastCount),
      eligibleVotersCount: Number(state.voteStatus.eligibleVotersCount),
      voteWeight: Number(state.voteStatus.voteWeight)
    });
  }
  return Object.freeze({
    phase: state.phase,
    dayNumber: Number(state.dayNumber),
    serverTime: Number(state.serverTime),
    phaseDeadlineAt: typeof state.phaseDeadlineAt === "number" ? state.phaseDeadlineAt : null,
    isPaused: Boolean(state.pause?.isPaused),
    selfId: String(state.self.id),
    selfIsAlive: Boolean(state.self.isAlive),
    players: Object.freeze(players),
    privateRole,
    activePrompt,
    privateEvents: Object.freeze(privateEvents),
    voteStatus
  });
}

// server/bots/botEngine.ts
var ANONYMOUS_TIP_TEMPLATES = Object.freeze([
  "Suspicious movement spotted after midnight.",
  "A quiet presence lingered near the hall.",
  "Keep an eye on unusual tonight activity."
]);
var PROTECTIVE_OR_INFO_ROLES = /* @__PURE__ */ new Set([
  "doctor",
  "bodyguard",
  "detective",
  "sheriff",
  "tracker",
  "psychic"
]);
var OFFENSIVE_OR_DISRUPTION_ROLES = /* @__PURE__ */ new Set([
  "assassin",
  "manipulator",
  "silencer",
  "accomplice"
]);
function nextRng(state) {
  const nextState = state + 1831565813 | 0;
  let t = nextState;
  t = Math.imul(t ^ t >>> 15, t | 1);
  t ^= t + Math.imul(t ^ t >>> 7, t | 61);
  const value = ((t ^ t >>> 14) >>> 0) / 4294967296;
  return { value, nextState };
}
function drawIndex(state, length) {
  if (length <= 1) {
    const step2 = nextRng(state);
    return { index: 0, nextState: step2.nextState };
  }
  const step = nextRng(state);
  return {
    index: Math.floor(step.value * length) % length,
    nextState: step.nextState
  };
}
function getKnownImposterIds(observation) {
  const ids = /* @__PURE__ */ new Set();
  if (observation.privateRole?.faction === "imposter") {
    ids.add(observation.selfId);
    for (const fellow of observation.privateRole.fellowImposters ?? []) {
      ids.add(fellow.id);
    }
  }
  return ids;
}
function pickTargetAvoiding(candidates, avoidIds, rngState) {
  if (candidates.length === 0) {
    return { targetId: null, nextRngState: rngState };
  }
  const preferred = candidates.filter((id) => !avoidIds.has(id));
  const pool = preferred.length > 0 ? preferred : candidates;
  const pick = drawIndex(rngState, pool.length);
  return { targetId: pool[pick.index] ?? null, nextRngState: pick.nextState };
}
function pickWeightedTarget(candidates, avoidIds, scoreFn, difficulty, rngState) {
  if (candidates.length === 0) {
    return { targetId: null, nextRngState: rngState };
  }
  const preferred = candidates.filter((id) => !avoidIds.has(id));
  const pool = preferred.length > 0 ? preferred : candidates;
  if (difficulty === "EASY" || pool.length === 1) {
    const pick = drawIndex(rngState, pool.length);
    return { targetId: pool[pick.index] ?? null, nextRngState: pick.nextState };
  }
  const scored = pool.map((id) => ({ id, score: scoreFn(id) }));
  scored.sort((a, b) => b.score - a.score);
  const topScore = scored[0].score;
  const minScore = scored[scored.length - 1].score;
  if (topScore <= 0 && minScore >= 0) {
    const pick = drawIndex(rngState, pool.length);
    return { targetId: pool[pick.index] ?? null, nextRngState: pick.nextState };
  }
  if (difficulty === "HARD") {
    const topBand = scored.filter((s) => s.score >= topScore - 0.15);
    const pick = drawIndex(rngState, topBand.length);
    return { targetId: topBand[pick.index]?.id ?? scored[0].id, nextRngState: pick.nextState };
  }
  const shifted = scored.map((s) => Math.max(0.25, s.score - minScore + 0.5));
  const total = shifted.reduce((sum, w) => sum + w, 0);
  const roll = nextRng(rngState);
  let acc = roll.value * total;
  for (let i = 0; i < scored.length; i++) {
    acc -= shifted[i];
    if (acc <= 0) {
      return { targetId: scored[i].id, nextRngState: roll.nextState };
    }
  }
  return { targetId: scored[0].id, nextRngState: roll.nextState };
}
function pickAnonymousTip(rngState) {
  const pick = drawIndex(rngState, ANONYMOUS_TIP_TEMPLATES.length);
  return {
    message: ANONYMOUS_TIP_TEMPLATES[pick.index] ?? ANONYMOUS_TIP_TEMPLATES[0],
    nextRngState: pick.nextState
  };
}
function decideInstinctCard(observation, profile, rngState) {
  const prompt = observation.activePrompt;
  if (!prompt || prompt.actionType !== "instinct_card" || !prompt.instinctCardId) {
    return { decision: { kind: "none" }, nextRngState: rngState };
  }
  const cardId = prompt.instinctCardId;
  const targets = prompt.eligibleTargetIds;
  const skipRoll = nextRng(rngState);
  let state = skipRoll.nextState;
  let skipChance = 0.25;
  if (profile === "defensive") {
    skipChance = cardId === "self_defense" || cardId === "last_witness" ? 0 : cardId === "observation" ? 0.1 : 0.45;
  } else if (profile === "aggressive") {
    skipChance = 0;
  }
  if (prompt.allowsSkip && skipRoll.value < skipChance) {
    return {
      decision: {
        kind: "night_action",
        payload: {
          promptId: prompt.promptId,
          targetId: null,
          skip: true
        }
      },
      nextRngState: state
    };
  }
  if (!prompt.requiresTarget) {
    return {
      decision: {
        kind: "night_action",
        payload: {
          promptId: prompt.promptId,
          targetId: null,
          skip: false
        }
      },
      nextRngState: state
    };
  }
  if (targets.length === 0) {
    if (prompt.allowsSkip) {
      return {
        decision: {
          kind: "night_action",
          payload: {
            promptId: prompt.promptId,
            targetId: null,
            skip: true
          }
        },
        nextRngState: state
      };
    }
    return { decision: { kind: "none" }, nextRngState: state };
  }
  const avoid = getKnownImposterIds(observation);
  const chosen = pickTargetAvoiding(targets, avoid, state);
  state = chosen.nextRngState;
  if (!chosen.targetId) {
    return { decision: { kind: "none" }, nextRngState: state };
  }
  let message;
  if (prompt.allowMessage && cardId === "anonymous_tip") {
    const tip = pickAnonymousTip(state);
    message = tip.message;
    state = tip.nextRngState;
  }
  return {
    decision: {
      kind: "night_action",
      payload: {
        promptId: prompt.promptId,
        targetId: chosen.targetId,
        skip: false,
        ...message ? { message } : {}
      }
    },
    nextRngState: state
  };
}
function decideRoleAbility(observation, profile, rngState, context) {
  const prompt = observation.activePrompt;
  if (!prompt || prompt.actionType !== "role_ability") {
    return { decision: { kind: "none" }, nextRngState: rngState };
  }
  const roleId = prompt.roleId ?? observation.privateRole?.roleId;
  const targets = prompt.eligibleTargetIds;
  if (roleId === "assassin" && prompt.nightNumber === 1 && prompt.allowsSkip) {
    return {
      decision: {
        kind: "night_action",
        payload: {
          promptId: prompt.promptId,
          targetId: null,
          skip: true
        }
      },
      nextRngState: rngState
    };
  }
  const skipRoll = nextRng(rngState);
  let state = skipRoll.nextState;
  let skipChance = 0.15;
  if (profile === "defensive") {
    if (roleId && PROTECTIVE_OR_INFO_ROLES.has(roleId)) {
      skipChance = 0;
    } else if (roleId && OFFENSIVE_OR_DISRUPTION_ROLES.has(roleId)) {
      skipChance = 0.15;
    } else {
      skipChance = 0.25;
    }
  } else if (profile === "aggressive") {
    skipChance = 0;
  }
  if (prompt.allowsSkip && (skipRoll.value < skipChance || prompt.requiresTarget && targets.length === 0)) {
    return {
      decision: {
        kind: "night_action",
        payload: {
          promptId: prompt.promptId,
          targetId: null,
          skip: true
        }
      },
      nextRngState: state
    };
  }
  if (!prompt.requiresTarget) {
    return {
      decision: {
        kind: "night_action",
        payload: {
          promptId: prompt.promptId,
          targetId: null,
          skip: false
        }
      },
      nextRngState: state
    };
  }
  const avoid = /* @__PURE__ */ new Set();
  const knownImposters = getKnownImposterIds(observation);
  if (roleId && OFFENSIVE_OR_DISRUPTION_ROLES.has(roleId)) {
    for (const id of knownImposters) avoid.add(id);
  }
  if (observation.privateRole?.lastProtectedTargetId) {
    avoid.add(observation.privateRole.lastProtectedTargetId);
  }
  if (profile === "defensive" && roleId === "doctor" && targets.includes(observation.selfId) && observation.privateRole?.lastProtectedTargetId !== observation.selfId) {
    const selfRoll = nextRng(state);
    state = selfRoll.nextState;
    if (selfRoll.value < 0.35) {
      return {
        decision: {
          kind: "night_action",
          payload: {
            promptId: prompt.promptId,
            targetId: observation.selfId,
            skip: false
          }
        },
        nextRngState: state
      };
    }
  }
  if (profile === "aggressive" && observation.privateRole?.executionerTargetId && targets.includes(observation.privateRole.executionerTargetId)) {
    return {
      decision: {
        kind: "night_action",
        payload: {
          promptId: prompt.promptId,
          targetId: observation.privateRole.executionerTargetId,
          skip: false
        }
      },
      nextRngState: state
    };
  }
  const difficulty = context?.difficulty ?? "NORMAL";
  const ownSuspects = new Set(context?.ownSuspectIds ?? []);
  const ownCleared = new Set(context?.ownClearedIds ?? []);
  const suspicion = context?.suspicionByPlayerId ?? {};
  let chosen;
  if (roleId === "detective" || roleId === "sheriff" || roleId === "tracker") {
    const avoidChecked = new Set(avoid);
    if (difficulty !== "EASY") {
      for (const id of ownCleared) avoidChecked.add(id);
      for (const id of ownSuspects) avoidChecked.add(id);
    }
    chosen = pickWeightedTarget(
      targets,
      avoidChecked,
      (id) => (suspicion[id] ?? 0) * 0.8 + (ownCleared.has(id) ? -2 : 0),
      difficulty,
      state
    );
  } else if (roleId === "doctor" || roleId === "bodyguard") {
    chosen = pickWeightedTarget(
      targets,
      avoid,
      (id) => (ownCleared.has(id) ? 2.5 : 0) - Math.max(0, suspicion[id] ?? 0) * 0.4,
      difficulty,
      state
    );
  } else if (roleId && OFFENSIVE_OR_DISRUPTION_ROLES.has(roleId)) {
    chosen = pickWeightedTarget(
      targets,
      avoid,
      (id) => Math.max(0, suspicion[id] ?? 0) * 0.35 + (ownCleared.has(id) ? 0.5 : 0),
      difficulty,
      state
    );
  } else {
    chosen = pickTargetAvoiding(targets, avoid, state);
  }
  state = chosen.nextRngState;
  if (!chosen.targetId) {
    if (prompt.allowsSkip) {
      return {
        decision: {
          kind: "night_action",
          payload: {
            promptId: prompt.promptId,
            targetId: null,
            skip: true
          }
        },
        nextRngState: state
      };
    }
    return { decision: { kind: "none" }, nextRngState: state };
  }
  return {
    decision: {
      kind: "night_action",
      payload: {
        promptId: prompt.promptId,
        targetId: chosen.targetId,
        skip: false
      }
    },
    nextRngState: state
  };
}
function decideVote(observation, profile, rngState, context) {
  if (!observation.voteStatus?.votingOpen || observation.voteStatus.hasVoted) {
    return { decision: { kind: "none" }, nextRngState: rngState };
  }
  const eligible = observation.players.filter((p) => p.isAlive && p.id !== observation.selfId).map((p) => p.id);
  const difficulty = context?.difficulty ?? "NORMAL";
  const personality = context?.personality;
  const suspicion = context?.suspicionByPlayerId ?? {};
  const ownSuspects = new Set(context?.ownSuspectIds ?? []);
  const ownCleared = new Set(context?.ownClearedIds ?? []);
  const abstainRoll = nextRng(rngState);
  let state = abstainRoll.nextState;
  let abstainChance = 1 / (eligible.length + 1);
  if (profile === "defensive") {
    abstainChance = observation.dayNumber <= 1 ? 0.55 : 0.3;
  } else if (profile === "aggressive") {
    abstainChance = 0.05;
  }
  if (personality === "QUIET") abstainChance = Math.min(0.6, abstainChance + 0.12);
  else if (personality === "FRIENDLY") abstainChance = Math.min(0.55, abstainChance + 0.08);
  else if (personality === "SUSPICIOUS" || personality === "MANIPULATIVE") {
    abstainChance = Math.max(0.03, abstainChance - 0.12);
  } else if (personality === "ANALYTICAL") {
    const hasStrongEvidence = eligible.some(
      (id) => ownSuspects.has(id) || (suspicion[id] ?? 0) >= 1.2
    );
    abstainChance = hasStrongEvidence ? 0.03 : Math.min(0.5, abstainChance + 0.1);
  }
  if (difficulty === "HARD" && eligible.some((id) => ownSuspects.has(id) || (suspicion[id] ?? 0) >= 1.5)) {
    abstainChance = Math.min(abstainChance, 0.05);
  } else if (difficulty === "EASY") {
    abstainChance = Math.min(0.65, abstainChance + 0.1);
  }
  if (eligible.length === 0 || abstainRoll.value < abstainChance) {
    return {
      decision: { kind: "vote", targetId: null },
      nextRngState: state
    };
  }
  const completedSet = new Set(observation.privateRole?.executionerCompletedTargetIds ?? []);
  const activeExecTargets = observation.privateRole?.executionerTargetIds && observation.privateRole.executionerTargetIds.length > 0 ? observation.privateRole.executionerTargetIds.filter(
    (id) => !completedSet.has(id) && eligible.includes(id)
  ) : observation.privateRole?.executionerTargetId && eligible.includes(observation.privateRole.executionerTargetId) ? [observation.privateRole.executionerTargetId] : [];
  if (activeExecTargets.length > 0 && (profile !== "random" || difficulty === "HARD")) {
    const execChance = difficulty === "EASY" ? 0.45 : difficulty === "NORMAL" ? 0.8 : 1;
    const execRoll = nextRng(state);
    state = execRoll.nextState;
    if (execRoll.value < execChance) {
      const execPick = drawIndex(state, activeExecTargets.length);
      return {
        decision: { kind: "vote", targetId: activeExecTargets[execPick.index] ?? activeExecTargets[0] },
        nextRngState: execPick.nextState
      };
    }
  }
  const avoid = getKnownImposterIds(observation);
  const isImposter = observation.privateRole?.faction === "imposter";
  if (!context) {
    const chosen2 = pickTargetAvoiding(eligible, avoid, state);
    return {
      decision: { kind: "vote", targetId: chosen2.targetId },
      nextRngState: chosen2.nextRngState
    };
  }
  const chosen = pickWeightedTarget(
    eligible,
    avoid,
    (id) => {
      if (isImposter) {
        return Math.max(0, suspicion[id] ?? 0) * 1.1;
      }
      let score = suspicion[id] ?? 0;
      if (ownSuspects.has(id)) score += difficulty === "HARD" ? 6 : 3;
      if (ownCleared.has(id)) score -= difficulty === "HARD" ? 6 : 2.5;
      return score;
    },
    difficulty,
    state
  );
  return {
    decision: { kind: "vote", targetId: chosen.targetId },
    nextRngState: chosen.nextRngState
  };
}
function decideBotAction(observation, profile, rngState, now, context) {
  if (!observation.selfIsAlive || observation.isPaused) {
    return { decision: { kind: "none" }, nextRngState: rngState };
  }
  if (observation.phase === "NIGHT_ACTIONS") {
    const prompt = observation.activePrompt;
    if (!prompt || prompt.submitted) {
      return { decision: { kind: "none" }, nextRngState: rngState };
    }
    if (prompt.deadlineAt !== null && now >= prompt.deadlineAt) {
      return { decision: { kind: "none" }, nextRngState: rngState };
    }
    if (prompt.actionType === "instinct_card") {
      return decideInstinctCard(observation, profile, rngState);
    }
    return decideRoleAbility(observation, profile, rngState, context);
  }
  if (observation.phase === "VOTING") {
    if (observation.phaseDeadlineAt !== null && now >= observation.phaseDeadlineAt) {
      return { decision: { kind: "none" }, nextRngState: rngState };
    }
    return decideVote(observation, profile, rngState, context);
  }
  return { decision: { kind: "none" }, nextRngState: rngState };
}
function drawBotThinkDelayMs(rngState, minMs, maxMs) {
  const step = nextRng(rngState);
  const span = Math.max(0, maxMs - minMs);
  return {
    delayMs: minMs + Math.floor(step.value * (span + 1)),
    nextRngState: step.nextState
  };
}

// server/bots/botSocialObservation.ts
var MAX_MESSAGES_PER_CHANNEL = 24;
var MAX_NARRATOR_HISTORY = 6;
var MAX_PRIVATE_EVENTS = 24;
var MAX_MESSAGE_BODY_LEN = 400;
function isValidChannel(value) {
  return value === "lobby" || value === "public" || value === "imposter" || value === "ghost";
}
function sanitizeChannelMessages(rawList, expectedChannel, botIds) {
  if (!Array.isArray(rawList) || rawList.length === 0) {
    return Object.freeze([]);
  }
  const sliced = rawList.slice(-MAX_MESSAGES_PER_CHANNEL);
  const out = [];
  for (const item of sliced) {
    if (!item || typeof item !== "object") continue;
    const msg = item;
    if (typeof msg.id !== "string" || typeof msg.senderId !== "string" || typeof msg.body !== "string") {
      continue;
    }
    if (msg.channel !== expectedChannel) continue;
    const trimmed = msg.body.trim().slice(0, MAX_MESSAGE_BODY_LEN);
    if (!trimmed) continue;
    out.push(
      Object.freeze({
        id: String(msg.id),
        channel: expectedChannel,
        senderId: String(msg.senderId),
        senderName: typeof msg.senderName === "string" ? msg.senderName.slice(0, 48) : "Guest",
        isSenderBot: botIds.has(String(msg.senderId)),
        isSystem: Boolean(msg.isSystem),
        body: trimmed,
        timestamp: typeof msg.timestamp === "number" && Number.isFinite(msg.timestamp) ? msg.timestamp : 0
      })
    );
  }
  return Object.freeze(out);
}
function buildBotSocialObservation(input) {
  const state = input?.state;
  if (!state || state.isDisplayMode || !state.self || typeof state.self.id !== "string") {
    return null;
  }
  const players = [];
  const botIds = /* @__PURE__ */ new Set();
  if (Array.isArray(state.players)) {
    for (const p of state.players) {
      if (!p || typeof p.id !== "string") continue;
      const isBot = Boolean(p.isBot);
      if (isBot) botIds.add(String(p.id));
      const entry = {
        id: String(p.id),
        name: typeof p.name === "string" ? p.name.slice(0, 48) : "Guest",
        seatIndex: Number(p.seatIndex),
        isAlive: Boolean(p.isAlive),
        isBot
      };
      if (p.eliminationReason !== void 0) {
        entry.eliminationReason = p.eliminationReason;
      }
      if (typeof p.eliminatedDay === "number") {
        entry.eliminatedDay = p.eliminatedDay;
      }
      if (p.revealedRole !== void 0) {
        entry.revealedRole = p.revealedRole;
      }
      if (p.revealedFaction !== void 0) {
        entry.revealedFaction = p.revealedFaction;
      }
      players.push(Object.freeze(entry));
    }
  }
  const selfId = String(state.self.id);
  const selfName = typeof state.self.name === "string" ? state.self.name.slice(0, 48) : "Guest";
  const selfIsAlive = Boolean(state.self.isAlive);
  const selfIsBot = Boolean(state.self.isBot) || botIds.has(selfId);
  let privateRole = null;
  if (state.privateRole && typeof state.privateRole === "object") {
    const srcRole = state.privateRole;
    const builtRole = {
      roleId: srcRole.roleId,
      faction: srcRole.faction,
      silencedThisNight: Boolean(srcRole.silencedThisNight)
    };
    if (typeof srcRole.usesRemaining === "number") {
      builtRole.usesRemaining = srcRole.usesRemaining;
    }
    if (typeof srcRole.cooldownRemainingNights === "number") {
      builtRole.cooldownRemainingNights = srcRole.cooldownRemainingNights;
    }
    if (typeof srcRole.lastProtectedTargetId === "string") {
      builtRole.lastProtectedTargetId = srcRole.lastProtectedTargetId;
    }
    if (typeof srcRole.promotedToAssassin === "boolean") {
      builtRole.promotedToAssassin = srcRole.promotedToAssassin;
    }
    if (typeof srcRole.executionerTargetId === "string") {
      builtRole.executionerTargetId = srcRole.executionerTargetId;
    }
    if (typeof srcRole.executionerTargetName === "string") {
      builtRole.executionerTargetName = srcRole.executionerTargetName.slice(0, 48);
    }
    if (Array.isArray(srcRole.executionerTargets)) {
      builtRole.executionerTargetIds = Object.freeze(
        srcRole.executionerTargets.filter((t) => t && typeof t.playerId === "string").map((t) => String(t.playerId))
      );
    }
    if (Array.isArray(srcRole.executionerCompletedTargetIds)) {
      builtRole.executionerCompletedTargetIds = Object.freeze(
        srcRole.executionerCompletedTargetIds.map(String)
      );
    }
    if (typeof srcRole.executionerQuota === "number") {
      builtRole.executionerQuota = srcRole.executionerQuota;
    }
    if (srcRole.instinctCard && typeof srcRole.instinctCard === "object") {
      builtRole.instinctCardId = srcRole.instinctCard.id;
      builtRole.instinctCardUsed = Boolean(srcRole.instinctCard.used);
    }
    if (srcRole.faction === "imposter" && Array.isArray(srcRole.fellowImposters)) {
      const fellows = [];
      for (const f of srcRole.fellowImposters) {
        if (!f || typeof f.id !== "string") continue;
        fellows.push(
          Object.freeze({
            id: String(f.id),
            name: typeof f.name === "string" ? f.name.slice(0, 48) : "Ally",
            isAlive: Boolean(f.isAlive)
          })
        );
      }
      builtRole.fellowImposters = Object.freeze(fellows);
    }
    privateRole = Object.freeze(builtRole);
  }
  const isImposterFaction = privateRole?.faction === "imposter";
  const rawRead = Array.isArray(state.allowedChatChannels) ? state.allowedChatChannels : [];
  const allowedReadSet = /* @__PURE__ */ new Set();
  for (const ch of rawRead) {
    if (!isValidChannel(ch)) continue;
    if (ch === "imposter" && !isImposterFaction) continue;
    if (ch === "ghost" && selfIsAlive) continue;
    allowedReadSet.add(ch);
  }
  const allowedReadChannels = Object.freeze(Array.from(allowedReadSet));
  const rawWrite = Array.isArray(input.allowedWriteChannels) ? input.allowedWriteChannels : [];
  const allowedWriteSet = /* @__PURE__ */ new Set();
  for (const ch of rawWrite) {
    if (!isValidChannel(ch)) continue;
    if (ch === "imposter" && (!isImposterFaction || !selfIsAlive || !state.settings?.imposterChatEnabled)) {
      continue;
    }
    if (ch === "ghost" && selfIsAlive) continue;
    if (state.pause?.isPaused) continue;
    allowedWriteSet.add(ch);
  }
  const allowedWriteChannels = Object.freeze(Array.from(allowedWriteSet));
  const chatSrc = state.chat && typeof state.chat === "object" ? state.chat : void 0;
  const lobbyMessages = allowedReadSet.has("lobby") ? sanitizeChannelMessages(chatSrc?.lobby, "lobby", botIds) : Object.freeze([]);
  const publicMessages = allowedReadSet.has("public") ? sanitizeChannelMessages(chatSrc?.public, "public", botIds) : Object.freeze([]);
  const imposterMessages = allowedReadSet.has("imposter") && isImposterFaction ? sanitizeChannelMessages(chatSrc?.imposter, "imposter", botIds) : Object.freeze([]);
  const ghostMessages = allowedReadSet.has("ghost") && !selfIsAlive ? sanitizeChannelMessages(chatSrc?.ghost, "ghost", botIds) : Object.freeze([]);
  const privateEvents = [];
  if (Array.isArray(state.privateEvents)) {
    for (const ev of state.privateEvents.slice(-MAX_PRIVATE_EVENTS)) {
      if (!ev || typeof ev.id !== "string") continue;
      privateEvents.push(
        Object.freeze({
          id: String(ev.id),
          type: ev.type,
          message: String(ev.message ?? "").slice(0, 300),
          nightNumber: Number(ev.nightNumber ?? 0)
        })
      );
    }
  }
  const narratorRecent = [];
  if (Array.isArray(state.narratorHistory)) {
    for (const nar of state.narratorHistory.slice(-MAX_NARRATOR_HISTORY)) {
      if (!nar || typeof nar.id !== "string") continue;
      const lines = Array.isArray(nar.lines) ? nar.lines.filter((l) => typeof l === "string").join(" ") : "";
      narratorRecent.push(
        Object.freeze({
          id: String(nar.id),
          type: typeof nar.type === "string" ? nar.type : "system",
          title: typeof nar.title === "string" ? nar.title.slice(0, 80) : "",
          text: lines.slice(0, 320),
          dayNumber: Number(nar.dayNumber ?? 0),
          phase: nar.phase,
          timestamp: typeof nar.timestamp === "number" && Number.isFinite(nar.timestamp) ? nar.timestamp : 0
        })
      );
    }
  }
  let lastVoteSummary = null;
  if (state.phase !== "VOTING" && state.voteStatus?.tallySummary) {
    const src = state.voteStatus.tallySummary;
    const candidateResults = [];
    if (Array.isArray(src.candidateResults)) {
      for (const c of src.candidateResults) {
        if (!c || typeof c.playerId !== "string") continue;
        candidateResults.push(
          Object.freeze({
            playerId: String(c.playerId),
            playerName: typeof c.playerName === "string" ? c.playerName.slice(0, 48) : "Guest",
            votes: Number(c.votes ?? 0),
            isEliminated: Boolean(c.isEliminated)
          })
        );
      }
    }
    const builtSummary = {
      eliminatedPlayerId: typeof src.eliminatedPlayerId === "string" ? src.eliminatedPlayerId : null,
      eliminatedPlayerName: typeof src.eliminatedPlayerName === "string" ? src.eliminatedPlayerName.slice(0, 48) : null,
      wasTie: Boolean(src.wasTie),
      totalVotes: Number(src.totalVotes ?? 0),
      abstainCount: Number(src.abstainCount ?? 0),
      candidateResults: Object.freeze(candidateResults)
    };
    if (typeof src.dayNumber === "number") {
      builtSummary.dayNumber = src.dayNumber;
    }
    if (src.revealedFaction !== void 0) {
      builtSummary.revealedFaction = src.revealedFaction;
    }
    lastVoteSummary = Object.freeze(builtSummary);
  }
  const winningFaction = state.phase === "GAME_OVER" && state.victory ? state.victory.winningFaction : null;
  return Object.freeze({
    phase: state.phase,
    dayNumber: Number(state.dayNumber),
    serverTime: Number(state.serverTime),
    phaseDeadlineAt: typeof state.phaseDeadlineAt === "number" ? state.phaseDeadlineAt : null,
    isPaused: Boolean(state.pause?.isPaused),
    imposterChatEnabled: Boolean(state.settings?.imposterChatEnabled),
    selfId,
    selfName,
    selfIsAlive,
    selfIsBot,
    difficulty: normalizeBotDifficulty(input.botConfig?.difficulty),
    personality: normalizeBotPersonality(input.botConfig?.personality),
    language: normalizeBotLanguage(input.botConfig?.language),
    players: Object.freeze(players),
    privateRole,
    privateEvents: Object.freeze(privateEvents),
    allowedReadChannels,
    allowedWriteChannels,
    lobbyMessages,
    publicMessages,
    imposterMessages,
    ghostMessages,
    narratorRecent,
    lastVoteSummary,
    winningFaction
  });
}

// server/bots/botConversationEngine.ts
var PERSONALITY_BEHAVIOR_TABLE = Object.freeze({
  QUIET: Object.freeze({
    speakChance: 0.34,
    initiateChance: 0.16,
    replyToHumanChance: 0.55,
    replyToBotChance: 0.18,
    maxMessagesPerPhase: 1,
    minCooldownMs: 14e3,
    minDelayMs: 4500,
    maxDelayMs: 9e3,
    accuseBias: 0.18,
    defendBias: 0.55,
    questionBias: 0.35,
    agreeBias: 0.35,
    votingSpeakChance: 0.12,
    lobbyGreetChance: 0.45,
    imposterSpeakChance: 0.35,
    ghostSpeakChance: 0.25,
    concise: true
  }),
  TALKATIVE: Object.freeze({
    speakChance: 0.88,
    initiateChance: 0.78,
    replyToHumanChance: 0.9,
    replyToBotChance: 0.58,
    maxMessagesPerPhase: 3,
    minCooldownMs: 6500,
    minDelayMs: 1800,
    maxDelayMs: 4800,
    accuseBias: 0.42,
    defendBias: 0.65,
    questionBias: 0.55,
    agreeBias: 0.6,
    votingSpeakChance: 0.52,
    lobbyGreetChance: 0.92,
    imposterSpeakChance: 0.78,
    ghostSpeakChance: 0.72,
    concise: false
  }),
  SUSPICIOUS: Object.freeze({
    speakChance: 0.74,
    initiateChance: 0.64,
    replyToHumanChance: 0.82,
    replyToBotChance: 0.45,
    maxMessagesPerPhase: 2,
    minCooldownMs: 8500,
    minDelayMs: 2400,
    maxDelayMs: 6e3,
    accuseBias: 0.78,
    defendBias: 0.6,
    questionBias: 0.86,
    agreeBias: 0.2,
    votingSpeakChance: 0.4,
    lobbyGreetChance: 0.62,
    imposterSpeakChance: 0.64,
    ghostSpeakChance: 0.5,
    concise: false
  }),
  DEFENSIVE: Object.freeze({
    speakChance: 0.64,
    initiateChance: 0.35,
    replyToHumanChance: 0.85,
    replyToBotChance: 0.42,
    maxMessagesPerPhase: 2,
    minCooldownMs: 9e3,
    minDelayMs: 2500,
    maxDelayMs: 6200,
    accuseBias: 0.32,
    defendBias: 0.95,
    questionBias: 0.45,
    agreeBias: 0.38,
    votingSpeakChance: 0.34,
    lobbyGreetChance: 0.65,
    imposterSpeakChance: 0.55,
    ghostSpeakChance: 0.45,
    concise: false
  }),
  ANALYTICAL: Object.freeze({
    speakChance: 0.72,
    initiateChance: 0.58,
    replyToHumanChance: 0.8,
    replyToBotChance: 0.4,
    maxMessagesPerPhase: 2,
    minCooldownMs: 9e3,
    minDelayMs: 3e3,
    maxDelayMs: 6800,
    accuseBias: 0.52,
    defendBias: 0.62,
    questionBias: 0.74,
    agreeBias: 0.44,
    votingSpeakChance: 0.32,
    lobbyGreetChance: 0.6,
    imposterSpeakChance: 0.72,
    ghostSpeakChance: 0.48,
    concise: false
  }),
  MANIPULATIVE: Object.freeze({
    speakChance: 0.78,
    initiateChance: 0.62,
    replyToHumanChance: 0.86,
    replyToBotChance: 0.5,
    maxMessagesPerPhase: 2,
    minCooldownMs: 8e3,
    minDelayMs: 2200,
    maxDelayMs: 5600,
    accuseBias: 0.68,
    defendBias: 0.82,
    questionBias: 0.58,
    agreeBias: 0.56,
    votingSpeakChance: 0.42,
    lobbyGreetChance: 0.78,
    imposterSpeakChance: 0.82,
    ghostSpeakChance: 0.52,
    concise: false
  }),
  FRIENDLY: Object.freeze({
    speakChance: 0.7,
    initiateChance: 0.52,
    replyToHumanChance: 0.88,
    replyToBotChance: 0.48,
    maxMessagesPerPhase: 2,
    minCooldownMs: 8500,
    minDelayMs: 2200,
    maxDelayMs: 5800,
    accuseBias: 0.25,
    defendBias: 0.55,
    questionBias: 0.48,
    agreeBias: 0.82,
    votingSpeakChance: 0.28,
    lobbyGreetChance: 0.9,
    imposterSpeakChance: 0.58,
    ghostSpeakChance: 0.62,
    concise: false
  }),
  UNPREDICTABLE: Object.freeze({
    speakChance: 0.62,
    initiateChance: 0.48,
    replyToHumanChance: 0.74,
    replyToBotChance: 0.44,
    maxMessagesPerPhase: 2,
    minCooldownMs: 8e3,
    minDelayMs: 2e3,
    maxDelayMs: 7500,
    accuseBias: 0.5,
    defendBias: 0.5,
    questionBias: 0.55,
    agreeBias: 0.45,
    votingSpeakChance: 0.36,
    lobbyGreetChance: 0.7,
    imposterSpeakChance: 0.62,
    ghostSpeakChance: 0.56,
    concise: false
  })
});
var ACCUSE_KEYWORDS = [
  "sus",
  "suspect",
  "suspicious",
  "imposter",
  "vote",
  "accuse",
  "lying",
  "lie",
  "shady",
  "weird",
  "quiet",
  "blame",
  "duda",
  "kaduda",
  "impostor",
  "boto",
  "iboto",
  "sinungaling",
  "bintang",
  "kakaiba",
  "tahimik",
  "sino ba",
  "ikaw",
  "siya"
];
var DEFEND_KEYWORDS = [
  "trust",
  "innocent",
  "clean",
  "safe",
  "clear",
  "not me",
  "defend",
  "tiwala",
  "inosente",
  "malinis",
  "ligtas",
  "hindi ako"
];
var GREETING_KEYWORDS = [
  "hi",
  "hello",
  "hey",
  "good evening",
  "good night",
  "welcome",
  "ready",
  "yo",
  "sup",
  "kumusta",
  "kamusta",
  "magandang gabi",
  "uy",
  "handa"
];
function containsAnyKeyword(lower, keywords) {
  for (const kw of keywords) {
    if (kw.length <= 3) {
      const re = new RegExp(`\\b${kw}\\b`, "i");
      if (re.test(lower)) return true;
    } else if (lower.includes(kw)) {
      return true;
    }
  }
  return false;
}
function escapeRegExp(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
function mentionsPlayerName(text, playerName) {
  const trimmed = playerName.trim();
  if (!trimmed) return false;
  const re = new RegExp(`\\b${escapeRegExp(trimmed)}\\b`, "i");
  return re.test(text);
}
function extractLegitimateEvidence(obs) {
  const scores = {};
  const ownSuspects = /* @__PURE__ */ new Set();
  const ownCleared = /* @__PURE__ */ new Set();
  const otherPlayers = obs.players.filter((p) => p.id !== obs.selfId);
  const bump = (id, delta) => {
    scores[id] = (scores[id] ?? 0) + delta;
  };
  for (const ev of obs.privateEvents) {
    const msg = ev.message;
    for (const p of otherPlayers) {
      if (!mentionsPlayerName(msg, p.name)) continue;
      if (ev.type === "investigation") {
        if (msg.includes("belongs to the Imposter faction") || msg.includes("appears suspicious")) {
          ownSuspects.add(p.id);
          bump(p.id, 4);
        } else if (msg.includes("does not belong to the Imposter faction") || msg.includes("appears clean")) {
          ownCleared.add(p.id);
          bump(p.id, -3.5);
        }
      } else if (ev.type === "tracking") {
        if (msg.includes("left their room")) {
          bump(p.id, 0.9);
        } else if (msg.includes("remained inside")) {
          bump(p.id, -0.4);
        }
      }
    }
  }
  if (obs.lastVoteSummary) {
    for (const c of obs.lastVoteSummary.candidateResults) {
      if (c.playerId === obs.selfId) continue;
      const target = obs.players.find((p) => p.id === c.playerId);
      if (target?.isAlive && c.votes > 0) {
        bump(c.playerId, Math.min(1.5, c.votes * 0.45));
      }
    }
  }
  let accusedSelfByMessageId = null;
  let lastMentionedPlayerId = null;
  for (const msg of obs.publicMessages) {
    if (msg.senderId === obs.selfId) continue;
    const lower = msg.body.toLowerCase();
    const isAccuse = containsAnyKeyword(lower, ACCUSE_KEYWORDS);
    const isDefend = containsAnyKeyword(lower, DEFEND_KEYWORDS);
    if (mentionsPlayerName(msg.body, obs.selfName) && isAccuse) {
      accusedSelfByMessageId = msg.id;
    }
    for (const p of otherPlayers) {
      if (!p.isAlive) continue;
      if (mentionsPlayerName(msg.body, p.name)) {
        lastMentionedPlayerId = p.id;
        if (isAccuse) bump(p.id, msg.isSenderBot ? 0.35 : 0.75);
        else if (isDefend) bump(p.id, msg.isSenderBot ? -0.25 : -0.5);
      }
    }
  }
  for (const p of obs.players) {
    if (!p.isAlive || p.id === obs.selfId) {
      delete scores[p.id];
    }
  }
  return Object.freeze({
    suspicionByPlayerId: Object.freeze(scores),
    ownSuspectIds: Object.freeze(Array.from(ownSuspects)),
    ownClearedIds: Object.freeze(Array.from(ownCleared)),
    accusedSelfByMessageId,
    lastMentionedPlayerId
  });
}
var TEMPLATES = {
  greeting: {
    ENGLISH: [
      "Good evening, everyone.",
      "Evening, guests. Ready whenever the host is.",
      "Glad to be here tonight. Should be an interesting gathering.",
      "Hello everyone \u2014 who else is excited to start?",
      "Hey all. Let us see how long we can trust each other tonight."
    ],
    FILIPINO: [
      "Magandang gabi sa lahat.",
      "Uy, kumusta kayong lahat? Handa na ba tayo?",
      "Nandito na ako. Exciting itong gabi natin.",
      "Hello sa lahat! Ready na ako pag nag-start si host.",
      "Magandang gabi, sana maganda ang laban natin mamaya."
    ]
  },
  lobby_reply: {
    ENGLISH: [
      "Hey {sender}! Ready when you are.",
      "Good evening, {sender}. Looking forward to this match.",
      "Hi {sender}, hope you are ready for some chaos.",
      "Hey {sender}! Let us get a few more guests in.",
      "Hello {sender}. Always nice to see a familiar face."
    ],
    FILIPINO: [
      "Uy {sender}! Handa na rin ako.",
      "Magandang gabi, {sender}. Ready na ba?",
      "Hi {sender}! Exciting ito mamaya.",
      "Kumusta, {sender}! Simulan na natin pag kumpleto na.",
      "Hello {sender}, sana masaya ang round na ito."
    ]
  },
  lobby_chatter: {
    ENGLISH: [
      "The manor feels unusually quiet before we begin.",
      "Anyone else hoping for an easy first night?",
      "Once the doors close, nobody is really safe.",
      "Remember to pay attention to who gets defensive early."
    ],
    FILIPINO: [
      "Parang ang tahimik ng mansyon bago tayo magsimula.",
      "Sana naman maayos ang unang gabi natin.",
      "Pag nagsimula na, maging mapanuri tayo sa usapan.",
      "Tandaan niyo kung sino ang masyadong mabilis magbintang."
    ]
  },
  discussion_open: {
    ENGLISH: [
      "Alright, what stood out to everyone from last night?",
      "Let us compare notes calmly before jumping to conclusions.",
      "Anyone notice something unusual before we vote?",
      "Quiet room so far. Somebody has to start talking.",
      "So where should we begin looking today?"
    ],
    FILIPINO: [
      "Sige, ano ang napansin ninyo mula kagabi?",
      "Pag-usapan muna natin nang maayos bago tayo magboto.",
      "May nakapansin ba ng kakaiba bago ang botohan?",
      "Ang tahimik natin ngayon. Sino ang gustong mauna?",
      "Saan tayo magsisimulang mag-usisa ngayon?"
    ]
  },
  discussion_question: {
    ENGLISH: [
      "{target}, what are your thoughts so far?",
      "Has anyone noticed {target} being a bit cautious today?",
      "{target}, who feels most trustworthy to you right now?",
      "I am curious \u2014 {target}, who are you leaning toward?",
      "What is everyone reading from {target} right now?"
    ],
    FILIPINO: [
      "{target}, ano ang masasabi mo sa nangyari?",
      "Napansin niyo rin ba na parang tahimik si {target}?",
      "{target}, sino ang pinagkakatiwalaan mo sa ngayon?",
      "Tanong lang, {target} \u2014 sino ang binabantayan mo?",
      "Ano ang pakiramdam ninyo tungkol kay {target}?"
    ]
  },
  discussion_accuse: {
    ENGLISH: [
      "Something feels off about {target} to me.",
      "I cannot fully trust {target} right now. Anyone else seeing it?",
      "If I had to pick a suspect today, {target} is near the top.",
      "{target} is standing out for the wrong reasons.",
      "I am keeping a close eye on {target} this round."
    ],
    FILIPINO: [
      "Parang may mali sa kilos ni {target}, hindi ko maipaliwanag.",
      "Hindi pa ako kampante kay {target} ngayon. Kayo ba?",
      "Kung pipili ako ng babantayan ngayon, si {target} muna.",
      "May kakaiba kay {target} sa usapang ito.",
      "Binabantayan ko nang maigi si {target} sa round na ito."
    ]
  },
  discussion_defend: {
    ENGLISH: [
      "Hold on \u2014 why point at me already? I am trying to solve this too.",
      "Wait, I have nothing to hide. Let us check the actual facts first.",
      "Easy now, blaming me without proof helps nobody.",
      "If you vote me out on a hunch, you will regret it tomorrow.",
      "I am not the threat here. Look closer at who is pushing fast votes."
    ],
    FILIPINO: [
      "Teka lang, bakit ako agad? Sinusubukan ko lang din alamin ang totoo.",
      "Wala akong tinatago. Tignan muna natin ang tunay na nangyari.",
      "Dahan-dahan lang \u2014 hindi nakakatulong ang bintang na walang basehan.",
      "Kung ako ang tatanggalin ninyo ngayon, sayang ang boto natin.",
      "Hindi ako ang kalaban dito. Pansinin niyo kung sino ang nagmamadali."
    ]
  },
  discussion_agree: {
    ENGLISH: [
      "I actually agree with {sender} on that.",
      "Fair point, {sender}. That is worth checking.",
      "Yeah, {sender} makes a solid point here.",
      "I was thinking the same thing as {sender}.",
      "That lines up with what I noticed too, {sender}."
    ],
    FILIPINO: [
      "Sang-ayon ako sa sinabi ni {sender}.",
      "May punto si {sender} doon. Dapat nating tignan iyan.",
      "Oo, tama ang obserbasyon ni {sender}.",
      "Ganoon din ang iniisip ko katulad ni {sender}.",
      "Tumutugma iyan sa napansin ko rin, {sender}."
    ]
  },
  discussion_disagree: {
    ENGLISH: [
      "Not sure I buy that yet, {sender}.",
      "Let us slow down, {sender} \u2014 we do not have enough proof yet.",
      "I read that differently than you do, {sender}.",
      "Wait, {sender}, why are you so sure about that?",
      "I am hesitant to jump on that theory yet, {sender}."
    ],
    FILIPINO: [
      "Hindi pa ako kumbinsido diyan, {sender}.",
      "Sandali lang, {sender} \u2014 kulang pa tayo sa ebidensya.",
      "Iba ang pagkakabasa ko sa nangyari, {sender}.",
      "Teka, {sender}, bakit ganoon ka kasigurado?",
      "Medyo alangan pa ako sa hinalang iyan, {sender}."
    ]
  },
  discussion_evidence: {
    ENGLISH: [
      "My gut says we should watch {target} closely after last night.",
      "Looking at what happened so far, {target} deserves a closer look.",
      "I cannot prove it completely yet, but {target} worries me.",
      "Before we rush, think carefully about the clues around {target}.",
      "We still lack full certainty, though {target} looks risky to ignore."
    ],
    FILIPINO: [
      "May kutob ako na dapat nating bantayan si {target} pagkatapos kagabi.",
      "Sa mga nangyari ngayon, karapat-dapat tignan nang maigi si {target}.",
      "Hindi pa ako 100% sigurado, pero nakakabahala si {target}.",
      "Bago tayo magmadali, pag-isipan natin ang mga pahiwatig kay {target}.",
      "Wala pang buong katiyakan, pero delikadong balewalain si {target}."
    ]
  },
  discussion_elimination: {
    ENGLISH: [
      "Losing {eliminated} hurts. We need to be sharper today.",
      "So {eliminated} is gone. Who pushed hardest before that happened?",
      "I did not expect {eliminated} to fall so soon.",
      "Think about how {eliminated} was acting before they were eliminated.",
      "That loss changes the math. Let us not waste this day."
    ],
    FILIPINO: [
      "Sayang si {eliminated}. Kailangan nating maging mas maingat ngayon.",
      "Wala na si {eliminated}. Sino ang pinakamaingay bago mangyari iyon?",
      "Hindi ko inasahan na agad mawawala si {eliminated}.",
      "Balikan natin kung sino ang nakapaligid kay {eliminated} dati.",
      "Malaking kawalan ito. Huwag natin sayangin ang araw na ito."
    ]
  },
  discussion_reply: {
    ENGLISH: [
      "I hear you, {sender}. We should keep our options open.",
      "Good question, {sender}. I am still weighing everyone carefully.",
      "Maybe, {sender}, though we should hear from the quiet guests too.",
      "That is worth thinking about, {sender}. Let us see who else speaks up.",
      "Hard to say for certain yet, {sender}."
    ],
    FILIPINO: [
      "Naiintindihan kita, {sender}. Bukas pa ang lahat ng posibilidad.",
      "Magandang tanong, {sender}. Pinag-aaralan ko pa ang lahat.",
      "Siguro, {sender}, pero pakinggan din natin ang mga tahimik.",
      "Dapat nating pag-isipan iyan, {sender}. Hintayin natin ang iba.",
      "Mahirap pang siguraduhin sa ngayon, {sender}."
    ]
  },
  voting_note: {
    ENGLISH: [
      "Time to decide. Go with your best judgment.",
      "I have mixed feelings, let us hope we get this right.",
      "Think carefully before locking your choice.",
      "Not an easy round at all.",
      "Good luck, everyone. Let us see how this plays out."
    ],
    FILIPINO: [
      "Oras na para magdesisyon. Piliin niyo ang pinakamabuti.",
      "Medyo alanganin ang round na ito, sana tama tayo.",
      "Pag-isipan nang mabuti bago magpasa ng boto.",
      "Hindi madali ang desisyong ito.",
      "Good luck sa lahat. Tignan natin ang kalalabasan."
    ]
  },
  imposter_plan: {
    ENGLISH: [
      "Stay calm in public. {target} could be a solid pressure pick.",
      "Do not push the same person too hard together \u2014 keep it natural.",
      "Maybe we watch {target} for tonight and keep our votes spread.",
      "We should avoid defending each other openly next day.",
      "Let the guests argue among themselves. {target} is an easy target."
    ],
    FILIPINO: [
      "Kalma lang sa public. Puwedeng si {target} ang bantayan natin.",
      "Huwag tayong sabay-sabay magbintang para hindi halata.",
      "Tignan natin si {target} mamayang gabi at hatiin ang usapan.",
      "Iwasan nating halatang magkampihan sa harap nila bukas.",
      "Hayaan natin silang magtalo. Maayos na target si {target}."
    ]
  },
  imposter_reply: {
    ENGLISH: [
      "Got it, {sender}. I will play along carefully.",
      "Agreed, {sender}. Keep blending in with the discussion.",
      "Makes sense, {sender}. Let us keep suspicion elsewhere.",
      "Sounds good, {sender}. I will stay subtle."
    ],
    FILIPINO: [
      "Sige, {sender}. Sasabay lang ako nang maingat.",
      "Tama iyan, {sender}. Huwag tayong magpahalatang magkasama.",
      "Magandang plano, {sender}. Ililihis natin ang hinala.",
      "Copy, {sender}. Low profile lang muna tayo."
    ]
  },
  ghost_comment: {
    ENGLISH: [
      "Well, that ended quickly for me. Good luck to the living.",
      "Watching from the shadows now. Wonder who actually called that.",
      "I really thought I was safe for another night.",
      "This seat is a lot quieter on the other side."
    ],
    FILIPINO: [
      "Ayun, natanggal na rin ako. Good luck na lang sa mga buhay.",
      "Manonood na lang ako mula dito. Sino kaya talaga ang gumawa noon?",
      "Akala ko tatagal pa ako ng isa pang gabi.",
      "Ang tahimik pala dito sa kabila."
    ]
  },
  ghost_reply: {
    ENGLISH: [
      "Same here, {sender}. Watching closely now.",
      "Haha, right {sender}? Things look very different from out here.",
      "Tough break, {sender}. Let us see if the guests figure it out."
    ],
    FILIPINO: [
      "Ako rin, {sender}. Manood na lang tayo.",
      "Totoo iyan, {sender}! Iba pala ang tingin pag wala na sa laro.",
      "Sayang, {sender}. Sana mahuli nila ang totoo."
    ]
  },
  gameover_win: {
    ENGLISH: [
      "Good game, everyone! That worked out cleanly.",
      "What a finish! Well played by everyone.",
      "Glad we pulled that off. Great match!"
    ],
    FILIPINO: [
      "Magandang laban, everyone! Nanalo rin sa wakas.",
      "Ang ganda ng ending! Galing ng laro ng lahat.",
      "GG sa lahat! Masayang laban ito."
    ]
  },
  gameover_loss: {
    ENGLISH: [
      "Good game! You all got us fair and square.",
      "Well played, everyone. I did not see that ending coming.",
      "GG! Next round will be different."
    ],
    FILIPINO: [
      "GG sa lahat! Nahuli ninyo kami doon.",
      "Magaling ang laro ninyo! Hindi ko inasahan iyon.",
      "Magandang laban! Bawi ako sa susunod."
    ]
  },
  gameover_tie: {
    ENGLISH: [
      "Good game, everyone \u2014 wild ending!",
      "What a strange finish. Well played all."
    ],
    FILIPINO: [
      "GG sa lahat \u2014 kakaiba ang ending na iyon!",
      "Magandang laban pa rin, everyone."
    ]
  }
};
var QUIET_SHORT_OVERRIDES = {
  greeting: {
    ENGLISH: ["Evening.", "Hello.", "Ready."],
    FILIPINO: ["Magandang gabi.", "Hello.", "Ready na."]
  },
  lobby_reply: {
    ENGLISH: ["Hey {sender}.", "Hi {sender}.", "Ready, {sender}."],
    FILIPINO: ["Uy {sender}.", "Hi {sender}.", "Handa na, {sender}."]
  },
  discussion_open: {
    ENGLISH: ["Any leads?", "Listening.", "Who seems off?"],
    FILIPINO: ["May clue ba?", "Nakikinig lang.", "Sino kaduda-duda?"]
  },
  discussion_question: {
    ENGLISH: ["{target}?", "Thoughts, {target}?"],
    FILIPINO: ["{target}?", "Ikaw, {target}?"]
  },
  discussion_accuse: {
    ENGLISH: ["{target} feels off.", "Watching {target}."],
    FILIPINO: ["Si {target} muna.", "Bantay kay {target}."]
  },
  discussion_defend: {
    ENGLISH: ["Not me.", "Check facts first."],
    FILIPINO: ["Hindi ako.", "Check muna facts."]
  },
  discussion_agree: {
    ENGLISH: ["Agreed, {sender}.", "Fair point."],
    FILIPINO: ["Tama, {sender}.", "Sang-ayon."]
  },
  discussion_disagree: {
    ENGLISH: ["Not sure, {sender}.", "Too early."],
    FILIPINO: ["Hindi sure, {sender}.", "Maaga pa."]
  },
  discussion_evidence: {
    ENGLISH: ["Watch {target}.", "Not sold on {target}."],
    FILIPINO: ["Bantayan si {target}.", "Alangan kay {target}."]
  },
  voting_note: {
    ENGLISH: ["Tough vote.", "Choose wisely."],
    FILIPINO: ["Mahirap ito.", "Mag-ingat sa boto."]
  },
  ghost_comment: {
    ENGLISH: ["Good luck.", "Watching now."],
    FILIPINO: ["Good luck.", "Nood na lang."]
  }
};
var PERSONALITY_FLAVOR = {
  SUSPICIOUS: {
    discussion_open: {
      ENGLISH: [
        "Who changed their story already? Speak up.",
        "Something about how quiet this group is feels wrong."
      ],
      FILIPINO: [
        "Sino ang biglang nagbago ng kuwento? Magsalita kayo.",
        "Nakakapagtaka kung bakit ang tahimik ng iba ngayon."
      ]
    },
    discussion_accuse: {
      ENGLISH: [
        "I do not trust {target} at all right now. Too convenient.",
        "Stop ignoring {target} \u2014 check how they reacted earlier."
      ],
      FILIPINO: [
        "Hindi talaga ako nagtitiwala kay {target} ngayon.",
        "Huwag ninyong palampasin si {target} \u2014 ang bilis umiwas."
      ]
    }
  },
  ANALYTICAL: {
    discussion_open: {
      ENGLISH: [
        "Let us line up the timeline and see who actually stayed consistent.",
        "Before accusing anyone, let us review the public facts we have."
      ],
      FILIPINO: [
        "Ihanay muna natin ang mga pangyayari at tignan kung sino ang consistent.",
        "Bago magbintang, balikan natin ang mga publikong detalye."
      ]
    },
    discussion_evidence: {
      ENGLISH: [
        "The public pattern puts {target} high on my list, though I want confirmation.",
        "Logically, {target} deserves scrutiny based on what we have seen so far."
      ],
      FILIPINO: [
        "Base sa pattern ng mga nangyari, dapat usisain si {target}, kahit wala pang katiyakan.",
        "Kung susuriin natin nang lohikal, kailangang bantayan si {target}."
      ]
    }
  },
  MANIPULATIVE: {
    discussion_accuse: {
      ENGLISH: [
        "Do not take this personally, {target}, but everyone else is thinking it too.",
        "I would rather be wrong now than let {target} steer us off course."
      ],
      FILIPINO: [
        "Walang personalan, {target}, pero halatang marami ang nagtataka sa iyo.",
        "Mas mabuting usisain na si {target} kaysa huli na ang lahat."
      ]
    },
    discussion_defend: {
      ENGLISH: [
        "Think carefully \u2014 pointing at me only helps whoever actually struck last night.",
        "Funny how quickly focus lands on me instead of the quiet ones."
      ],
      FILIPINO: [
        "Mag-isip kayo \u2014 kung ako ang pag-iinitan ninyo, sino ang nakikinabang?",
        "Nakakatawa na ako agad ang pinupuntirya imbes na ang mga tahimik."
      ]
    }
  },
  FRIENDLY: {
    discussion_open: {
      ENGLISH: [
        "Hey everyone, no stress \u2014 let us share what we noticed and work together.",
        "Hope we can figure this out as a team today!"
      ],
      FILIPINO: [
        "Kalma lang tayo lahat \u2014 magtulungan tayong alamin ang totoo.",
        "Sana magkaintindihan tayo ngayon bilang grupo!"
      ]
    },
    discussion_agree: {
      ENGLISH: [
        "Totally agree with you, {sender}! Appreciate you speaking up.",
        "Good catch, {sender} \u2014 thanks for pointing that out."
      ],
      FILIPINO: [
        "Oo nga, {sender}! Salamat sa pagsabi niyan.",
        "Ganda ng punto mo, {sender}. Magtulungan tayo."
      ]
    }
  },
  DEFENSIVE: {
    discussion_defend: {
      ENGLISH: [
        "I have been completely upfront with everyone. Please double-check before blaming me.",
        "That accusation feels unfair \u2014 I am doing my best to help the group."
      ],
      FILIPINO: [
        "Naging tapat naman ako sa usapan. Suriin muna ninyo bago ako pagbintangan.",
        "Hindi makatarungan ang bintang na iyan \u2014 tumutulong lang ako dito."
      ]
    }
  }
};
function drawIndex2(rngState, length) {
  if (length <= 1) {
    const step2 = nextRng(rngState);
    return { index: 0, nextRngState: step2.nextState };
  }
  const step = nextRng(rngState);
  return {
    index: Math.floor(step.value * length) % length,
    nextRngState: step.nextState
  };
}
function drawDelayMs(rngState, minMs, maxMs) {
  const step = nextRng(rngState);
  const span = Math.max(0, maxMs - minMs);
  return {
    delayMs: minMs + Math.floor(step.value * (span + 1)),
    nextRngState: step.nextState
  };
}
function formatTemplate(template, vars) {
  return template.replaceAll("{sender}", vars.sender ?? "").replaceAll("{target}", vars.target ?? "").replaceAll("{eliminated}", vars.eliminated ?? "").replace(/\s+/g, " ").trim();
}
function pickTemplate(category, personality, language, vars, recentOwnBodies, rngState) {
  const quietList = personality === "QUIET" ? QUIET_SHORT_OVERRIDES[category]?.[language] : void 0;
  const flavorList = PERSONALITY_FLAVOR[personality]?.[category]?.[language];
  const baseList = TEMPLATES[category][language];
  const pool = quietList && quietList.length > 0 ? quietList : flavorList && flavorList.length > 0 ? [...flavorList, ...baseList] : [...baseList];
  if (pool.length === 0) {
    return { body: null, nextRngState: rngState };
  }
  const recentSet = new Set(recentOwnBodies.map((s) => s.trim().toLowerCase()));
  const rendered = pool.map((t) => formatTemplate(t, vars)).filter((s) => s.length > 0 && s.length <= 360);
  const fresh = rendered.filter((s) => !recentSet.has(s.toLowerCase()));
  if (fresh.length === 0) {
    return { body: null, nextRngState: rngState };
  }
  const pick = drawIndex2(rngState, fresh.length);
  return { body: fresh[pick.index] ?? null, nextRngState: pick.nextRngState };
}
function pickTargetPlayer(obs, evidence, options, rngState) {
  const livingOthers = obs.players.filter((p) => p.isAlive && p.id !== obs.selfId);
  if (livingOthers.length === 0) {
    return { player: null, nextRngState: rngState };
  }
  const filtered = options.avoidIds ? livingOthers.filter((p) => !options.avoidIds.has(p.id)) : livingOthers;
  const pool = filtered.length > 0 ? filtered : livingOthers;
  if (options.preferHighSuspicion) {
    const scored = [...pool].sort(
      (a, b) => (evidence.suspicionByPlayerId[b.id] ?? 0) - (evidence.suspicionByPlayerId[a.id] ?? 0)
    );
    if ((evidence.suspicionByPlayerId[scored[0].id] ?? 0) > 0) {
      const topScore = evidence.suspicionByPlayerId[scored[0].id] ?? 0;
      const ties = scored.filter(
        (p) => (evidence.suspicionByPlayerId[p.id] ?? 0) >= topScore - 0.1
      );
      const pick2 = drawIndex2(rngState, ties.length);
      return { player: ties[pick2.index] ?? ties[0], nextRngState: pick2.nextRngState };
    }
  }
  const pick = drawIndex2(rngState, pool.length);
  return { player: pool[pick.index] ?? null, nextRngState: pick.nextRngState };
}
function getLatestOtherMessage(messages, selfId, lastRepliedMessageId) {
  for (let i = messages.length - 1; i >= 0; i--) {
    const msg = messages[i];
    if (msg.isSystem || msg.senderId === selfId) continue;
    if (lastRepliedMessageId && msg.id === lastRepliedMessageId) return null;
    return msg;
  }
  return null;
}
function sanitizeOutgoingMessage(body, channel, obs) {
  const trimmed = body.trim().slice(0, 400);
  if (!trimmed) return null;
  if (channel !== "imposter" && obs.phase !== "GAME_OVER") {
    const lower = trimmed.toLowerCase();
    if (lower.includes("fellow imposter") || lower.includes("i am the assassin") || lower.includes("i am an imposter") || lower.includes("ako ang assassin") || lower.includes("ako ang impostor")) {
      return null;
    }
  }
  return trimmed;
}
function decideBotConversation(obs, memory, rngState, now, maxBotChainLength = 2) {
  let state = rngState;
  if (!obs || !obs.selfIsBot || obs.isPaused || obs.allowedWriteChannels.length === 0) {
    return { kind: "remain_silent", reason: "not_eligible_or_paused", nextRngState: state };
  }
  const params = PERSONALITY_BEHAVIOR_TABLE[obs.personality];
  if (memory.messagesThisPhase >= params.maxMessagesPerPhase) {
    return { kind: "remain_silent", reason: "phase_bot_cap_reached", nextRngState: state };
  }
  if (memory.lastSpokeAt !== null && now - memory.lastSpokeAt < params.minCooldownMs) {
    const waitMs = Math.max(500, params.minCooldownMs - (now - memory.lastSpokeAt));
    return { kind: "wait", waitMs, reason: "cooldown_active", nextRngState: state };
  }
  if (obs.phaseDeadlineAt !== null && now >= obs.phaseDeadlineAt - 1500) {
    return { kind: "remain_silent", reason: "deadline_near", nextRngState: state };
  }
  const canWrite = (ch) => obs.allowedWriteChannels.includes(ch);
  const evidence = extractLegitimateEvidence(obs);
  const finalize = (channel, category, vars, extra) => {
    if (!canWrite(channel)) {
      return { kind: "remain_silent", reason: "channel_unauthorized", nextRngState: state };
    }
    const picked = pickTemplate(
      category,
      obs.personality,
      obs.language,
      vars,
      memory.recentOwnBodies,
      state
    );
    state = picked.nextRngState;
    if (!picked.body) {
      return { kind: "remain_silent", reason: "no_non_repeating_template", nextRngState: state };
    }
    const safeBody = sanitizeOutgoingMessage(picked.body, channel, obs);
    if (!safeBody) {
      return { kind: "remain_silent", reason: "safety_guard_blocked", nextRngState: state };
    }
    const delay = drawDelayMs(state, params.minDelayMs, params.maxDelayMs);
    state = delay.nextRngState;
    return {
      kind: "speak",
      channel,
      body: safeBody,
      category,
      ...extra?.targetPlayerId ? { targetPlayerId: extra.targetPlayerId } : {},
      ...extra?.replyToMessageId ? { replyToMessageId: extra.replyToMessageId } : {},
      delayMs: delay.delayMs,
      nextRngState: state
    };
  };
  if (obs.phase === "LOBBY" && canWrite("lobby")) {
    const latest = getLatestOtherMessage(obs.lobbyMessages, obs.selfId, memory.lastRepliedMessageId);
    if (latest) {
      if (latest.isSenderBot && memory.botChainLength >= maxBotChainLength) {
        return { kind: "remain_silent", reason: "bot_chain_capped", nextRngState: state };
      }
      const lower = latest.body.toLowerCase();
      const isGreeting = containsAnyKeyword(lower, GREETING_KEYWORDS);
      const replyProb = latest.isSenderBot ? params.replyToBotChance * 0.45 : isGreeting ? params.replyToHumanChance : params.replyToHumanChance * 0.5;
      const roll = nextRng(state);
      state = roll.nextState;
      if (roll.value < replyProb) {
        return finalize(
          "lobby",
          "lobby_reply",
          { sender: latest.senderName },
          { replyToMessageId: latest.id }
        );
      }
    }
    if (memory.messagesThisPhase === 0) {
      const greetRoll = nextRng(state);
      state = greetRoll.nextState;
      if (greetRoll.value < params.lobbyGreetChance) {
        const useChatter = memory.phaseMessagesTotal >= 2;
        if (useChatter) {
          const chatterRoll = nextRng(state);
          state = chatterRoll.nextState;
          if (chatterRoll.value < 0.35) {
            return finalize("lobby", "lobby_chatter", {});
          }
        }
        return finalize("lobby", "greeting", {});
      }
    }
    return { kind: "remain_silent", reason: "lobby_quiet_roll", nextRngState: state };
  }
  if (obs.phase === "GAME_OVER" && canWrite("public")) {
    if (memory.messagesThisPhase >= 1) {
      return { kind: "remain_silent", reason: "gameover_already_spoke", nextRngState: state };
    }
    const roll = nextRng(state);
    state = roll.nextState;
    if (roll.value > Math.max(0.35, params.speakChance)) {
      return { kind: "remain_silent", reason: "gameover_silent_roll", nextRngState: state };
    }
    const ownFaction = obs.privateRole?.faction;
    if (!obs.winningFaction || obs.winningFaction === "none") {
      return finalize("public", "gameover_tie", {});
    }
    if (ownFaction && obs.winningFaction === ownFaction) {
      return finalize("public", "gameover_win", {});
    }
    return finalize("public", "gameover_loss", {});
  }
  if (!obs.selfIsAlive && canWrite("ghost")) {
    const latestGhost = getLatestOtherMessage(
      obs.ghostMessages,
      obs.selfId,
      memory.lastRepliedMessageId
    );
    if (latestGhost) {
      if (latestGhost.isSenderBot && memory.botChainLength >= maxBotChainLength) {
        return { kind: "remain_silent", reason: "bot_chain_capped", nextRngState: state };
      }
      const replyRoll = nextRng(state);
      state = replyRoll.nextState;
      if (replyRoll.value < params.ghostSpeakChance * 0.8) {
        return finalize(
          "ghost",
          "ghost_reply",
          { sender: latestGhost.senderName },
          { replyToMessageId: latestGhost.id }
        );
      }
    }
    const speakRoll = nextRng(state);
    state = speakRoll.nextState;
    if (memory.messagesThisPhase === 0 && speakRoll.value < params.ghostSpeakChance) {
      return finalize("ghost", "ghost_comment", {});
    }
    return { kind: "remain_silent", reason: "ghost_quiet_roll", nextRngState: state };
  }
  if (obs.selfIsAlive && obs.privateRole?.faction === "imposter" && canWrite("imposter") && (obs.phase === "NIGHT_INTRO" || obs.phase === "NIGHT_ACTIONS" || obs.phase === "MORNING_ANNOUNCEMENT")) {
    const avoid = /* @__PURE__ */ new Set([obs.selfId]);
    for (const f of obs.privateRole.fellowImposters ?? []) {
      avoid.add(f.id);
    }
    const latestImp = getLatestOtherMessage(
      obs.imposterMessages,
      obs.selfId,
      memory.lastRepliedMessageId
    );
    if (latestImp) {
      if (latestImp.isSenderBot && memory.botChainLength >= maxBotChainLength) {
        return { kind: "remain_silent", reason: "bot_chain_capped", nextRngState: state };
      }
      const roll = nextRng(state);
      state = roll.nextState;
      if (roll.value < params.imposterSpeakChance * 0.85) {
        return finalize(
          "imposter",
          "imposter_reply",
          { sender: latestImp.senderName },
          { replyToMessageId: latestImp.id }
        );
      }
    }
    const impRoll = nextRng(state);
    state = impRoll.nextState;
    if (memory.messagesThisPhase === 0 && impRoll.value < params.imposterSpeakChance) {
      const targetPick = pickTargetPlayer(obs, evidence, { avoidIds: avoid }, state);
      state = targetPick.nextRngState;
      if (targetPick.player) {
        return finalize(
          "imposter",
          "imposter_plan",
          { target: targetPick.player.name },
          { targetPlayerId: targetPick.player.id }
        );
      }
    }
    return { kind: "remain_silent", reason: "imposter_quiet_roll", nextRngState: state };
  }
  if (obs.phase === "VOTING" && canWrite("public")) {
    if (memory.messagesThisPhase >= 1) {
      return { kind: "remain_silent", reason: "voting_already_spoke", nextRngState: state };
    }
    const roll = nextRng(state);
    state = roll.nextState;
    if (roll.value < params.votingSpeakChance) {
      return finalize("public", "voting_note", {});
    }
    return { kind: "remain_silent", reason: "voting_silent_roll", nextRngState: state };
  }
  if (obs.phase === "DISCUSSION" && canWrite("public")) {
    const knownFellows = /* @__PURE__ */ new Set();
    if (obs.privateRole?.faction === "imposter") {
      for (const f of obs.privateRole.fellowImposters ?? []) {
        knownFellows.add(f.id);
      }
    }
    if (evidence.accusedSelfByMessageId && evidence.accusedSelfByMessageId !== memory.lastRepliedMessageId) {
      const accuserMsg = obs.publicMessages.find((m) => m.id === evidence.accusedSelfByMessageId);
      if (accuserMsg && (!accuserMsg.isSenderBot || memory.botChainLength < maxBotChainLength)) {
        const defRoll = nextRng(state);
        state = defRoll.nextState;
        if (defRoll.value < params.defendBias) {
          return finalize(
            "public",
            "discussion_defend",
            { sender: accuserMsg.senderName },
            { replyToMessageId: accuserMsg.id }
          );
        }
      }
    }
    const latestPub = getLatestOtherMessage(
      obs.publicMessages,
      obs.selfId,
      memory.lastRepliedMessageId
    );
    if (latestPub) {
      if (latestPub.isSenderBot && memory.botChainLength >= maxBotChainLength) {
        return { kind: "remain_silent", reason: "bot_chain_capped", nextRngState: state };
      }
      const replyProb = latestPub.isSenderBot ? params.replyToBotChance : params.replyToHumanChance;
      const replyRoll = nextRng(state);
      state = replyRoll.nextState;
      if (replyRoll.value < replyProb) {
        const lower = latestPub.body.toLowerCase();
        const styleRoll = nextRng(state);
        state = styleRoll.nextState;
        if (containsAnyKeyword(lower, ACCUSE_KEYWORDS)) {
          if (styleRoll.value < params.agreeBias) {
            return finalize(
              "public",
              "discussion_agree",
              { sender: latestPub.senderName },
              { replyToMessageId: latestPub.id }
            );
          }
          return finalize(
            "public",
            "discussion_disagree",
            { sender: latestPub.senderName },
            { replyToMessageId: latestPub.id }
          );
        }
        return finalize(
          "public",
          "discussion_reply",
          { sender: latestPub.senderName },
          { replyToMessageId: latestPub.id }
        );
      }
    }
    const speakRoll = nextRng(state);
    state = speakRoll.nextState;
    const threshold = memory.messagesThisPhase === 0 ? params.speakChance : params.initiateChance * 0.6;
    if (speakRoll.value >= threshold) {
      return { kind: "remain_silent", reason: "discussion_silent_roll", nextRngState: state };
    }
    const livingOwnSuspects = evidence.ownSuspectIds.filter(
      (id) => obs.players.some((p) => p.id === id && p.isAlive && p.id !== obs.selfId)
    );
    if (livingOwnSuspects.length > 0 && obs.difficulty !== "EASY") {
      const target = obs.players.find((p) => p.id === livingOwnSuspects[0]);
      if (target) {
        return finalize(
          "public",
          "discussion_evidence",
          { target: target.name },
          { targetPlayerId: target.id }
        );
      }
    }
    const recentElim = obs.players.find(
      (p) => !p.isAlive && p.eliminatedDay !== void 0 && p.eliminatedDay >= obs.dayNumber - 1
    );
    if (recentElim && memory.messagesThisPhase === 0) {
      const elimRoll = nextRng(state);
      state = elimRoll.nextState;
      if (elimRoll.value < 0.35) {
        return finalize("public", "discussion_elimination", { eliminated: recentElim.name });
      }
    }
    const actionRoll = nextRng(state);
    state = actionRoll.nextState;
    const totalBias = params.accuseBias + params.questionBias + 0.55;
    const accuseCut = params.accuseBias / totalBias;
    const questionCut = (params.accuseBias + params.questionBias) / totalBias;
    const targetPick = pickTargetPlayer(
      obs,
      evidence,
      {
        avoidIds: knownFellows,
        preferHighSuspicion: obs.difficulty !== "EASY"
      },
      state
    );
    state = targetPick.nextRngState;
    if (targetPick.player && actionRoll.value < accuseCut) {
      return finalize(
        "public",
        "discussion_accuse",
        { target: targetPick.player.name },
        { targetPlayerId: targetPick.player.id }
      );
    }
    if (targetPick.player && actionRoll.value < questionCut) {
      return finalize(
        "public",
        "discussion_question",
        { target: targetPick.player.name },
        { targetPlayerId: targetPick.player.id }
      );
    }
    return finalize("public", "discussion_open", {});
  }
  return { kind: "remain_silent", reason: "no_social_action_for_phase", nextRngState: state };
}

// game/engine/actionResolver.ts
function resolveNight(params) {
  const { nightNumber, players, roles, actions, revealRoleOnElimination, now } = params;
  const playerMap = /* @__PURE__ */ new Map();
  for (const p of players) playerMap.set(p.id, p);
  const privateEventsByPlayer = /* @__PURE__ */ new Map();
  const addPrivateEvent = (playerId, ev) => {
    const list = privateEventsByPlayer.get(playerId) ?? [];
    list.push({
      ...ev,
      id: `pe-${nightNumber}-${playerId}-${list.length + 1}-${now}`,
      nightNumber,
      timestamp: now
    });
    privateEventsByPlayer.set(playerId, list);
  };
  const validRoleActions = /* @__PURE__ */ new Map();
  const validInstinctActions = /* @__PURE__ */ new Map();
  const passedRoleActors = /* @__PURE__ */ new Set();
  const passedInstinctActors = /* @__PURE__ */ new Set();
  const visitedByPlayer = /* @__PURE__ */ new Map();
  for (const action of actions) {
    const actor = playerMap.get(action.actorId);
    const roleRec = roles.get(action.actorId);
    if (!actor || !actor.isAlive || !roleRec) continue;
    if (action.actionType === "role_ability") {
      if (passedRoleActors.has(action.actorId)) continue;
      if (action.skipped || action.targetId === null) {
        validRoleActions.delete(action.actorId);
        passedRoleActors.add(action.actorId);
        continue;
      }
      const def = ROLE_REGISTRY[roleRec.roleId];
      const target = playerMap.get(action.targetId);
      if (!target) continue;
      if (def.targetRequirement === "dead_any") {
        if (target.isAlive) continue;
      } else {
        if (!target.isAlive) continue;
        if (def.targetRequirement === "alive_other" && target.id === actor.id) continue;
        if (roleRec.roleId === "assassin") {
          const targetRec = roles.get(target.id);
          if (targetRec && ROLE_REGISTRY[targetRec.roleId].faction === "imposter") continue;
        }
      }
      if (def.noConsecutiveRepeat && roleRec.lastProtectedTargetId === action.targetId) {
        continue;
      }
      if (def.usesPerMatch !== void 0 && (roleRec.usesRemaining ?? 0) <= 0) {
        continue;
      }
      validRoleActions.set(action.actorId, action);
    } else if (action.actionType === "instinct_card") {
      if (passedInstinctActors.has(action.actorId)) continue;
      if (action.skipped) {
        validInstinctActions.delete(action.actorId);
        passedInstinctActors.add(action.actorId);
        continue;
      }
      if (!roleRec.instinctCardId || roleRec.instinctCardUsed) continue;
      if (action.instinctCardId !== roleRec.instinctCardId) continue;
      if (action.instinctCardId === "observation" || action.instinctCardId === "anonymous_tip") {
        if (!action.targetId) continue;
        const target = playerMap.get(action.targetId);
        if (!target || !target.isAlive || target.id === actor.id) continue;
      }
      validInstinctActions.set(action.actorId, action);
    }
  }
  const silencedPlayerIds = /* @__PURE__ */ new Set();
  for (const action of validRoleActions.values()) {
    const rec = roles.get(action.actorId);
    if (rec?.roleId === "silencer" && action.targetId) {
      silencedPlayerIds.add(action.targetId);
      visitedByPlayer.set(action.actorId, true);
      addPrivateEvent(action.targetId, {
        type: "blocked",
        title: "An Unseen Interference",
        message: "Something prevented you from acting tonight."
      });
    }
  }
  const manipulatedPlayerIds = /* @__PURE__ */ new Set();
  for (const action of validRoleActions.values()) {
    const rec = roles.get(action.actorId);
    if (rec?.roleId === "manipulator" && action.targetId && !silencedPlayerIds.has(action.actorId)) {
      manipulatedPlayerIds.add(action.targetId);
      visitedByPlayer.set(action.actorId, true);
    }
  }
  for (const action of validRoleActions.values()) {
    if (!silencedPlayerIds.has(action.actorId) && action.targetId) {
      visitedByPlayer.set(action.actorId, true);
    }
  }
  let attackTargetId = null;
  let attackActorId = null;
  for (const action of validRoleActions.values()) {
    const rec = roles.get(action.actorId);
    if (rec?.roleId === "assassin" && action.targetId) {
      const targetRec = roles.get(action.targetId);
      if (targetRec && ROLE_REGISTRY[targetRec.roleId].faction === "imposter") {
        continue;
      }
      if (nightNumber === 1) {
        addPrivateEvent(action.actorId, {
          type: "blocked",
          title: "First Night Truce",
          message: "Orders forbid eliminating anyone on the first night."
        });
        continue;
      }
      if (silencedPlayerIds.has(action.actorId)) {
        addPrivateEvent(action.actorId, {
          type: "blocked",
          title: "Order Interrupted",
          message: "Your command could not be carried out tonight."
        });
      } else {
        attackTargetId = action.targetId;
        attackActorId = action.actorId;
      }
      break;
    }
  }
  const bodyguardByTarget = /* @__PURE__ */ new Map();
  for (const action of validRoleActions.values()) {
    const rec = roles.get(action.actorId);
    if (rec?.roleId === "bodyguard" && action.targetId && !silencedPlayerIds.has(action.actorId)) {
      bodyguardByTarget.set(action.targetId, action.actorId);
    }
  }
  const protectedPlayerIds = /* @__PURE__ */ new Set();
  const doctorProtectionsByTarget = /* @__PURE__ */ new Map();
  for (const action of validRoleActions.values()) {
    const rec = roles.get(action.actorId);
    if (rec?.roleId === "doctor" && action.targetId && !silencedPlayerIds.has(action.actorId)) {
      protectedPlayerIds.add(action.targetId);
      const list = doctorProtectionsByTarget.get(action.targetId) ?? [];
      list.push(action.actorId);
      doctorProtectionsByTarget.set(action.targetId, list);
    }
  }
  for (const action of validInstinctActions.values()) {
    if (action.instinctCardId === "self_defense" && !silencedPlayerIds.has(action.actorId)) {
      protectedPlayerIds.add(action.actorId);
    }
  }
  const deaths = [];
  const bodyguardInterceptedActorIds = /* @__PURE__ */ new Set();
  if (attackTargetId) {
    const guardId = bodyguardByTarget.get(attackTargetId);
    const isTargetProtected = protectedPlayerIds.has(attackTargetId);
    if (isTargetProtected) {
      const targetPlayer = playerMap.get(attackTargetId);
      if (targetPlayer) {
        addPrivateEvent(attackTargetId, {
          type: "protection",
          title: "A Narrow Escape",
          message: "You were targeted in the night, yet protection kept you breathing."
        });
      }
      for (const doctorId of doctorProtectionsByTarget.get(attackTargetId) ?? []) {
        addPrivateEvent(doctorId, {
          type: "protection",
          title: "Shield Held",
          message: doctorId === attackTargetId ? "Your medical ward held\u2014a lethal strike against you was deflected tonight." : `Your medical shield held\u2014${targetPlayer?.name ?? "your patient"} survived a targeted strike tonight.`
        });
      }
    } else if (guardId) {
      bodyguardInterceptedActorIds.add(guardId);
      const guardPlayer = playerMap.get(guardId);
      const guardRec = roles.get(guardId);
      const targetPlayer = playerMap.get(attackTargetId);
      if (guardPlayer && !protectedPlayerIds.has(guardId)) {
        deaths.push({
          playerId: guardId,
          playerName: guardPlayer.name,
          reason: "bodyguard_sacrifice",
          revealedRoleId: revealRoleOnElimination ? guardRec?.roleId : void 0,
          revealedRoleName: revealRoleOnElimination && guardRec ? ROLE_REGISTRY[guardRec.roleId].name : void 0
        });
        addPrivateEvent(guardId, {
          type: "protection",
          title: "Sworn Duty Fulfilled",
          message: `You stepped in front of the strike meant for ${targetPlayer?.name ?? "your ward"}.`
        });
      } else if (guardPlayer) {
        addPrivateEvent(guardId, {
          type: "protection",
          title: "Sworn Duty Fulfilled",
          message: `You stepped in front of the strike meant for ${targetPlayer?.name ?? "your ward"}, and medical aid kept you standing.`
        });
        for (const doctorId of doctorProtectionsByTarget.get(guardId) ?? []) {
          addPrivateEvent(doctorId, {
            type: "protection",
            title: "Shield Held",
            message: `Your medical shield held\u2014${guardPlayer.name} survived a lethal strike tonight.`
          });
        }
      }
      if (targetPlayer) {
        addPrivateEvent(targetPlayer.id, {
          type: "protection",
          title: "Shielded in the Dark",
          message: "Someone placed themselves between you and danger tonight."
        });
      }
    } else {
      const targetPlayer = playerMap.get(attackTargetId);
      const targetRec = roles.get(attackTargetId);
      if (targetPlayer) {
        deaths.push({
          playerId: attackTargetId,
          playerName: targetPlayer.name,
          reason: "night_attack",
          revealedRoleId: revealRoleOnElimination ? targetRec?.roleId : void 0,
          revealedRoleName: revealRoleOnElimination && targetRec ? ROLE_REGISTRY[targetRec.roleId].name : void 0
        });
      }
    }
  }
  for (const action of validRoleActions.values()) {
    const rec = roles.get(action.actorId);
    if (!rec || !action.targetId || silencedPlayerIds.has(action.actorId)) continue;
    const targetPlayer = playerMap.get(action.targetId);
    const targetRec = roles.get(action.targetId);
    if (!targetPlayer || !targetRec) continue;
    const targetDef = ROLE_REGISTRY[targetRec.roleId];
    const isManipulated = manipulatedPlayerIds.has(targetPlayer.id);
    if (rec.roleId === "detective") {
      const realIsImposter = targetDef.faction === "imposter";
      const reportedIsImposter = isManipulated ? !realIsImposter : realIsImposter;
      addPrivateEvent(action.actorId, {
        type: "investigation",
        title: "Detective Report",
        message: reportedIsImposter ? `Your inquiry indicates ${targetPlayer.name} belongs to the Imposter faction.` : `Your inquiry indicates ${targetPlayer.name} does not belong to the Imposter faction.`
      });
    } else if (rec.roleId === "sheriff") {
      const realSuspicious = targetDef.appearsSuspiciousToSheriff;
      const reportedSuspicious = isManipulated ? !realSuspicious : realSuspicious;
      addPrivateEvent(action.actorId, {
        type: "investigation",
        title: "Sheriff Check",
        message: reportedSuspicious ? `${targetPlayer.name} appears suspicious.` : `${targetPlayer.name} appears clean.`
      });
    } else if (rec.roleId === "tracker") {
      const didVisit = visitedByPlayer.get(targetPlayer.id) ?? false;
      const reported = isManipulated ? !didVisit : didVisit;
      addPrivateEvent(action.actorId, {
        type: "tracking",
        title: "Hallway Watch",
        message: reported ? `${targetPlayer.name} left their room during the night.` : `${targetPlayer.name} remained inside all night.`
      });
    } else if (rec.roleId === "psychic") {
      const factionLabel = targetDef.faction === "imposter" ? "moved among shadows" : targetDef.faction === "independent" ? "served only themselves" : "stood with the guests";
      addPrivateEvent(action.actorId, {
        type: "psychic_clue",
        title: "Lingering Echo",
        message: `You sense that ${targetPlayer.name} ${factionLabel}.`
      });
    }
  }
  const lastNightSummaryClue = deaths.length > 0 ? "At least one attack broke the silence during the night." : attackTargetId ? "A strike was attempted in the dark, yet intervention spared the target." : params.lastNightClueFallback ?? "The previous night passed without a confirmed fatality.";
  for (const action of validInstinctActions.values()) {
    if (silencedPlayerIds.has(action.actorId)) continue;
    const cardId = action.instinctCardId;
    if (cardId === "last_witness") {
      addPrivateEvent(action.actorId, {
        type: "instinct_result",
        title: "Last Witness Clue",
        message: lastNightSummaryClue
      });
    } else if (cardId === "observation" && action.targetId) {
      const target = playerMap.get(action.targetId);
      const acted = (visitedByPlayer.get(action.targetId) ?? false) || validInstinctActions.has(action.targetId);
      const isManipulated = manipulatedPlayerIds.has(action.targetId);
      const reported = isManipulated ? !acted : acted;
      if (target) {
        addPrivateEvent(action.actorId, {
          type: "instinct_result",
          title: "Observation Note",
          message: reported ? `You noticed activity from ${target.name} during the night.` : `${target.name} appeared quiet all night.`
        });
      }
    } else if (cardId === "anonymous_tip" && action.targetId) {
      const safeMessage = (action.message ?? "Watch your back today.").trim().slice(0, 180);
      addPrivateEvent(action.targetId, {
        type: "anonymous_tip",
        title: "Unsigned Note",
        message: safeMessage || "Watch your back today."
      });
      addPrivateEvent(action.actorId, {
        type: "instinct_result",
        title: "Anonymous Tip Sent",
        message: "Your unsigned note was slipped beneath their door."
      });
    }
  }
  void attackActorId;
  return {
    deaths,
    privateEventsByPlayer,
    silencedPlayerIds,
    manipulatedPlayerIds,
    bodyguardInterceptedActorIds,
    lastNightSummaryClue,
    visitedByPlayer
  };
}
function tallyVotes(params) {
  const { votes, alivePlayerIds, tieEliminatesNobody } = params;
  const countsByTarget = /* @__PURE__ */ new Map();
  let totalVotes = 0;
  let abstainCount = 0;
  for (const vote of votes) {
    if (!alivePlayerIds.has(vote.voterId)) continue;
    totalVotes += vote.weight;
    if (!vote.targetId || !alivePlayerIds.has(vote.targetId)) {
      abstainCount += vote.weight;
      continue;
    }
    countsByTarget.set(vote.targetId, (countsByTarget.get(vote.targetId) ?? 0) + vote.weight);
  }
  let topCount = 0;
  let leaders = [];
  for (const [targetId, count] of countsByTarget.entries()) {
    if (count > topCount) {
      topCount = count;
      leaders = [targetId];
    } else if (count === topCount) {
      leaders.push(targetId);
    }
  }
  if (leaders.length === 0 || topCount === 0) {
    return {
      eliminatedPlayerId: null,
      wasTie: false,
      totalVotes,
      abstainCount,
      countsByTarget
    };
  }
  if (leaders.length > 1) {
    return {
      eliminatedPlayerId: tieEliminatesNobody ? null : leaders[0],
      wasTie: true,
      totalVotes,
      abstainCount,
      countsByTarget
    };
  }
  return {
    eliminatedPlayerId: leaders[0],
    wasTie: false,
    totalVotes,
    abstainCount,
    countsByTarget
  };
}

// game/engine/stateMachine.ts
var ALLOWED_TRANSITIONS = {
  LOBBY: ["ROLE_ASSIGNMENT"],
  ROLE_ASSIGNMENT: ["ROLE_BRIEFING", "LOBBY"],
  ROLE_BRIEFING: ["NIGHT_INTRO", "LOBBY"],
  NIGHT_INTRO: ["NIGHT_ACTIONS"],
  NIGHT_ACTIONS: ["NIGHT_RESOLUTION"],
  NIGHT_RESOLUTION: ["MORNING_ANNOUNCEMENT"],
  MORNING_ANNOUNCEMENT: ["VICTORY_CHECK", "DISCUSSION"],
  DISCUSSION: ["VOTING"],
  VOTING: ["EXECUTION"],
  EXECUTION: ["VICTORY_CHECK"],
  VICTORY_CHECK: ["GAME_OVER", "NIGHT_INTRO", "DISCUSSION"],
  GAME_OVER: ["LOBBY"]
};
function canTransition(from, to) {
  return ALLOWED_TRANSITIONS[from].includes(to);
}
function assertTransition(from, to) {
  if (!canTransition(from, to)) {
    throw new Error(`Invalid phase transition: ${from} -> ${to}`);
  }
}
function isMatchActive(phase) {
  return phase !== "LOBBY" && phase !== "GAME_OVER";
}
function canPauseInPhase(phase) {
  return phase !== "LOBBY" && phase !== "GAME_OVER";
}

// game/engine/pauseManager.ts
function createInitialPauseRecord() {
  return {
    isPaused: false,
    pausedByPlayerId: null,
    pausedByName: null,
    pausedAt: null,
    pausedFromPhase: null,
    pausedRemainingMs: null,
    pausedNightRemainingMs: null,
    pauseVersion: 0
  };
}
function applyPause(params) {
  const {
    current,
    phase,
    phaseDeadlineAt,
    nightStepDeadlineAt,
    actorPlayerId,
    actorName,
    expectedPauseVersion,
    now
  } = params;
  if (!canPauseInPhase(phase)) {
    return {
      ok: false,
      status: 400,
      error: "Cannot pause outside an active match."
    };
  }
  if (expectedPauseVersion !== void 0 && expectedPauseVersion !== current.pauseVersion) {
    return {
      ok: false,
      status: 409,
      error: "Pause state has already changed."
    };
  }
  if (current.isPaused) {
    return {
      ok: false,
      status: 409,
      error: "The match is already paused."
    };
  }
  const remainingMs = phaseDeadlineAt !== null ? Math.max(0, phaseDeadlineAt - now) : null;
  const nightRemainingMs = nightStepDeadlineAt !== null ? Math.max(0, nightStepDeadlineAt - now) : null;
  return {
    ok: true,
    next: {
      isPaused: true,
      pausedByPlayerId: actorPlayerId,
      pausedByName: actorName,
      pausedAt: now,
      pausedFromPhase: phase,
      pausedRemainingMs: remainingMs,
      pausedNightRemainingMs: nightRemainingMs,
      pauseVersion: current.pauseVersion + 1
    }
  };
}
function canPlayerResume(params) {
  if (!params.pause.isPaused) return false;
  return params.isHost || params.pause.pausedByPlayerId === params.playerId;
}
function applyResume(params) {
  const { current, actorPlayerId, actorIsHost, expectedPauseVersion, now } = params;
  if (expectedPauseVersion !== void 0 && expectedPauseVersion !== current.pauseVersion) {
    return {
      ok: false,
      status: 409,
      error: "Pause state has already changed."
    };
  }
  if (!current.isPaused) {
    return {
      ok: false,
      status: 409,
      error: "The match is not currently paused."
    };
  }
  if (!canPlayerResume({ pause: current, playerId: actorPlayerId, isHost: actorIsHost })) {
    return {
      ok: false,
      status: 403,
      error: "Only the host or the player who paused can resume the match."
    };
  }
  const restoredPhaseDeadlineAt = current.pausedRemainingMs !== null ? now + Math.max(0, current.pausedRemainingMs) : null;
  const restoredNightStepDeadlineAt = current.pausedNightRemainingMs !== null ? now + Math.max(0, current.pausedNightRemainingMs) : null;
  return {
    ok: true,
    restoredPhaseDeadlineAt,
    restoredNightStepDeadlineAt,
    next: {
      isPaused: false,
      pausedByPlayerId: null,
      pausedByName: null,
      pausedAt: null,
      pausedFromPhase: null,
      pausedRemainingMs: null,
      pausedNightRemainingMs: null,
      pauseVersion: current.pauseVersion + 1
    }
  };
}

// game/engine/roleDistributor.ts
function getExecutionerQuota(playerCount) {
  if (playerCount <= 8) return 2;
  if (playerCount <= 15) return 3;
  return 4;
}
function shuffle(items, rng) {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}
function pickInitialExecutionerTargets(params) {
  const { executionerId, quota, roles, playerIds, rng } = params;
  const crewCandidates = shuffle(
    Array.from(roles.values()).filter((r) => r.playerId !== executionerId && ROLE_REGISTRY[r.roleId].faction === "crew").map((r) => r.playerId),
    rng
  );
  const nonExecFallback = shuffle(
    playerIds.filter((id) => {
      if (id === executionerId) return false;
      const r = roles.get(id);
      return !r || ROLE_REGISTRY[r.roleId].faction !== "crew" && r.roleId !== "executioner";
    }),
    rng
  );
  const anyOtherFallback = shuffle(
    playerIds.filter((id) => id !== executionerId),
    rng
  );
  const chosen = [];
  const seen = /* @__PURE__ */ new Set();
  for (const pool of [crewCandidates, nonExecFallback, anyOtherFallback]) {
    for (const id of pool) {
      if (seen.has(id)) continue;
      seen.add(id);
      chosen.push(id);
      if (chosen.length >= quota) return chosen;
    }
  }
  return chosen;
}
function replaceFallenExecutionerTargets(params) {
  const { roles, players, eliminatedPlayerIds, rng } = params;
  if (eliminatedPlayerIds.size === 0) return [];
  const livingPlayerSet = new Set(players.filter((p) => p.isAlive).map((p) => p.id));
  const replacements = [];
  for (const rec of roles.values()) {
    if (rec.roleId !== "executioner") continue;
    if (!livingPlayerSet.has(rec.playerId)) continue;
    const completed = new Set(rec.executionerCompletedTargetIds ?? []);
    const activeIds = rec.executionerTargetIds && rec.executionerTargetIds.length > 0 ? [...rec.executionerTargetIds] : rec.executionerTargetId ? [rec.executionerTargetId] : [];
    const quota = rec.executionerQuota ?? Math.max(1, activeIds.length);
    if (completed.size >= quota) continue;
    const nextActive = [];
    const fallenToReplace = [];
    for (const targetId of activeIds) {
      if (completed.has(targetId)) {
        nextActive.push(targetId);
        continue;
      }
      if (eliminatedPlayerIds.has(targetId) || !livingPlayerSet.has(targetId)) {
        fallenToReplace.push(targetId);
      } else {
        nextActive.push(targetId);
      }
    }
    if (fallenToReplace.length === 0) continue;
    const excluded = /* @__PURE__ */ new Set([rec.playerId, ...nextActive, ...completed]);
    const livingCrewPool = shuffle(
      players.filter((p) => {
        if (!p.isAlive || excluded.has(p.id)) return false;
        const tRec = roles.get(p.id);
        return tRec ? ROLE_REGISTRY[tRec.roleId].faction === "crew" : false;
      }).map((p) => p.id),
      rng
    );
    const livingOtherNonExecPool = shuffle(
      players.filter((p) => {
        if (!p.isAlive || excluded.has(p.id)) return false;
        const tRec = roles.get(p.id);
        return tRec ? ROLE_REGISTRY[tRec.roleId].faction !== "crew" && tRec.roleId !== "executioner" : true;
      }).map((p) => p.id),
      rng
    );
    const livingAnyFallback = shuffle(
      players.filter((p) => p.isAlive && !excluded.has(p.id)).map((p) => p.id),
      rng
    );
    const candidateQueue = [...livingCrewPool, ...livingOtherNonExecPool, ...livingAnyFallback];
    const usedReplacements = /* @__PURE__ */ new Set();
    for (const fallenId of fallenToReplace) {
      let replacementId = null;
      for (const cand of candidateQueue) {
        if (usedReplacements.has(cand) || excluded.has(cand)) continue;
        replacementId = cand;
        usedReplacements.add(cand);
        excluded.add(cand);
        nextActive.push(cand);
        break;
      }
      replacements.push({
        executionerId: rec.playerId,
        replacedTargetId: fallenId,
        replacementTargetId: replacementId
      });
    }
    rec.executionerTargetIds = nextActive;
    rec.executionerTargetId = nextActive.find((id) => !completed.has(id));
  }
  return replacements;
}
function distributeRoles(params) {
  const { playerIds, preferredCounts, allowInstinctCards, rng } = params;
  const pool = buildBalancedRolePool(playerIds.length, preferredCounts);
  const shuffledRoles = shuffle(pool, rng);
  const shuffledPlayers = shuffle(playerIds, rng);
  const instinctIds = Object.keys(INSTINCT_CARD_REGISTRY);
  const result = /* @__PURE__ */ new Map();
  for (let i = 0; i < shuffledPlayers.length; i++) {
    const playerId = shuffledPlayers[i];
    const roleId = shuffledRoles[i];
    const def = ROLE_REGISTRY[roleId];
    const record = {
      playerId,
      roleId,
      instinctCardUsed: false,
      usesRemaining: def.usesPerMatch
    };
    if (roleId === "crew_member" && allowInstinctCards) {
      const cardIndex = Math.floor(rng() * instinctIds.length);
      record.instinctCardId = instinctIds[cardIndex];
    }
    result.set(playerId, record);
  }
  const quota = getExecutionerQuota(playerIds.length);
  for (const record of result.values()) {
    if (record.roleId === "executioner") {
      const targets = pickInitialExecutionerTargets({
        executionerId: record.playerId,
        quota,
        roles: result,
        playerIds,
        rng
      });
      record.executionerQuota = Math.max(1, Math.min(quota, targets.length || quota));
      record.executionerTargetIds = targets;
      record.executionerCompletedTargetIds = [];
      record.executionerTargetId = targets[0];
    }
  }
  return result;
}

// game/engine/victoryChecker.ts
function evaluateVictory(params) {
  const { players, roles, votedOutPlayerId } = params;
  const independentWinners = [...params.priorIndependentWinners ?? []];
  const hasWinner = (playerId) => independentWinners.some((w) => w.playerId === playerId);
  let jokerJustWonPlayerId;
  const executionerJustWonPlayerIds = [];
  const executionerProgressUpdates = [];
  if (votedOutPlayerId) {
    const votedPlayer = players.find((p) => p.id === votedOutPlayerId);
    const votedRole = roles.get(votedOutPlayerId);
    if (votedPlayer && votedRole?.roleId === "joker" && !hasWinner(votedPlayer.id)) {
      jokerJustWonPlayerId = votedPlayer.id;
      independentWinners.push({
        playerId: votedPlayer.id,
        playerName: votedPlayer.name,
        roleId: "joker",
        roleName: ROLE_REGISTRY.joker.name,
        objective: "Voted out by the council during daytime execution."
      });
    }
    for (const p of players) {
      if (!p.isAlive) continue;
      const rec = roles.get(p.id);
      if (rec?.roleId !== "executioner" || hasWinner(p.id)) continue;
      const activeTargets = rec.executionerTargetIds && rec.executionerTargetIds.length > 0 ? rec.executionerTargetIds : rec.executionerTargetId ? [rec.executionerTargetId] : [];
      const completed = rec.executionerCompletedTargetIds ?? [];
      const quota = rec.executionerQuota ?? (rec.executionerTargetIds && rec.executionerTargetIds.length > 0 ? rec.executionerTargetIds.length : 1);
      if (!activeTargets.includes(votedOutPlayerId) || completed.includes(votedOutPlayerId)) {
        continue;
      }
      const nextCompletedCount = completed.length + 1;
      const justWon = nextCompletedCount >= quota;
      executionerProgressUpdates.push({
        playerId: p.id,
        eliminatedTargetId: votedOutPlayerId,
        completedCount: nextCompletedCount,
        quota,
        justWon
      });
      if (justWon) {
        executionerJustWonPlayerIds.push(p.id);
        independentWinners.push({
          playerId: p.id,
          playerName: p.name,
          roleId: "executioner",
          roleName: ROLE_REGISTRY.executioner.name,
          objective: quota > 1 ? `Saw all ${quota} marked targets condemned by daytime council votes while surviving.` : `Saw their marked target (${votedPlayer?.name ?? "target"}) voted out.`
        });
      }
    }
  }
  let hasAnyAssassin = false;
  let aliveAssassin = false;
  let aliveImposters = 0;
  let aliveOthers = 0;
  for (const p of players) {
    const rec = roles.get(p.id);
    if (!rec) continue;
    const isAssassin = rec.roleId === "assassin";
    if (isAssassin) {
      hasAnyAssassin = true;
      if (p.isAlive) aliveAssassin = true;
    }
    if (!p.isAlive) continue;
    const faction = ROLE_REGISTRY[rec.roleId].faction;
    if (faction === "imposter") {
      aliveImposters += 1;
    } else {
      aliveOthers += 1;
    }
  }
  let isGameOver = false;
  let winningFaction = "none";
  let reason = "";
  if (hasAnyAssassin && !aliveAssassin) {
    isGameOver = true;
    winningFaction = "crew";
    reason = "The Assassin has been eliminated. The Crew claims victory.";
  } else if (aliveImposters === 0) {
    isGameOver = true;
    winningFaction = "crew";
    reason = "Every Imposter has been eliminated. The Crew survives the night.";
  } else if (aliveImposters >= aliveOthers) {
    isGameOver = true;
    winningFaction = "imposter";
    reason = "Imposters have reached parity with the remaining guests.";
  }
  if (isGameOver) {
    for (const p of players) {
      const rec = roles.get(p.id);
      if (p.isAlive && rec?.roleId === "survivor" && !hasWinner(p.id)) {
        independentWinners.push({
          playerId: p.id,
          playerName: p.name,
          roleId: "survivor",
          roleName: ROLE_REGISTRY.survivor.name,
          objective: "Remained alive until the gathering concluded."
        });
      }
    }
  }
  return {
    isGameOver,
    winningFaction,
    reason,
    independentWinners,
    jokerJustWonPlayerId,
    executionerJustWonPlayerIds: executionerJustWonPlayerIds.length > 0 ? executionerJustWonPlayerIds : void 0,
    executionerProgressUpdates: executionerProgressUpdates.length > 0 ? executionerProgressUpdates : void 0
  };
}
function buildVictorySummary(params) {
  const { players, roles, result, totalDays, endedAt } = params;
  const indepSet = new Set(result.independentWinners.map((w) => w.playerId));
  const fullRoster = players.map((p) => {
    const rec = roles.get(p.id);
    const roleId = rec?.roleId ?? "crew_member";
    const def = ROLE_REGISTRY[roleId];
    const won = def.faction === result.winningFaction || indepSet.has(p.id);
    return {
      playerId: p.id,
      playerName: p.name,
      avatar: p.avatar,
      roleId,
      roleName: def.name,
      faction: def.faction,
      isAlive: p.isAlive,
      won,
      ...p.eliminationReason ? { eliminationReason: p.eliminationReason } : {},
      ...p.eliminatedDay !== void 0 ? { eliminatedDay: p.eliminatedDay } : {}
    };
  });
  const winners = fullRoster.filter((r) => r.won).map((r) => ({
    playerId: r.playerId,
    playerName: r.playerName,
    roleId: r.roleId,
    roleName: r.roleName,
    faction: r.faction
  }));
  return {
    winningFaction: result.winningFaction,
    reason: result.reason,
    independentWinners: result.independentWinners,
    winners,
    fullRoster,
    endedAt,
    totalDays
  };
}

// game/narration/narratorTemplates.ts
var SIGNIFICANT_CREW_ROLES = /* @__PURE__ */ new Set([
  "detective",
  "doctor",
  "sheriff",
  "bodyguard",
  "tracker",
  "psychic",
  "mayor"
]);
function isSignificantCrewRole(roleId) {
  return Boolean(roleId && SIGNIFICANT_CREW_ROLES.has(roleId));
}
var NIGHT_INTRO_LINES = [
  [
    "The town falls silent.",
    "Night has arrived. The streets are empty.",
    "Behind closed doors, decisions are being made."
  ],
  [
    "Lanterns dim along the cobblestone square.",
    "The heavy oak doors are drawn shut.",
    "Keep your eyes lowered. Listen only to your own breath."
  ],
  [
    "A cold hush settles over the manor.",
    "Everyone claims to sleep beneath the same roof.",
    "Only the walls know what stirs after hours."
  ]
];
var NEUTRAL_NIGHT_WHISPERS = [
  [
    "A moment passes. Somewhere in the darkness, a decision is being made.",
    "Do not look around the room."
  ],
  [
    "The night continues. No one knows what is happening beyond their own walls.",
    "Patience reveals what haste conceals."
  ],
  [
    "Footsteps linger in the corridor, then vanish into silence.",
    "Wait quietly until dawn reaches the glass."
  ],
  [
    "A candle flickers against an unseen draft.",
    "Trust no glance. Trust no whisper."
  ],
  [
    "Minutes stretch like shadows across the hall.",
    "Someone is awake. Someone is waiting."
  ]
];
function createPublicNarratorEvent(params) {
  return {
    id: params.id,
    type: params.type,
    title: params.title,
    lines: params.lines,
    scene: params.scene,
    dayNumber: params.dayNumber,
    phase: params.phase,
    timestamp: params.timestamp ?? Date.now(),
    ...params.templateKey ? { templateKey: params.templateKey } : {},
    ...params.templateParams ? { templateParams: params.templateParams } : {},
    ...params.audioKey ? { audioKey: params.audioKey } : {},
    ...params.keyCrewLoss ? { keyCrewLoss: true } : {}
  };
}
function buildLobbyNarration(id, roomCode) {
  return createPublicNarratorEvent({
    id,
    type: "system",
    title: "After Hours",
    lines: [
      `Room ${roomCode} is open for invited guests.`,
      "Take your seat, choose an emblem, and mark yourself ready."
    ],
    scene: "manor_night",
    dayNumber: 0,
    phase: "LOBBY",
    templateKey: "lobby_open",
    templateParams: { roomCode },
    audioKey: "lobby_welcome"
  });
}
function buildRoleAssignmentNarration(id) {
  return createPublicNarratorEvent({
    id,
    type: "phase_change",
    title: "The Envelopes Are Sealed",
    lines: [
      "Every guest has received a private identity.",
      "Shield your screen before revealing your card. Hide it again when finished."
    ],
    scene: "manor_night",
    dayNumber: 1,
    phase: "ROLE_ASSIGNMENT",
    templateKey: "role_assignment",
    audioKey: "role_assignment"
  });
}
function buildRoleBriefingNarration(id) {
  return createPublicNarratorEvent({
    id,
    type: "phase_change",
    title: "Role Briefing",
    lines: [
      "Review your secret identity, ability, and objective in private.",
      "When every guest confirms they are ready, the first night begins."
    ],
    scene: "manor_night",
    dayNumber: 1,
    phase: "ROLE_BRIEFING",
    templateKey: "role_briefing",
    audioKey: "role_briefing"
  });
}
function getNightIntroVariantIndex(dayNumber) {
  const safeDay = Number.isFinite(dayNumber) && dayNumber >= 1 ? Math.floor(dayNumber) : 1;
  return (safeDay - 1) % NIGHT_INTRO_LINES.length;
}
function buildNightIntroNarration(id, dayNumber) {
  const variant = getNightIntroVariantIndex(dayNumber);
  return createPublicNarratorEvent({
    id,
    type: "phase_change",
    title: dayNumber === 1 ? "The Town Falls Silent" : `Night ${dayNumber} Descends`,
    lines: NIGHT_INTRO_LINES[variant],
    scene: "manor_night",
    dayNumber,
    phase: "NIGHT_INTRO",
    templateKey: dayNumber === 1 ? "night_intro_first" : "night_intro_repeat",
    templateParams: { dayNumber, variant },
    audioKey: `night_intro_${variant}`
  });
}
function buildNeutralNightActionNarration(id, dayNumber, pulseSeed) {
  const variant = Math.abs(pulseSeed) % NEUTRAL_NIGHT_WHISPERS.length;
  return createPublicNarratorEvent({
    id,
    type: "night_ambient",
    title: "In the Darkness",
    lines: NEUTRAL_NIGHT_WHISPERS[variant],
    scene: "manor_night",
    dayNumber,
    phase: "NIGHT_ACTIONS",
    templateKey: "night_whisper",
    templateParams: { dayNumber, variant },
    audioKey: `night_whisper_${variant}`
  });
}
function buildMorningAnnouncementNarration(id, dayNumber, deaths) {
  if (deaths.length === 0) {
    return createPublicNarratorEvent({
      id,
      type: "morning_report",
      title: `Dawn of Day ${dayNumber}`,
      lines: [
        "The first light reaches the town.",
        "Remarkably, every guest answers the morning bell.",
        "Yet the danger has not passed."
      ],
      scene: "morning_fog",
      dayNumber,
      phase: "MORNING_ANNOUNCEMENT",
      templateKey: "morning_peaceful",
      templateParams: { dayNumber },
      audioKey: "morning_peaceful"
    });
  }
  const lines = [
    "The first light reaches the town. But not everyone survived the night."
  ];
  let hasKeyCrewLoss = false;
  for (const d of deaths) {
    if (d.reason === "bodyguard_sacrifice") {
      lines.push(
        d.revealedRoleName ? `${d.name} fell shielding another soul in the dark. Revealed identity: ${d.revealedRoleName}.` : `${d.name} fell shielding another soul in the dark.`
      );
    } else {
      lines.push(
        d.revealedRoleName ? `${d.name} did not wake. Revealed identity: ${d.revealedRoleName}.` : `${d.name} did not wake.`
      );
      if (d.significance === "key_crew_loss") {
        hasKeyCrewLoss = true;
      }
    }
  }
  if (hasKeyCrewLoss) {
    lines.push("A key member of the crew has been assassinated. Their absence may change everything.");
  }
  return createPublicNarratorEvent({
    id,
    type: "morning_report",
    title: `Dawn of Day ${dayNumber}`,
    lines,
    scene: "morning_fog",
    dayNumber,
    phase: "MORNING_ANNOUNCEMENT",
    templateKey: hasKeyCrewLoss ? "morning_key_crew_loss" : "morning_deaths",
    templateParams: { dayNumber, deathCount: deaths.length, keyCrewLoss: hasKeyCrewLoss },
    audioKey: hasKeyCrewLoss ? "morning_key_crew_loss" : "morning_deaths",
    keyCrewLoss: hasKeyCrewLoss
  });
}
function buildDiscussionNarration(id, dayNumber) {
  return createPublicNarratorEvent({
    id,
    type: "phase_change",
    title: "The Council Gathers",
    lines: [
      "Share what you dare. Question every silence.",
      "When the bell sounds, every living guest will cast one secret ballot."
    ],
    scene: "morning_fog",
    dayNumber,
    phase: "DISCUSSION",
    templateKey: "discussion_start",
    templateParams: { dayNumber },
    audioKey: "discussion_start"
  });
}
function buildVotingNarration(id, dayNumber) {
  return createPublicNarratorEvent({
    id,
    type: "phase_change",
    title: "Cast Your Ballot",
    lines: [
      "The candles burn low across the council table.",
      "Your ballot is final and sealed in private. Only the verdict will be announced."
    ],
    scene: "voting_hall",
    dayNumber,
    phase: "VOTING",
    templateKey: "voting_start",
    templateParams: { dayNumber },
    audioKey: "voting_start"
  });
}
function buildExecutionNarration(id, dayNumber, eliminated, wasTie) {
  if (!eliminated) {
    return createPublicNarratorEvent({
      id,
      type: "vote_outcome",
      title: wasTie ? "A Divided Council" : "No Verdict Reached",
      lines: wasTie ? [
        "The ballots are counted. The council stands evenly divided.",
        "No one leaves the hall tonight."
      ] : [
        "The ballots fall silent without a decisive condemnation.",
        "No one is eliminated today."
      ],
      scene: "voting_hall",
      dayNumber,
      phase: "EXECUTION",
      templateKey: wasTie ? "execution_tie" : "execution_none",
      templateParams: { dayNumber },
      audioKey: wasTie ? "execution_tie" : "execution_none"
    });
  }
  return createPublicNarratorEvent({
    id,
    type: "elimination",
    title: "The Verdict Is Sealed",
    lines: eliminated.revealedRoleName ? [
      `The council has spoken. ${eliminated.name} is escorted from the hall.`,
      `Revealed identity: ${eliminated.revealedRoleName}.`
    ] : [
      `The council has spoken. ${eliminated.name} is escorted from the hall.`,
      "Their true allegiance remains shrouded."
    ],
    scene: "voting_hall",
    dayNumber,
    phase: "EXECUTION",
    templateKey: "execution_eliminated",
    templateParams: { dayNumber, name: eliminated.name },
    audioKey: "execution_eliminated"
  });
}
function buildPauseNarration(id, pausedByName, dayNumber, phase) {
  return createPublicNarratorEvent({
    id,
    type: "pause",
    title: "The Story Can Wait.",
    lines: [
      "The night is temporarily suspended. Gather your thoughts. The story will continue when everyone is ready.",
      `Paused by ${pausedByName}.`
    ],
    scene: "paused_hour",
    dayNumber,
    phase,
    templateKey: "pause",
    templateParams: { pausedByName },
    audioKey: "pause_cue"
  });
}
function buildGameOverNarration(id, winningFaction, reason, dayNumber) {
  const title = winningFaction === "crew" ? "Dawn Belongs to the Living" : winningFaction === "imposter" ? "The Shadows Claim the Manor" : "The Iron Gates Open";
  return createPublicNarratorEvent({
    id,
    type: "game_over",
    title,
    lines: [reason, "The truth of every sealed envelope is now revealed."],
    scene: "game_over",
    dayNumber,
    phase: "GAME_OVER",
    templateKey: winningFaction === "crew" ? "game_over_crew" : winningFaction === "imposter" ? "game_over_imposter" : "game_over_none",
    templateParams: { dayNumber, winningFaction },
    audioKey: winningFaction === "crew" ? "game_over_crew" : winningFaction === "imposter" ? "game_over_imposter" : "game_over_none"
  });
}

// server/gameManager.ts
var ROOM_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
function generateRoomCode() {
  const bytes = crypto.randomBytes(6);
  let code = "";
  for (let i = 0; i < 6; i++) {
    code += ROOM_CODE_ALPHABET[bytes[i] % ROOM_CODE_ALPHABET.length];
  }
  return code;
}
function generateToken() {
  return crypto.randomBytes(32).toString("hex");
}
function hashToken(token) {
  return crypto.createHash("sha256").update(token).digest("hex");
}
function safeTokenEqual(aHash, bHash) {
  const aBuf = Buffer.from(aHash, "hex");
  const bBuf = Buffer.from(bHash, "hex");
  if (aBuf.length !== bBuf.length) return false;
  return crypto.timingSafeEqual(aBuf, bBuf);
}
function secureRandomFloat() {
  return crypto.randomBytes(4).readUInt32BE(0) / 4294967296;
}
var SOCIAL_CHANNELS = ["lobby", "public", "imposter", "ghost"];
function createEmptyBotChainLengths() {
  return { lobby: 0, public: 0, imposter: 0, ghost: 0 };
}
function createEmptyObservedHumanMessageIds() {
  return { lobby: null, public: null, imposter: null, ghost: null };
}
var ROOM_BOT_MIN_GAP_MS = 1800;
var MAX_BOT_CHAIN_LENGTH = 2;
var MAX_RECENT_OWN_BODIES = 12;
var DEFAULT_HOST_DISCONNECT_GRACE_MS = 6e4;
var DEFAULT_PLAYER_DISCONNECT_GRACE_MS = 6e4;
var AfterHoursGameManager = class {
  constructor(persistence2, options) {
    this.roomsById = /* @__PURE__ */ new Map();
    this.roomIdByCode = /* @__PURE__ */ new Map();
    this.listeners = /* @__PURE__ */ new Set();
    this.movementListeners = /* @__PURE__ */ new Set();
    this.movementManager = new MovementManager();
    this.lastMovementPhaseByRoom = /* @__PURE__ */ new Map();
    this.nextMovementBroadcastAtByRoom = /* @__PURE__ */ new Map();
    this.schedulerHandle = null;
    this.movementSchedulerHandle = null;
    this.eventCounter = 0;
    this.writeChains = /* @__PURE__ */ new Map();
    this.botSchedules = /* @__PURE__ */ new Map();
    this.botSocialStates = /* @__PURE__ */ new Map();
    this.inFlightNightActionKeys = /* @__PURE__ */ new Set();
    this.lastPersistError = null;
    this.persistence = persistence2 ?? null;
    const envGrace = Number(process.env.HOST_DISCONNECT_GRACE_MS);
    const configured = options?.hostDisconnectGraceMs ?? (Number.isFinite(envGrace) && envGrace > 0 ? envGrace : DEFAULT_HOST_DISCONNECT_GRACE_MS);
    this.hostDisconnectGraceMs = Math.max(0, configured);
    const envPlayerGrace = Number(process.env.PLAYER_DISCONNECT_GRACE_MS);
    const configuredPlayerGrace = options?.playerDisconnectGraceMs ?? (Number.isFinite(envPlayerGrace) && envPlayerGrace > 0 ? envPlayerGrace : DEFAULT_PLAYER_DISCONNECT_GRACE_MS);
    this.playerDisconnectGraceMs = Math.max(0, configuredPlayerGrace);
  }
  getHostDisconnectGraceMs() {
    return this.hostDisconnectGraceMs;
  }
  getPlayerDisconnectGraceMs() {
    return this.playerDisconnectGraceMs;
  }
  getAbandonedVoterIds(room) {
    if (!room.abandonedVoterIds) {
      room.abandonedVoterIds = /* @__PURE__ */ new Set();
    }
    return room.abandonedVoterIds;
  }
  getNightSkippedPromptIds(room) {
    if (!room.nightSkippedPromptIds) {
      room.nightSkippedPromptIds = /* @__PURE__ */ new Set();
    }
    return room.nightSkippedPromptIds;
  }
  getSkippedNightActionKeys(nightQueue, skippedPrompts) {
    const keys = /* @__PURE__ */ new Set();
    for (const item of nightQueue) {
      if (item.skipped || skippedPrompts?.has(item.promptId)) {
        keys.add(`${item.actorId}:${item.actionType}`);
      }
    }
    return keys;
  }
  getPersistenceMode() {
    return this.persistence ? this.persistence.mode : "none";
  }
  getLastPersistError() {
    return this.lastPersistError;
  }
  getActiveRoomCount() {
    return this.roomsById.size;
  }
  nextId(prefix) {
    this.eventCounter += 1;
    return `${prefix}-${Date.now()}-${this.eventCounter}`;
  }
  onRoomUpdate(listener) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
  onMovementUpdate(listener) {
    this.movementListeners.add(listener);
    return () => this.movementListeners.delete(listener);
  }
  getMovementManager() {
    return this.movementManager;
  }
  getMovementSnapshot(room, now = Date.now(), viewer) {
    if (room.settings.gameMode !== "3d" || !this.roomsById.has(room.id)) return null;
    this.lastMovementPhaseByRoom.set(room.id, room.phase);
    return this.movementManager.buildSnapshot(room, now, viewer);
  }
  filterMovementMessageForViewer(room, message, viewerPlayerId, isDisplayMode) {
    if (room.settings.gameMode !== "3d" || !this.roomsById.has(room.id)) return null;
    return this.movementManager.filterMessageForViewer(room, message, viewerPlayerId, isDisplayMode);
  }
  submitMovementInput(session, input, now = Date.now()) {
    if (session.isDisplayMode || !session.player) {
      return { ok: false, reason: "Display sockets cannot submit movement input." };
    }
    if (session.room.settings.gameMode !== "3d" || !this.roomsById.has(session.room.id)) {
      return { ok: false, reason: "Movement is disabled for this room." };
    }
    return this.movementManager.applyHumanInput(session.room, session.player.id, input, now);
  }
  emitMovement(roomId, message) {
    if (!message || this.movementListeners.size === 0) return;
    for (const listener of this.movementListeners) {
      listener(roomId, message);
    }
  }
  syncMovementPhase(room, now = Date.now()) {
    if (room.settings.gameMode !== "3d" || !this.roomsById.has(room.id)) return;
    const prev = this.lastMovementPhaseByRoom.get(room.id);
    if (prev === room.phase) return;
    this.lastMovementPhaseByRoom.set(room.id, room.phase);
    const delta = this.movementManager.onPhaseTransition(room, now);
    this.emitMovement(room.id, delta);
  }
  submitGhostTask(session, payload, now = Date.now()) {
    const room = session.room;
    if (session.isDisplayMode || !session.player) {
      return { ok: false, status: 403, error: "Only eliminated participants can complete ghost tasks." };
    }
    const actor = this.movementManager.getActorState(room.id, session.player.id);
    const res = submitGhostTaskAction(room, session.player, {
      taskId: payload.taskId,
      answer: payload.answer,
      idempotencyKey: payload.idempotencyKey,
      actorPosition: actor ? { x: actor.x, z: actor.z, zone: actor.zone } : null,
      isDisplayMode: session.isDisplayMode,
      now
    });
    if (!res.ok) return res;
    if (res.newlyUnlockedClue) {
      this.pushNarrator(room, {
        id: this.nextId("nar"),
        type: "system",
        title: `The Forgotten Evidence \xB7 ${res.newlyUnlockedClue.title}`,
        lines: [res.newlyUnlockedClue.text],
        scene: room.phase === "MORNING_ANNOUNCEMENT" ? "morning_fog" : "voting_hall",
        timestamp: now,
        dayNumber: room.dayNumber,
        phase: room.phase
      });
    }
    if (!res.alreadyProcessed) {
      this.emit(room);
    }
    return {
      ok: true,
      alreadyProcessed: res.alreadyProcessed,
      completedUnits: res.completedUnits,
      maxUnits: res.maxUnits,
      clueUnlocked: Boolean(res.newlyUnlockedClue)
    };
  }
  processGhostBots(room, now = Date.now()) {
    if (room.settings.gameMode !== "3d" || room.pause.isPaused) return;
    if (room.phase === "LOBBY" || room.phase === "GAME_OVER") return;
    for (const p of room.players.values()) {
      if (!p.isBot || p.isAlive) continue;
      if (room.phase === "EXECUTION" && room.judgment?.exilePlayerId === p.id) continue;
      const actor = this.movementManager.getActorState(room.id, p.id);
      if (!actor || actor.zone !== "ghost_realm") continue;
      const next = getNextBotGhostTask(room, p.id, now);
      if (!next) continue;
      this.movementManager.setGhostBotTargetWaypoint(room, p.id, next.waypointId, now);
      if (now < next.task.minReadyAt || next.cooldownReadyAt > 0 && now < next.cooldownReadyAt) {
        continue;
      }
      if (actor.nodeId === next.waypointId || actor.speed === 0) {
        this.submitGhostTask(
          { room, player: p, isDisplayMode: false },
          {
            taskId: next.task.taskId,
            answer: next.task.solution,
            idempotencyKey: `bot-gt-${next.task.taskId}`
          },
          now
        );
      }
    }
  }
  processMovement(room, now = Date.now()) {
    if (room.settings.gameMode !== "3d" || !this.roomsById.has(room.id)) return;
    if (room.pause.isPaused) {
      this.movementManager.onPauseChanged(room, now);
      return;
    }
    this.lastMovementPhaseByRoom.set(room.id, room.phase);
    const delta = this.movementManager.tickRoom(room, now, { collectDelta: true });
    if (delta && delta.updates.length > 0) {
      this.emitMovement(room.id, delta);
      this.nextMovementBroadcastAtByRoom.set(room.id, now + MOVEMENT_BROADCAST_INTERVAL_MS);
    }
    this.processGhostBots(room, now);
  }
  processScheduledMovementRoom(room, now) {
    if (room.settings.gameMode !== "3d" || !this.roomsById.has(room.id)) return;
    if (room.pause.isPaused) {
      this.movementManager.onPauseChanged(room, now);
      return;
    }
    const prevPhase = this.lastMovementPhaseByRoom.get(room.id);
    const phaseChanged = prevPhase !== room.phase;
    const nextDue = this.nextMovementBroadcastAtByRoom.get(room.id) ?? 0;
    const collectDelta = phaseChanged || now >= nextDue;
    this.lastMovementPhaseByRoom.set(room.id, room.phase);
    const delta = this.movementManager.tickRoom(room, now, { collectDelta });
    if (collectDelta) {
      if (delta && delta.updates.length > 0) {
        this.emitMovement(room.id, delta);
        const advancedNext = nextDue > 0 && now - nextDue < MOVEMENT_BROADCAST_INTERVAL_MS ? nextDue + MOVEMENT_BROADCAST_INTERVAL_MS : now + MOVEMENT_BROADCAST_INTERVAL_MS;
        this.nextMovementBroadcastAtByRoom.set(room.id, advancedNext);
      } else {
        this.nextMovementBroadcastAtByRoom.delete(room.id);
      }
    }
    this.processGhostBots(room, now);
  }
  cleanupRoom(roomId) {
    const room = this.roomsById.get(roomId);
    if (room) {
      this.roomIdByCode.delete(room.code);
      this.roomsById.delete(roomId);
    }
    this.clearBotSchedulesForRoom(roomId);
    this.movementManager.cleanupRoom(roomId);
    this.lastMovementPhaseByRoom.delete(roomId);
    this.nextMovementBroadcastAtByRoom.delete(roomId);
    this.writeChains.delete(roomId);
  }
  serializeRoom(room) {
    const privateEvents = [];
    for (const [playerId, list] of room.privateEvents.entries()) {
      for (const ev of list) {
        privateEvents.push({ playerId, event: ev });
      }
    }
    return {
      id: room.id,
      sessionId: room.sessionId,
      code: room.code,
      createdAt: room.createdAt,
      phase: room.phase,
      dayNumber: room.dayNumber,
      revision: room.revision,
      recoveryLockVersion: room.recoveryLockVersion,
      phaseStartedAt: room.phaseStartedAt,
      phaseDeadlineAt: room.phaseDeadlineAt,
      cameFromMorning: room.cameFromMorning,
      settings: room.settings,
      players: Array.from(room.players.values()).map((p) => ({ ...p })),
      displayTokenHashes: Array.from(room.displayTokenHashes),
      roles: Array.from(room.roles.values()).map((r) => ({
        ...r,
        ...r.executionerTargetIds ? { executionerTargetIds: [...r.executionerTargetIds] } : {},
        ...r.executionerCompletedTargetIds ? { executionerCompletedTargetIds: [...r.executionerCompletedTargetIds] } : {}
      })),
      pause: { ...room.pause },
      narrator: room.narrator,
      narratorHistory: [...room.narratorHistory],
      privateEvents,
      nightQueue: room.nightQueue.map((q) => ({ ...q })),
      nightQueueIndex: room.nightQueueIndex,
      nightStepDeadlineAt: room.nightStepDeadlineAt,
      nightActions: room.nightActions.map((a) => ({ ...a })),
      nightPulseCounter: room.nightPulseCounter,
      nightSilenceIds: Array.from(room.nightSilenceIds),
      lastNightSummaryClue: room.lastNightSummaryClue,
      votes: Array.from(room.votes.values()).map((v) => ({ ...v })),
      lastVoteSummary: room.lastVoteSummary ? {
        ...room.lastVoteSummary,
        ...room.lastVoteSummary.candidateResults ? {
          candidateResults: room.lastVoteSummary.candidateResults.map((c) => ({ ...c }))
        } : {}
      } : void 0,
      independentWinners: room.independentWinners.map((w) => ({ ...w })),
      victory: room.victory ? { ...room.victory } : null,
      chat: {
        lobby: [...room.chat.lobby],
        public: [...room.chat.public],
        imposter: [...room.chat.imposter],
        ghost: [...room.chat.ghost]
      },
      idempotencyKeys: Array.from(room.idempotencyKeys).slice(-250),
      hostDisconnectedAt: room.hostDisconnectedAt,
      pendingAdvanceAfterSubmitTimer: room.pendingAdvanceAfterSubmitTimer ?? null,
      judgment: room.judgment ? { ...room.judgment } : null,
      ...room.phase !== "LOBBY" && room.ghostEnteredPlayerIds && room.ghostEnteredPlayerIds.size > 0 ? {
        ghostRealmState: {
          matchId: room.ghostEnteredMatchId ?? room.matchId ?? "m1",
          ghostPlayerIds: Array.from(room.ghostEnteredPlayerIds)
        }
      } : {},
      ...serializeGhostEvidenceState(room) ? { ghostEvidenceState: serializeGhostEvidenceState(room) } : {},
      isQaBotMatch: Boolean(room.hasBotParticipants),
      botLanguage: normalizeBotLanguage(room.botLanguage)
    };
  }
  hydrateRoom(snapshot) {
    const players = /* @__PURE__ */ new Map();
    const usedNames = /* @__PURE__ */ new Set();
    for (const p of snapshot.players) {
      if (p.isBot) continue;
      if (players.has(p.id)) continue;
      usedNames.add(p.name.trim().toLowerCase());
      players.set(p.id, { ...p });
    }
    for (const p of snapshot.players) {
      if (!p.isBot) continue;
      if (players.has(p.id)) continue;
      const profile = p.botProfile === "defensive" || p.botProfile === "aggressive" || p.botProfile === "random" ? p.botProfile : "random";
      const difficulty = normalizeBotDifficulty(p.botDifficulty);
      const personality = isValidBotPersonality(p.botPersonality) ? p.botPersonality : defaultPersonalityForProfile(profile);
      let safeName = p.name;
      if (!safeName.trim() || usedNames.has(safeName.trim().toLowerCase())) {
        safeName = pickNextBotName(usedNames);
      }
      usedNames.add(safeName.trim().toLowerCase());
      players.set(p.id, {
        ...p,
        name: safeName,
        isBot: true,
        isHost: false,
        isReady: true,
        isConnected: true,
        botProfile: profile,
        botDifficulty: difficulty,
        botPersonality: personality
      });
    }
    const roles = /* @__PURE__ */ new Map();
    for (const r of snapshot.roles) {
      roles.set(r.playerId, {
        ...r,
        ...r.executionerTargetIds ? { executionerTargetIds: [...r.executionerTargetIds] } : {},
        ...r.executionerCompletedTargetIds ? { executionerCompletedTargetIds: [...r.executionerCompletedTargetIds] } : {}
      });
    }
    const privateEvents = /* @__PURE__ */ new Map();
    for (const item of snapshot.privateEvents) {
      const list = privateEvents.get(item.playerId) ?? [];
      list.push(item.event);
      privateEvents.set(item.playerId, list);
    }
    const votes = /* @__PURE__ */ new Map();
    for (const v of snapshot.votes) {
      votes.set(v.voterId, { ...v });
    }
    const nightQueue = snapshot.nightQueue.map((q) => ({ ...q }));
    const nightSkippedPromptIds = new Set(
      nightQueue.filter((q) => q.skipped).map((q) => q.promptId)
    );
    const skippedActionKeys = this.getSkippedNightActionKeys(nightQueue, nightSkippedPromptIds);
    const shouldNormalizeNightActions = snapshot.phase === "NIGHT_ACTIONS" || snapshot.phase === "NIGHT_RESOLUTION";
    const nightActions = snapshot.nightActions.filter((a) => {
      if (!shouldNormalizeNightActions || a.nightNumber !== snapshot.dayNumber) {
        return true;
      }
      return !a.skipped && !skippedActionKeys.has(`${a.actorId}:${a.actionType}`);
    }).map((a) => ({ ...a }));
    const defaultSettings = createDefaultSettings();
    const rawSettings = { ...snapshot.settings ?? {} };
    delete rawSettings._ghost_realm_state;
    delete rawSettings._ghost_evidence_state;
    delete rawSettings.qa_bots;
    delete rawSettings.qa_bot_match;
    delete rawSettings.qa_bot_language;
    const hydratedSettings = {
      ...defaultSettings,
      ...rawSettings,
      gameMode: normalizeGameMode(rawSettings.gameMode)
    };
    let hydratedJudgment = snapshot.judgment ? { ...snapshot.judgment } : null;
    if (!hydratedJudgment && snapshot.phase === "EXECUTION" && hydratedSettings.gameMode === "3d") {
      const elimId = snapshot.lastVoteSummary?.eliminatedPlayerId ?? null;
      const totalMs = elimId ? VOTING_RESULTS_REVEAL_MS + EXILE_CINEMATIC_MS : VOTING_RESULTS_REVEAL_MS;
      const refNow = snapshot.pause.isPaused && snapshot.pause.pausedAt !== null ? snapshot.pause.pausedAt : null;
      const endAt = refNow !== null && snapshot.pause.pausedRemainingMs !== null ? refNow + Math.max(0, snapshot.pause.pausedRemainingMs) : snapshot.phaseDeadlineAt ?? snapshot.phaseStartedAt + totalMs;
      const startAt = endAt - totalMs;
      const resultsEndedAt = startAt + VOTING_RESULTS_REVEAL_MS;
      const evalAt = refNow ?? Date.now();
      hydratedJudgment = {
        eventId: `judgment-${snapshot.sessionId}-d${snapshot.dayNumber}-${elimId ?? "none"}`,
        stage: elimId && evalAt >= resultsEndedAt ? "exile" : "results",
        resultsStartedAt: startAt,
        resultsEndsAt: resultsEndedAt,
        exileStartsAt: elimId ? resultsEndedAt : null,
        exileEndsAt: elimId ? endAt : null,
        exileDurationMs: elimId ? EXILE_CINEMATIC_MS : 0,
        exilePlayerId: elimId
      };
    }
    return {
      id: snapshot.id,
      sessionId: snapshot.sessionId,
      code: snapshot.code,
      createdAt: snapshot.createdAt,
      phase: snapshot.phase,
      dayNumber: snapshot.dayNumber,
      revision: snapshot.revision,
      recoveryLockVersion: snapshot.recoveryLockVersion,
      phaseStartedAt: snapshot.phaseStartedAt,
      phaseDeadlineAt: snapshot.phaseDeadlineAt,
      cameFromMorning: snapshot.cameFromMorning,
      settings: hydratedSettings,
      players,
      displayTokenHashes: new Set(snapshot.displayTokenHashes),
      roles,
      pause: { ...snapshot.pause },
      narrator: snapshot.narrator,
      narratorHistory: [...snapshot.narratorHistory],
      privateEvents,
      nightQueue,
      nightQueueIndex: snapshot.nightQueueIndex,
      nightStepDeadlineAt: snapshot.nightStepDeadlineAt,
      nightActions,
      nightPulseCounter: snapshot.nightPulseCounter,
      nightSilenceIds: new Set(snapshot.nightSilenceIds),
      lastNightSummaryClue: snapshot.lastNightSummaryClue,
      votes,
      lastVoteSummary: snapshot.lastVoteSummary ? {
        ...snapshot.lastVoteSummary,
        ...snapshot.lastVoteSummary.candidateResults ? {
          candidateResults: snapshot.lastVoteSummary.candidateResults.map((c) => ({ ...c }))
        } : {}
      } : void 0,
      independentWinners: snapshot.independentWinners.map((w) => ({ ...w })),
      victory: snapshot.victory ? { ...snapshot.victory } : null,
      chat: {
        lobby: [...snapshot.chat.lobby],
        public: [...snapshot.chat.public],
        imposter: [...snapshot.chat.imposter],
        ghost: [...snapshot.chat.ghost]
      },
      idempotencyKeys: new Set(snapshot.idempotencyKeys),
      hostDisconnectedAt: snapshot.hostDisconnectedAt,
      pendingAdvanceAfterSubmitTimer: snapshot.pendingAdvanceAfterSubmitTimer,
      judgment: hydratedJudgment,
      ghostEnteredMatchId: snapshot.ghostRealmState?.matchId ?? "m1",
      ghostEnteredPlayerIds: (() => {
        const set = new Set(snapshot.ghostRealmState?.ghostPlayerIds ?? []);
        if (snapshot.phase !== "LOBBY" && snapshot.phase !== "GAME_OVER") {
          for (const p of players.values()) {
            if (!p.isAlive && !(snapshot.phase === "EXECUTION" && hydratedJudgment?.exilePlayerId === p.id)) {
              set.add(p.id);
            }
          }
        }
        if (snapshot.phase === "LOBBY") set.clear();
        return set;
      })(),
      hasBotParticipants: Boolean(snapshot.isQaBotMatch),
      botLanguage: normalizeBotLanguage(snapshot.botLanguage),
      nightSkippedPromptIds,
      ghostEvidence: snapshot.phase === "LOBBY" ? null : hydrateGhostEvidenceState(snapshot.ghostEvidenceState)
    };
  }
  /**
   * Serializes writes per room so concurrent updates never overwrite newer state out-of-order.
   */
  persistRoom(room) {
    if (!this.persistence) return;
    const repo = this.persistence;
    const snapshot = this.serializeRoom(room);
    const prev = this.writeChains.get(room.id) ?? Promise.resolve();
    const next = prev.then(async () => {
      await repo.saveRoomSnapshot(snapshot);
      this.lastPersistError = null;
    }).catch((err) => {
      const message = err instanceof Error ? err.message : String(err);
      this.lastPersistError = message;
      console.error(`[Persistence] Failed saving room ${room.code}:`, message);
    });
    this.writeChains.set(room.id, next);
  }
  /**
   * Persists a room snapshot synchronously inside the room's write chain and rejects
   * if persistence fails so callers can roll back in-memory state cleanly.
   */
  async persistRoomStrict(room) {
    if (!this.persistence) return;
    const repo = this.persistence;
    const snapshot = this.serializeRoom(room);
    const prev = this.writeChains.get(room.id) ?? Promise.resolve();
    let capturedError = null;
    const next = prev.catch(() => void 0).then(async () => {
      try {
        await repo.saveRoomSnapshot(snapshot);
        this.lastPersistError = null;
      } catch (err) {
        capturedError = err;
        const message = err instanceof Error ? err.message : String(err);
        this.lastPersistError = message;
        console.error(`[Persistence] Strict save failed for room ${room.code}:`, message);
      }
    });
    this.writeChains.set(room.id, next);
    await next;
    if (capturedError) {
      throw capturedError;
    }
  }
  async deleteLobbyPlayerStrict(room, playerId) {
    if (!this.persistence) return;
    const repo = this.persistence;
    const prev = this.writeChains.get(room.id) ?? Promise.resolve();
    let capturedError = null;
    const next = prev.catch(() => void 0).then(async () => {
      try {
        await repo.deleteLobbyPlayer(room.id, playerId);
        this.lastPersistError = null;
      } catch (err) {
        capturedError = err;
        const message = err instanceof Error ? err.message : String(err);
        this.lastPersistError = message;
        console.error(`[Persistence] Lobby player delete failed for room ${room.code}:`, message);
      }
    });
    this.writeChains.set(room.id, next);
    await next;
    if (capturedError) {
      throw capturedError;
    }
  }
  broadcastRoom(room) {
    for (const listener of this.listeners) {
      listener(room);
    }
  }
  clearBotSchedulesForRoom(roomId) {
    const prefix = `${roomId}:`;
    for (const key of this.botSchedules.keys()) {
      if (key.startsWith(prefix)) {
        this.botSchedules.delete(key);
      }
    }
    this.botSocialStates.delete(roomId);
  }
  cancelPendingBotSpeechForRoom(roomId) {
    const social = this.botSocialStates.get(roomId);
    if (!social) return;
    for (const entry of social.bots.values()) {
      entry.pendingSpeak = null;
    }
  }
  async flushPendingWrites() {
    await Promise.allSettled(Array.from(this.writeChains.values()));
  }
  /**
   * Safely recovers all active (non-GAME_OVER) rooms on server startup.
   * - Preserves paused matches strictly frozen (never auto-advances!).
   * - Increments recoveryLockVersion to guard against duplicate recovery transitions.
   * - Resets stale sockets (`isConnected = false`) while keeping host ownership intact.
   */
  async recoverFromPersistence(now = Date.now()) {
    if (!this.persistence) {
      return { recoveredRooms: 0, pausedRooms: 0, advancedRooms: 0 };
    }
    const snapshots = await this.persistence.loadActiveRoomSnapshots();
    let recoveredRooms = 0;
    let pausedRooms = 0;
    let advancedRooms = 0;
    for (const snap of snapshots) {
      if (this.roomsById.has(snap.id)) continue;
      const room = this.hydrateRoom(snap);
      room.recoveryLockVersion += 1;
      for (const p of room.players.values()) {
        if (p.isBot) {
          p.isHost = false;
          p.isConnected = true;
          p.disconnectedAt = null;
        } else {
          p.isConnected = false;
          p.disconnectedAt = p.disconnectedAt ?? now;
        }
      }
      this.roomsById.set(room.id, room);
      this.roomIdByCode.set(room.code, room.id);
      recoveredRooms += 1;
      if (room.pause.isPaused) {
        pausedRooms += 1;
        this.persistRoom(room);
        continue;
      }
      const beforePhase = room.phase;
      const beforeNightIdx = room.nightQueueIndex;
      if (room.phase === "NIGHT_ACTIONS" && room.nightStepDeadlineAt && room.nightStepDeadlineAt < now) {
        if (room.pendingAdvanceAfterSubmitTimer && room.pendingAdvanceAfterSubmitTimer <= now) {
          this.tickRoom(room, now, true);
        } else {
          room.nightStepDeadlineAt = null;
          room.phaseDeadlineAt = now + 1e4;
        }
      } else if (room.phase === "NIGHT_ACTIONS" && room.phaseDeadlineAt !== null && room.phaseDeadlineAt <= now) {
        room.nightStepDeadlineAt = null;
        room.phaseDeadlineAt = now + 1e4;
      } else if (room.phaseDeadlineAt && room.phaseDeadlineAt <= now) {
        this.tickRoom(room, now, true);
      } else if (room.phase === "EXECUTION" && room.settings.gameMode === "3d" && room.judgment && room.judgment.stage === "results" && room.judgment.exilePlayerId && room.judgment.exileStartsAt !== null && now >= room.judgment.exileStartsAt) {
        room.judgment.stage = "exile";
        advancedRooms += 1;
      }
      if (room.phase !== beforePhase || room.nightQueueIndex !== beforeNightIdx) {
        advancedRooms += 1;
      }
      this.persistRoom(room);
    }
    return { recoveredRooms, pausedRooms, advancedRooms };
  }
  emit(room) {
    room.revision += 1;
    this.persistRoom(room);
    for (const listener of this.listeners) {
      listener(room);
    }
    this.syncMovementPhase(room);
  }
  getSchedulerState() {
    return {
      gameplayActive: this.schedulerHandle !== null,
      movementActive: this.movementSchedulerHandle !== null,
      trackedBroadcastRooms: this.nextMovementBroadcastAtByRoom.size
    };
  }
  startScheduler() {
    if (!this.schedulerHandle) {
      this.schedulerHandle = setInterval(() => {
        this.tickGameplay(Date.now());
      }, 500);
    }
    if (!this.movementSchedulerHandle) {
      this.movementSchedulerHandle = setInterval(() => {
        this.tickMovement(Date.now());
      }, MOVEMENT_SIM_INTERVAL_MS);
    }
  }
  stopScheduler() {
    if (this.schedulerHandle) {
      clearInterval(this.schedulerHandle);
      this.schedulerHandle = null;
    }
    if (this.movementSchedulerHandle) {
      clearInterval(this.movementSchedulerHandle);
      this.movementSchedulerHandle = null;
    }
  }
  pushNarrator(room, event) {
    room.narrator = event;
    room.narratorHistory.push(event);
    if (room.narratorHistory.length > 40) {
      room.narratorHistory.shift();
    }
  }
  recordIdempotency(room, key) {
    if (!key) return true;
    if (room.idempotencyKeys.has(key)) return false;
    room.idempotencyKeys.add(key);
    if (room.idempotencyKeys.size > 500) {
      const first = room.idempotencyKeys.values().next().value;
      if (first) room.idempotencyKeys.delete(first);
    }
    return true;
  }
  getRoomByCode(codeRaw) {
    const code = codeRaw.trim().toUpperCase();
    const id = this.roomIdByCode.get(code);
    if (!id) return null;
    return this.roomsById.get(id) ?? null;
  }
  getRoomById(id) {
    return this.roomsById.get(id) ?? null;
  }
  authenticateToken(roomCodeOrId, rawToken) {
    if (!rawToken || rawToken.length < 32) return null;
    const tokenHash = hashToken(rawToken);
    const searchRooms = roomCodeOrId ? [this.getRoomByCode(roomCodeOrId) ?? this.getRoomById(roomCodeOrId)].filter(
      (r) => r !== null
    ) : Array.from(this.roomsById.values());
    for (const room of searchRooms) {
      for (const player of room.players.values()) {
        if (player.isBot) continue;
        if (safeTokenEqual(player.tokenHash, tokenHash)) {
          return { room, player, isDisplayMode: false };
        }
      }
      for (const dispHash of room.displayTokenHashes) {
        if (safeTokenEqual(dispHash, tokenHash)) {
          return { room, player: null, isDisplayMode: true };
        }
      }
    }
    return null;
  }
  createRoom(params) {
    const now = params.now ?? Date.now();
    let code = generateRoomCode().toUpperCase();
    let guard = 0;
    while (this.roomIdByCode.has(code) && guard < 20) {
      code = generateRoomCode().toUpperCase();
      guard += 1;
    }
    const roomId = crypto.randomUUID();
    const sessionId = crypto.randomUUID();
    const hostId = crypto.randomUUID();
    const sessionToken = generateToken();
    const host = {
      id: hostId,
      name: params.hostName.trim().slice(0, 24),
      avatar: params.hostAvatar,
      tokenHash: hashToken(sessionToken),
      isHost: true,
      isReady: true,
      isAlive: true,
      isConnected: true,
      seatIndex: 0,
      joinedAt: now,
      lastSeenAt: now
    };
    const settings = createDefaultSettings(params.preset ?? 6, {
      minPlayers: params.minPlayers,
      maxPlayers: params.maxPlayers,
      gameMode: normalizeGameMode(params.gameMode)
    });
    const room = {
      id: roomId,
      sessionId,
      matchId: this.nextId("match"),
      code,
      createdAt: now,
      phase: "LOBBY",
      dayNumber: 0,
      revision: 1,
      recoveryLockVersion: 0,
      phaseStartedAt: now,
      phaseDeadlineAt: null,
      cameFromMorning: false,
      settings,
      players: /* @__PURE__ */ new Map([[hostId, host]]),
      displayTokenHashes: /* @__PURE__ */ new Set(),
      roles: /* @__PURE__ */ new Map(),
      pause: createInitialPauseRecord(),
      narrator: buildLobbyNarration(this.nextId("nar"), code),
      narratorHistory: [],
      privateEvents: /* @__PURE__ */ new Map(),
      nightQueue: [],
      nightQueueIndex: 0,
      nightStepDeadlineAt: null,
      nightActions: [],
      nightPulseCounter: 0,
      nightSilenceIds: /* @__PURE__ */ new Set(),
      lastNightSummaryClue: "The gathering has only just begun.",
      votes: /* @__PURE__ */ new Map(),
      independentWinners: [],
      victory: null,
      chat: { lobby: [], public: [], imposter: [], ghost: [] },
      idempotencyKeys: /* @__PURE__ */ new Set(),
      hostDisconnectedAt: null,
      pendingAdvanceAfterSubmitTimer: null,
      judgment: null,
      ghostEnteredMatchId: "m1",
      ghostEnteredPlayerIds: /* @__PURE__ */ new Set(),
      botLanguage: DEFAULT_BOT_LANGUAGE
    };
    room.narratorHistory.push(room.narrator);
    this.roomsById.set(roomId, room);
    this.roomIdByCode.set(code, roomId);
    this.persistRoom(room);
    return { room, host, sessionToken };
  }
  joinDisplay(roomCode) {
    const room = this.getRoomByCode(roomCode);
    if (!room) return { ok: false, status: 404, error: "Room not found." };
    const displayToken = generateToken();
    room.displayTokenHashes.add(hashToken(displayToken));
    this.persistRoom(room);
    return { ok: true, room, displayToken };
  }
  joinRoom(params) {
    const now = params.now ?? Date.now();
    const room = this.getRoomByCode(params.roomCode);
    if (!room) {
      return { ok: false, status: 404, error: "Room not found. Check the 6-character code." };
    }
    if (room.phase !== "LOBBY" && !room.settings.allowLateJoin) {
      return { ok: false, status: 403, error: "This match is already in progress." };
    }
    if (room.players.size >= room.settings.maxPlayers) {
      return { ok: false, status: 409, error: `This room is full (${room.settings.maxPlayers} players max).` };
    }
    const cleanName = params.name.trim().slice(0, 24);
    if (!cleanName) {
      return { ok: false, status: 400, error: "Please enter a display name." };
    }
    for (const p of room.players.values()) {
      if (p.name.toLowerCase() === cleanName.toLowerCase()) {
        return { ok: false, status: 409, error: "That name is already taken in this room." };
      }
    }
    const usedSeats = new Set(Array.from(room.players.values()).map((p) => p.seatIndex));
    let seatIndex = 0;
    while (usedSeats.has(seatIndex)) seatIndex += 1;
    const playerId = crypto.randomUUID();
    const sessionToken = generateToken();
    const player = {
      id: playerId,
      name: cleanName,
      avatar: params.avatar,
      tokenHash: hashToken(sessionToken),
      isHost: false,
      isReady: false,
      isAlive: true,
      isConnected: true,
      seatIndex,
      joinedAt: now,
      lastSeenAt: now
    };
    room.players.set(playerId, player);
    room.chat.lobby.push({
      id: this.nextId("msg"),
      channel: "lobby",
      senderId: "system",
      senderName: "Room",
      senderAvatar: "seal",
      body: `${player.name} joined the gathering.`,
      timestamp: now,
      isSystem: true
    });
    this.emit(room);
    return { ok: true, room, player, sessionToken };
  }
  setReady(session, ready, now = Date.now()) {
    if (!session.player) return { ok: false, status: 403, error: "Display mode cannot mark ready." };
    const room = session.room;
    if (room.phase === "LOBBY") {
      session.player.isReady = Boolean(ready);
      this.emit(room);
      return { ok: true };
    }
    if (room.phase === "ROLE_BRIEFING") {
      if (room.pause.isPaused) {
        return { ok: false, status: 409, error: "The match is paused." };
      }
      if (!session.player.isAlive) {
        return { ok: false, status: 403, error: "Only eligible living players can confirm briefing readiness." };
      }
      session.player.isReady = true;
      if (this.areAllBriefingPlayersReady(room)) {
        this.enterNightIntro(room, now);
      } else {
        this.emit(room);
      }
      return { ok: true };
    }
    return { ok: false, status: 400, error: "Ready status can only change in the lobby or role briefing." };
  }
  areAllBriefingPlayersReady(room) {
    for (const p of room.players.values()) {
      if (!p.isAlive) continue;
      if (p.isBot) continue;
      if (!p.isReady) return false;
    }
    return true;
  }
  updateSettings(session, patch) {
    if (!session.player?.isHost) {
      return { ok: false, status: 403, error: "Only the host can change room settings." };
    }
    const room = session.room;
    if (room.phase !== "LOBBY") {
      return { ok: false, status: 400, error: "Settings can only be updated in the lobby." };
    }
    const lockedGameMode = normalizeGameMode(room.settings?.gameMode);
    const next = { ...room.settings, gameMode: lockedGameMode };
    if (patch.preset && ROLE_PRESETS[patch.preset]) {
      next.preset = patch.preset;
    }
    if (patch.minPlayers !== void 0) {
      if (typeof patch.minPlayers !== "number" || !Number.isInteger(patch.minPlayers) || patch.minPlayers < SUPPORTED_MIN_PLAYERS || patch.minPlayers > SUPPORTED_MAX_PLAYERS) {
        return {
          ok: false,
          status: 400,
          error: `Minimum players must be between ${SUPPORTED_MIN_PLAYERS} and ${SUPPORTED_MAX_PLAYERS}.`
        };
      }
      next.minPlayers = patch.minPlayers;
    }
    if (patch.maxPlayers !== void 0) {
      if (typeof patch.maxPlayers !== "number" || !Number.isInteger(patch.maxPlayers) || patch.maxPlayers < SUPPORTED_MIN_PLAYERS || patch.maxPlayers > SUPPORTED_MAX_PLAYERS) {
        return {
          ok: false,
          status: 400,
          error: `Maximum players must be between ${SUPPORTED_MIN_PLAYERS} and ${SUPPORTED_MAX_PLAYERS}.`
        };
      }
      next.maxPlayers = patch.maxPlayers;
    }
    if (next.minPlayers > next.maxPlayers) {
      return {
        ok: false,
        status: 400,
        error: "Minimum players cannot exceed maximum players."
      };
    }
    if (next.maxPlayers < room.players.size) {
      return {
        ok: false,
        status: 400,
        error: `Maximum players cannot be lower than the ${room.players.size} players currently in the lobby.`
      };
    }
    const previewCount = Math.max(next.minPlayers, Math.min(next.maxPlayers, room.players.size));
    const balancedPreview = getBalancedRoleCounts(previewCount);
    next.roleCounts = balancedPreview;
    next.enabledRoles = Object.keys(balancedPreview);
    const clamp2 = (val, min, max, fallback) => typeof val === "number" && Number.isFinite(val) ? Math.max(min, Math.min(max, Math.round(val))) : fallback;
    next.discussionDurationSec = clamp2(patch.discussionDurationSec, 30, 600, next.discussionDurationSec);
    next.votingDurationSec = clamp2(patch.votingDurationSec, 20, 300, next.votingDurationSec);
    next.nightActionDurationSec = clamp2(patch.nightActionDurationSec, 15, 120, next.nightActionDurationSec);
    next.morningDurationSec = clamp2(patch.morningDurationSec, 6, 45, next.morningDurationSec);
    next.executionDurationSec = clamp2(patch.executionDurationSec, 6, 45, next.executionDurationSec);
    next.roleRevealDurationSec = clamp2(patch.roleRevealDurationSec, 10, 60, next.roleRevealDurationSec);
    next.nightIntroDurationSec = clamp2(patch.nightIntroDurationSec, 5, 30, next.nightIntroDurationSec);
    if (patch.narratorTextSpeed && ["slow", "normal", "instant"].includes(patch.narratorTextSpeed)) {
      next.narratorTextSpeed = patch.narratorTextSpeed;
    }
    if (typeof patch.revealRoleOnElimination === "boolean") {
      next.revealRoleOnElimination = patch.revealRoleOnElimination;
    }
    if (typeof patch.tieEliminatesNobody === "boolean") {
      next.tieEliminatesNobody = true;
    }
    if (typeof patch.imposterChatEnabled === "boolean") {
      next.imposterChatEnabled = patch.imposterChatEnabled;
    }
    if (typeof patch.allowInstinctCards === "boolean") {
      next.allowInstinctCards = patch.allowInstinctCards;
    }
    if (typeof patch.audioEnabled === "boolean") next.audioEnabled = patch.audioEnabled;
    if (typeof patch.soundEffectsEnabled === "boolean") {
      next.soundEffectsEnabled = patch.soundEffectsEnabled;
    }
    if (typeof patch.captionsEnabled === "boolean") next.captionsEnabled = patch.captionsEnabled;
    next.gameMode = lockedGameMode;
    room.settings = next;
    this.emit(room);
    return { ok: true };
  }
  transferHost(session, targetPlayerId) {
    if (!session.player?.isHost) {
      return { ok: false, status: 403, error: "Only the host can transfer ownership." };
    }
    const target = session.room.players.get(targetPlayerId);
    if (!target) return { ok: false, status: 404, error: "Player not found." };
    if (target.isBot) {
      return { ok: false, status: 400, error: "Host ownership cannot be transferred to a bot player." };
    }
    if (target.id === session.player.id) return { ok: true };
    for (const p of session.room.players.values()) {
      p.isHost = p.id === target.id;
    }
    session.room.hostDisconnectedAt = target.isConnected ? null : Date.now();
    this.emit(session.room);
    return { ok: true };
  }
  /** Safe read-only server configuration interface for Stage 6C conversational engine */
  getRoomBotConfig(room) {
    const bots = {};
    for (const p of room.players.values()) {
      if (!p.isBot) continue;
      const profile = p.botProfile === "defensive" || p.botProfile === "aggressive" || p.botProfile === "random" ? p.botProfile : "random";
      const difficulty = normalizeBotDifficulty(p.botDifficulty);
      const personality = isValidBotPersonality(p.botPersonality) ? p.botPersonality : defaultPersonalityForProfile(profile);
      bots[p.id] = {
        playerId: p.id,
        difficulty,
        personality,
        profile
      };
    }
    return {
      language: normalizeBotLanguage(room.botLanguage),
      bots
    };
  }
  getNextBotName(room) {
    const existingNames = Array.from(room.players.values()).map((p) => p.name);
    return pickNextBotName(existingNames);
  }
  isValidBotProfile(value) {
    return value === "random" || value === "defensive" || value === "aggressive";
  }
  resolveRequestedBotConfig(params) {
    if (params.profile !== void 0 && !this.isValidBotProfile(params.profile)) {
      return { ok: false, status: 400, error: "Invalid bot profile." };
    }
    if (params.difficulty !== void 0 && !isValidBotDifficulty(params.difficulty)) {
      return { ok: false, status: 400, error: "Invalid bot difficulty." };
    }
    if (params.personality !== void 0 && !isValidBotPersonality(params.personality)) {
      return { ok: false, status: 400, error: "Invalid bot personality." };
    }
    const difficulty = params.difficulty ?? DEFAULT_BOT_DIFFICULTY;
    const personality = params.personality ?? defaultPersonalityForProfile(params.profile ?? "random");
    const profile = params.profile ?? deriveProfileFromPersonality(personality);
    return { ok: true, profile, difficulty, personality };
  }
  createBotPlayer(room, config, now, seedOverride) {
    const usedSeats = new Set(Array.from(room.players.values()).map((p) => p.seatIndex));
    let seatIndex = 0;
    while (usedSeats.has(seatIndex)) seatIndex += 1;
    const avatars = ["pocketwatch", "spectacles", "compass", "owl", "key", "chess", "lantern", "seal"];
    const seed = typeof seedOverride === "number" && Number.isFinite(seedOverride) ? seedOverride | 0 : crypto.randomInt(1, 2147483647);
    let botId = crypto.randomUUID();
    while (room.players.has(botId)) {
      botId = crypto.randomUUID();
    }
    return {
      id: botId,
      name: this.getNextBotName(room),
      avatar: avatars[seatIndex % avatars.length],
      // Unrecoverable random hash — never issued to any client and rejected by authenticateToken
      tokenHash: hashToken(crypto.randomBytes(48).toString("hex")),
      isHost: false,
      isReady: true,
      isAlive: true,
      isConnected: true,
      seatIndex,
      joinedAt: now,
      lastSeenAt: now,
      isBot: true,
      botProfile: config.profile,
      botDifficulty: config.difficulty,
      botPersonality: config.personality,
      botSeed: seed,
      botRngState: seed
    };
  }
  async addBots(session, params) {
    if (!session.player || session.isDisplayMode || session.player.isBot || !session.player.isHost) {
      return { ok: false, status: 403, error: "Only the human room host can manage bot players." };
    }
    const room = session.room;
    if (room.phase !== "LOBBY") {
      return { ok: false, status: 400, error: "Bot players can only be added in the lobby." };
    }
    const resolved = this.resolveRequestedBotConfig(params);
    if (!resolved.ok) return resolved;
    const count = Math.max(1, Math.min(20, Math.floor(params.count ?? 1)));
    if (room.players.size + count > room.settings.maxPlayers) {
      return {
        ok: false,
        status: 409,
        error: `Cannot add ${count} bot(s): room capacity is ${room.settings.maxPlayers}.`
      };
    }
    const now = params.now ?? Date.now();
    const prevRevision = room.revision;
    const added = [];
    for (let i = 0; i < count; i++) {
      const bot = this.createBotPlayer(room, resolved, now + i, params.seeds?.[i]);
      if (room.players.has(bot.id)) continue;
      room.players.set(bot.id, bot);
      added.push(bot);
    }
    room.revision += 1;
    try {
      await this.persistRoomStrict(room);
    } catch {
      for (const bot of added) {
        room.players.delete(bot.id);
        this.botSchedules.delete(`${room.id}:${bot.id}`);
        this.botSocialStates.get(room.id)?.bots.delete(bot.id);
      }
      room.revision = prevRevision;
      return { ok: false, status: 500, error: "Unable to save bot players right now. Please try again." };
    }
    this.broadcastRoom(room);
    return { ok: true, addedBotIds: added.map((b) => b.id) };
  }
  async fillBotsToMin(session, params = {}) {
    if (!session.player || session.isDisplayMode || session.player.isBot || !session.player.isHost) {
      return { ok: false, status: 403, error: "Only the human room host can manage bot players." };
    }
    const room = session.room;
    if (room.phase !== "LOBBY") {
      return { ok: false, status: 400, error: "Bot players can only be added in the lobby." };
    }
    const targetCount = Math.min(room.settings.minPlayers, room.settings.maxPlayers);
    const needed = targetCount - room.players.size;
    if (needed <= 0) {
      return { ok: true, addedBotIds: [] };
    }
    return this.addBots(session, {
      profile: params.profile,
      difficulty: params.difficulty,
      personality: params.personality,
      count: needed,
      now: params.now
    });
  }
  async updateBotConfig(session, targetPlayerId, patch) {
    if (!session.player || session.isDisplayMode || session.player.isBot || !session.player.isHost) {
      return { ok: false, status: 403, error: "Only the human room host can manage bot players." };
    }
    const room = session.room;
    if (room.phase !== "LOBBY") {
      return { ok: false, status: 400, error: "Bot settings can only be changed in the lobby." };
    }
    const target = room.players.get(targetPlayerId);
    if (!target) return { ok: false, status: 404, error: "Bot player not found." };
    if (!target.isBot) return { ok: false, status: 400, error: "Selected player is not a bot." };
    if (patch.profile !== void 0 && !this.isValidBotProfile(patch.profile)) {
      return { ok: false, status: 400, error: "Invalid bot profile." };
    }
    if (patch.difficulty !== void 0 && !isValidBotDifficulty(patch.difficulty)) {
      return { ok: false, status: 400, error: "Invalid bot difficulty." };
    }
    if (patch.personality !== void 0 && !isValidBotPersonality(patch.personality)) {
      return { ok: false, status: 400, error: "Invalid bot personality." };
    }
    if (patch.profile === void 0 && patch.difficulty === void 0 && patch.personality === void 0) {
      return { ok: false, status: 400, error: "No bot configuration changes provided." };
    }
    const prevProfile = target.botProfile;
    const prevDifficulty = target.botDifficulty;
    const prevPersonality = target.botPersonality;
    const prevRevision = room.revision;
    if (patch.difficulty !== void 0) {
      target.botDifficulty = patch.difficulty;
    } else if (!isValidBotDifficulty(target.botDifficulty)) {
      target.botDifficulty = DEFAULT_BOT_DIFFICULTY;
    }
    if (patch.personality !== void 0) {
      target.botPersonality = patch.personality;
      target.botProfile = patch.profile ?? deriveProfileFromPersonality(patch.personality);
    } else if (patch.profile !== void 0) {
      target.botProfile = patch.profile;
      target.botPersonality = defaultPersonalityForProfile(patch.profile);
    } else if (!isValidBotPersonality(target.botPersonality)) {
      target.botPersonality = defaultPersonalityForProfile(target.botProfile ?? "random");
    }
    room.revision += 1;
    try {
      await this.persistRoomStrict(room);
    } catch {
      target.botProfile = prevProfile;
      target.botDifficulty = prevDifficulty;
      target.botPersonality = prevPersonality;
      room.revision = prevRevision;
      return { ok: false, status: 500, error: "Unable to update bot settings right now. Please try again." };
    }
    this.broadcastRoom(room);
    return { ok: true };
  }
  async updateBotProfile(session, targetPlayerId, profile) {
    return this.updateBotConfig(session, targetPlayerId, { profile });
  }
  async updateBotLanguage(session, language) {
    if (!session.player || session.isDisplayMode || session.player.isBot || !session.player.isHost) {
      return { ok: false, status: 403, error: "Only the human room host can manage bot players." };
    }
    const room = session.room;
    if (room.phase !== "LOBBY") {
      return { ok: false, status: 400, error: "Bot language can only be changed in the lobby." };
    }
    if (!isValidBotLanguage(language)) {
      return { ok: false, status: 400, error: "Invalid bot language preference." };
    }
    const prevLanguage = room.botLanguage;
    const prevRevision = room.revision;
    room.botLanguage = language;
    room.revision += 1;
    try {
      await this.persistRoomStrict(room);
    } catch {
      room.botLanguage = prevLanguage;
      room.revision = prevRevision;
      return { ok: false, status: 500, error: "Unable to update bot language right now. Please try again." };
    }
    this.broadcastRoom(room);
    return { ok: true };
  }
  async removeBot(session, targetPlayerId) {
    if (!session.player || session.isDisplayMode || session.player.isBot || !session.player.isHost) {
      return { ok: false, status: 403, error: "Only the human room host can manage bot players." };
    }
    const room = session.room;
    if (room.phase !== "LOBBY") {
      return { ok: false, status: 400, error: "Bot players can only be removed in the lobby." };
    }
    const target = room.players.get(targetPlayerId);
    if (!target) return { ok: false, status: 404, error: "Bot player not found." };
    if (!target.isBot) return { ok: false, status: 400, error: "Only bot players can be removed." };
    const prevRevision = room.revision;
    const targetSnapshot = { ...target };
    room.players.delete(targetPlayerId);
    room.revision += 1;
    try {
      await this.deleteLobbyPlayerStrict(room, targetPlayerId);
    } catch {
      room.players.set(targetSnapshot.id, targetSnapshot);
      room.revision = prevRevision;
      return {
        ok: false,
        status: 500,
        error: "Unable to remove bot player right now. Please try again."
      };
    }
    try {
      await this.persistRoomStrict(room);
    } catch {
      room.players.set(targetSnapshot.id, targetSnapshot);
      room.revision = prevRevision;
      try {
        await this.persistRoomStrict(room);
        return {
          ok: false,
          status: 500,
          error: "Unable to remove bot player right now. The bot was restored."
        };
      } catch (compErr) {
        const msg = compErr instanceof Error ? compErr.message : String(compErr);
        this.lastPersistError = msg;
        console.error(
          `[Persistence] CRITICAL: compensating restore failed for bot ${targetSnapshot.id} in room ${room.code}:`,
          msg
        );
        room.players.delete(targetPlayerId);
        room.revision = prevRevision + 1;
        this.botSchedules.delete(`${room.id}:${targetPlayerId}`);
        this.botSocialStates.get(room.id)?.bots.delete(targetPlayerId);
        this.movementManager.removeBot(room.id, targetPlayerId);
        this.broadcastRoom(room);
        return {
          ok: false,
          status: 500,
          error: "Bot removal could not be fully confirmed. Please refresh the lobby to verify the roster."
        };
      }
    }
    this.botSchedules.delete(`${room.id}:${targetPlayerId}`);
    this.botSocialStates.get(room.id)?.bots.delete(targetPlayerId);
    this.movementManager.removeBot(room.id, targetPlayerId);
    this.broadcastRoom(room);
    return { ok: true };
  }
  /**
   * Updates live socket connectivity without prematurely transferring host ownership.
   * Backgrounding a browser tab or suffering a transient network drop starts a grace timer
   * instead of immediately migrating host away from the returning owner.
   */
  markConnection(session, connected, now = Date.now()) {
    if (!session.player) return;
    const room = session.room;
    const prevConnected = session.player.isConnected;
    const prevHostDisconnectedAt = room.hostDisconnectedAt;
    session.player.isConnected = connected;
    session.player.lastSeenAt = now;
    if (!connected) {
      session.player.disconnectedAt = session.player.disconnectedAt ?? now;
      if (session.player.isHost) {
        room.hostDisconnectedAt = room.hostDisconnectedAt ?? now;
      }
    } else {
      session.player.disconnectedAt = null;
      if (session.player.isHost) {
        room.hostDisconnectedAt = null;
      }
    }
    const changed = prevConnected !== connected || prevHostDisconnectedAt !== room.hostDisconnectedAt;
    if (changed) {
      this.emit(room);
    }
  }
  /**
   * Explicit user-initiated room departure (button press).
   * Unlike tab backgrounding or transient WS drops, an explicit host departure
   * immediately elects a new connected host deterministically.
   */
  leaveRoom(session, now = Date.now()) {
    if (!session.player) return { ok: true, migratedToHostId: null };
    const room = session.room;
    session.player.isConnected = false;
    session.player.lastSeenAt = now;
    session.player.disconnectedAt = session.player.disconnectedAt ?? now;
    let migratedToHostId = null;
    if (session.player.isHost) {
      const nextHost = this.migrateHostDeterministically(room, session.player.id);
      if (nextHost) {
        migratedToHostId = nextHost.id;
      } else {
        room.hostDisconnectedAt = room.hostDisconnectedAt ?? now;
      }
    }
    this.emit(room);
    return { ok: true, migratedToHostId };
  }
  checkHostGraceExpiry(room, now) {
    let strippedBotHost = false;
    for (const p of room.players.values()) {
      if (p.isBot && p.isHost) {
        p.isHost = false;
        strippedBotHost = true;
      }
    }
    const hosts = Array.from(room.players.values()).filter((p) => p.isHost && !p.isBot);
    if (hosts.length > 1) {
      const keep = hosts.slice().sort((a, b) => {
        if (a.isConnected !== b.isConnected) return a.isConnected ? -1 : 1;
        if (a.isAlive !== b.isAlive) return a.isAlive ? -1 : 1;
        return a.joinedAt - b.joinedAt;
      })[0] ?? hosts[0];
      for (const p of room.players.values()) {
        p.isHost = p.id === keep.id;
      }
      room.hostDisconnectedAt = keep.isConnected ? null : room.hostDisconnectedAt ?? now;
      this.emit(room);
      return true;
    }
    if (strippedBotHost) {
      const elected = hosts[0] ?? this.migrateHostDeterministically(room, "");
      if (elected) {
        this.emit(room);
        return true;
      }
      this.emit(room);
      return true;
    }
    const host = hosts[0] ?? null;
    if (!host) {
      const elected = this.migrateHostDeterministically(room, "");
      if (elected) {
        this.emit(room);
        return true;
      }
      return false;
    }
    if (host.isConnected) {
      if (room.hostDisconnectedAt !== null) {
        room.hostDisconnectedAt = null;
        this.emit(room);
        return true;
      }
      return false;
    }
    if (room.hostDisconnectedAt === null) {
      return false;
    }
    if (now - room.hostDisconnectedAt < this.hostDisconnectGraceMs) {
      return false;
    }
    const migrated = this.migrateHostDeterministically(room, host.id);
    if (migrated) {
      this.emit(room);
      return true;
    }
    return false;
  }
  migrateHostDeterministically(room, departingHostId) {
    const candidates = Array.from(room.players.values()).filter((p) => !p.isBot && p.id !== departingHostId && p.isConnected).sort((a, b) => {
      if (a.isAlive !== b.isAlive) return a.isAlive ? -1 : 1;
      return a.joinedAt - b.joinedAt;
    });
    if (candidates.length === 0) return null;
    const nextHost = candidates[0];
    for (const p of room.players.values()) {
      p.isHost = p.id === nextHost.id;
    }
    room.hostDisconnectedAt = null;
    return nextHost;
  }
  startMatch(session, now = Date.now()) {
    if (!session.player?.isHost) {
      return { ok: false, status: 403, error: "Only the host can start the match." };
    }
    const room = session.room;
    if (room.phase !== "LOBBY") {
      return { ok: false, status: 400, error: "A match is already active." };
    }
    const playerCount = room.players.size;
    if (playerCount < SUPPORTED_MIN_PLAYERS || playerCount > SUPPORTED_MAX_PLAYERS) {
      return {
        ok: false,
        status: 400,
        error: `Supported match size is ${SUPPORTED_MIN_PLAYERS} to ${SUPPORTED_MAX_PLAYERS} players (currently ${playerCount}).`
      };
    }
    if (playerCount < room.settings.minPlayers) {
      return {
        ok: false,
        status: 400,
        error: `At least ${room.settings.minPlayers} players are required to begin (currently ${playerCount}).`
      };
    }
    if (playerCount > room.settings.maxPlayers) {
      return {
        ok: false,
        status: 400,
        error: `This room allows at most ${room.settings.maxPlayers} players (currently ${playerCount}).`
      };
    }
    const balancedCounts = getBalancedRoleCounts(playerCount);
    const check = validateRoleSetup(playerCount, balancedCounts);
    if (!check.valid) {
      return { ok: false, status: 400, error: check.errors[0] };
    }
    room.settings = {
      ...room.settings,
      roleCounts: balancedCounts,
      enabledRoles: Object.keys(balancedCounts)
    };
    if (Array.from(room.players.values()).some((p) => p.isBot)) {
      room.hasBotParticipants = true;
    }
    this.clearBotSchedulesForRoom(room.id);
    for (const p of room.players.values()) {
      p.isAlive = true;
      p.isReady = Boolean(p.isBot);
      p.revealedRole = void 0;
      p.revealedFaction = void 0;
      p.eliminationReason = void 0;
      p.eliminatedDay = void 0;
      p.disconnectedAt = p.isConnected || p.isBot ? null : p.disconnectedAt ?? now;
    }
    const playerIds = Array.from(room.players.keys());
    room.roles = distributeRoles({
      playerIds,
      preferredCounts: balancedCounts,
      allowInstinctCards: room.settings.allowInstinctCards,
      rng: secureRandomFloat
    });
    room.privateEvents = /* @__PURE__ */ new Map();
    room.nightActions = [];
    room.nightQueue = [];
    room.nightQueueIndex = 0;
    room.nightStepDeadlineAt = null;
    room.nightSkippedPromptIds = /* @__PURE__ */ new Set();
    room.nightSilenceIds = /* @__PURE__ */ new Set();
    room.lastNightSummaryClue = "The previous night passed without incident.";
    room.votes = /* @__PURE__ */ new Map();
    room.abandonedVoterIds = /* @__PURE__ */ new Set();
    room.lastVoteSummary = void 0;
    room.judgment = null;
    room.independentWinners = [];
    room.victory = null;
    room.pause = createInitialPauseRecord();
    room.chat.public = [];
    room.chat.imposter = [];
    room.chat.ghost = [];
    room.dayNumber = 1;
    room.cameFromMorning = false;
    room.matchId = this.nextId("match");
    room.ghostEnteredMatchId = room.matchId;
    room.ghostEnteredPlayerIds = /* @__PURE__ */ new Set();
    room.ghostEvidence = null;
    this.movementManager.resetMatchBedrooms(room.id, room.matchId);
    assertTransition(room.phase, "ROLE_ASSIGNMENT");
    room.phase = "ROLE_ASSIGNMENT";
    room.phaseStartedAt = now;
    room.phaseDeadlineAt = now + room.settings.roleRevealDurationSec * 1e3;
    this.pushNarrator(room, buildRoleAssignmentNarration(this.nextId("nar")));
    this.emit(room);
    return { ok: true };
  }
  restartToLobby(session, now = Date.now()) {
    if (!session.player?.isHost) {
      return { ok: false, status: 403, error: "Only the host can return to the lobby." };
    }
    const room = session.room;
    room.phase = "LOBBY";
    room.dayNumber = 0;
    room.phaseStartedAt = now;
    room.phaseDeadlineAt = null;
    room.pause = createInitialPauseRecord();
    room.roles = /* @__PURE__ */ new Map();
    room.privateEvents = /* @__PURE__ */ new Map();
    room.nightActions = [];
    room.nightQueue = [];
    room.nightQueueIndex = 0;
    room.nightStepDeadlineAt = null;
    room.nightSkippedPromptIds = /* @__PURE__ */ new Set();
    room.nightSilenceIds = /* @__PURE__ */ new Set();
    room.cameFromMorning = false;
    room.votes = /* @__PURE__ */ new Map();
    room.abandonedVoterIds = /* @__PURE__ */ new Set();
    room.lastVoteSummary = void 0;
    room.judgment = null;
    room.independentWinners = [];
    room.victory = null;
    room.pendingAdvanceAfterSubmitTimer = null;
    room.matchId = this.nextId("match");
    room.ghostEnteredMatchId = room.matchId;
    room.ghostEnteredPlayerIds = /* @__PURE__ */ new Set();
    room.ghostEvidence = null;
    this.movementManager.resetMatchBedrooms(room.id, room.matchId);
    this.clearBotSchedulesForRoom(room.id);
    for (const p of room.players.values()) {
      p.isAlive = true;
      p.isReady = p.isBot ? true : p.isHost;
      p.revealedRole = void 0;
      p.revealedFaction = void 0;
      p.eliminationReason = void 0;
      p.eliminatedDay = void 0;
      p.disconnectedAt = p.isConnected || p.isBot ? null : p.disconnectedAt;
    }
    this.pushNarrator(room, buildLobbyNarration(this.nextId("nar"), room.code));
    this.emit(room);
    return { ok: true };
  }
  endMatchByHost(session, now = Date.now()) {
    if (!session.player?.isHost) {
      return { ok: false, status: 403, error: "Only the host can end the match." };
    }
    const room = session.room;
    if (room.phase === "LOBBY" || room.phase === "GAME_OVER") {
      return { ok: false, status: 400, error: "No active match to end." };
    }
    room.pause = createInitialPauseRecord();
    room.phase = "GAME_OVER";
    room.phaseStartedAt = now;
    room.phaseDeadlineAt = null;
    room.nightStepDeadlineAt = null;
    room.pendingAdvanceAfterSubmitTimer = null;
    room.judgment = null;
    const result = {
      isGameOver: true,
      winningFaction: "none",
      reason: "The host concluded the gathering early.",
      independentWinners: room.independentWinners
    };
    room.victory = buildVictorySummary({
      players: Array.from(room.players.values()),
      roles: room.roles,
      result,
      totalDays: room.dayNumber,
      endedAt: now
    });
    for (const p of room.players.values()) {
      const rec = room.roles.get(p.id);
      if (rec) {
        p.revealedRole = rec.roleId;
        p.revealedFaction = ROLE_REGISTRY[rec.roleId].faction;
      }
    }
    this.pushNarrator(
      room,
      buildGameOverNarration(this.nextId("nar"), "none", result.reason, room.dayNumber)
    );
    this.emit(room);
    return { ok: true };
  }
  pauseGame(session, options) {
    if (!session.player) {
      return { ok: false, status: 403, error: "Shared display cannot pause the match." };
    }
    const room = session.room;
    if (!this.recordIdempotency(room, options?.idempotencyKey)) {
      return { ok: true };
    }
    const now = options?.now ?? Date.now();
    const res = applyPause({
      current: room.pause,
      phase: room.phase,
      phaseDeadlineAt: room.phaseDeadlineAt,
      nightStepDeadlineAt: room.nightStepDeadlineAt,
      actorPlayerId: session.player.id,
      actorName: session.player.name,
      expectedPauseVersion: options?.expectedPauseVersion,
      now
    });
    if (!res.ok) return res;
    room.pause = res.next;
    room.phaseDeadlineAt = null;
    room.nightStepDeadlineAt = null;
    room.pendingAdvanceAfterSubmitTimer = null;
    this.cancelPendingBotSpeechForRoom(room.id);
    this.movementManager.onPauseChanged(room, now);
    this.pushNarrator(
      room,
      buildPauseNarration(this.nextId("nar"), session.player.name, room.dayNumber, room.phase)
    );
    this.emit(room);
    return { ok: true };
  }
  resumeGame(session, options) {
    if (!session.player) {
      return { ok: false, status: 403, error: "Shared display cannot resume the match." };
    }
    const room = session.room;
    if (!this.recordIdempotency(room, options?.idempotencyKey)) {
      return { ok: true };
    }
    const now = options?.now ?? Date.now();
    const res = applyResume({
      current: room.pause,
      actorPlayerId: session.player.id,
      actorIsHost: session.player.isHost,
      expectedPauseVersion: options?.expectedPauseVersion,
      now
    });
    if (!res.ok) return res;
    const pausedAt = room.pause.pausedAt;
    room.pause = res.next;
    room.phaseDeadlineAt = res.restoredPhaseDeadlineAt;
    room.nightStepDeadlineAt = res.restoredNightStepDeadlineAt;
    if (pausedAt !== null) {
      const shiftMs = Math.max(0, now - pausedAt);
      if (room.phase === "EXECUTION" && room.judgment) {
        room.judgment = {
          ...room.judgment,
          resultsStartedAt: room.judgment.resultsStartedAt + shiftMs,
          resultsEndsAt: room.judgment.resultsEndsAt + shiftMs,
          exileStartsAt: room.judgment.exileStartsAt !== null ? room.judgment.exileStartsAt + shiftMs : null,
          exileEndsAt: room.judgment.exileEndsAt !== null ? room.judgment.exileEndsAt + shiftMs : null
        };
      }
      shiftGhostEvidenceTimersOnResume(room, shiftMs);
    }
    this.movementManager.onPauseChanged(room, now);
    if (room.phase === "NIGHT_ACTIONS") {
      room.nightPulseCounter += 1;
      this.pushNarrator(
        room,
        buildNeutralNightActionNarration(
          this.nextId("nar"),
          room.dayNumber,
          room.nightPulseCounter
        )
      );
    } else if (room.phase === "DISCUSSION") {
      this.pushNarrator(room, buildDiscussionNarration(this.nextId("nar"), room.dayNumber));
    } else if (room.phase === "VOTING") {
      this.pushNarrator(room, buildVotingNarration(this.nextId("nar"), room.dayNumber));
    }
    this.emit(room);
    return { ok: true };
  }
  submitNightAction(session, payload, now = Date.now()) {
    const player = session.player;
    const room = session.room;
    if (!player) return { ok: false, status: 403, error: "Display mode cannot act." };
    if (!player.isAlive) return { ok: false, status: 403, error: "Eliminated players cannot act." };
    if (room.pause.isPaused) return { ok: false, status: 409, error: "The match is paused." };
    if (room.phase !== "NIGHT_ACTIONS") {
      return { ok: false, status: 400, error: "Night actions are not currently open." };
    }
    const active = room.nightQueue.find(
      (item) => item.actorId === player.id && item.promptId === payload.promptId
    );
    if (!active) {
      return { ok: false, status: 403, error: "No active night action is assigned to you right now." };
    }
    const idempotencyKey = typeof payload.idempotencyKey === "string" && payload.idempotencyKey.trim().length > 0 ? payload.idempotencyKey.trim() : void 0;
    const inFlightLockKey = idempotencyKey ? `${room.id}:${player.id}:${idempotencyKey}` : null;
    if (idempotencyKey && room.idempotencyKeys.has(idempotencyKey)) {
      return { ok: true };
    }
    if (inFlightLockKey && this.inFlightNightActionKeys.has(inFlightLockKey)) {
      return { ok: true };
    }
    if (room.phaseDeadlineAt !== null && now >= room.phaseDeadlineAt) {
      return { ok: false, status: 408, error: "The window for this action has expired." };
    }
    if (room.settings.gameMode === "3d" && room.phaseDeadlineAt !== null && now >= room.phaseDeadlineAt - NIGHT_ACTION_CUTOFF_MS) {
      return {
        ok: false,
        status: 408,
        error: "Night action submissions closed for the final 10 seconds before dawn."
      };
    }
    if (inFlightLockKey) {
      this.inFlightNightActionKeys.add(inFlightLockKey);
    }
    try {
      const skippedPrompts = this.getNightSkippedPromptIds(room);
      if (active.skipped || skippedPrompts.has(active.promptId)) {
        return { ok: false, status: 409, error: "You have already passed on your action for tonight." };
      }
      const rec = room.roles.get(player.id);
      if (!rec) return { ok: false, status: 400, error: "Role assignment missing." };
      if (payload.skip === true) {
        if (payload.targetId !== null) {
          return { ok: false, status: 400, error: "Cannot specify a target when skipping an action." };
        }
        skippedPrompts.add(active.promptId);
        active.skipped = true;
        room.nightActions = room.nightActions.filter(
          (a) => !(a.nightNumber === room.dayNumber && a.actorId === player.id && a.actionType === active.actionType)
        );
        this.recordIdempotency(room, idempotencyKey);
        this.emit(room);
        return { ok: true };
      }
      if (active.actionType === "instinct_card") {
        if (!rec.instinctCardId) {
          return { ok: false, status: 400, error: "No instinct card is assigned." };
        }
        if (rec.instinctCardUsed) {
          return { ok: false, status: 409, error: "This instinct card has already been used." };
        }
        const card = INSTINCT_CARD_REGISTRY[rec.instinctCardId];
        if (payload.targetId === null) {
          if (card.requiresTarget) {
            return { ok: false, status: 400, error: "Select another living player." };
          }
          if (payload.skip !== false) {
            return { ok: false, status: 400, error: "Specify whether to confirm or skip this action." };
          }
        } else if (!card.requiresTarget) {
          return { ok: false, status: 400, error: "This action does not accept a target." };
        }
      } else if (active.actionType === "role_ability" && payload.targetId === null) {
        if (payload.skip === false) {
          return { ok: false, status: 400, error: "Select a valid target." };
        }
        skippedPrompts.add(active.promptId);
        active.skipped = true;
        room.nightActions = room.nightActions.filter(
          (a) => !(a.nightNumber === room.dayNumber && a.actorId === player.id && a.actionType === active.actionType)
        );
        this.recordIdempotency(room, idempotencyKey);
        this.emit(room);
        return { ok: true };
      }
      if (active.actionType === "role_ability") {
        const def = ROLE_REGISTRY[rec.roleId];
        if (def.usesPerMatch !== void 0 && (rec.usesRemaining ?? 0) <= 0) {
          return { ok: false, status: 409, error: "No remaining uses for this ability." };
        }
        if (def.cooldownNights && rec.lastUsedNight !== void 0) {
          if (room.dayNumber - rec.lastUsedNight <= def.cooldownNights) {
            return { ok: false, status: 409, error: "This ability is recharging tonight." };
          }
        }
      }
      if (payload.targetId !== null) {
        const target = room.players.get(payload.targetId);
        if (!target) return { ok: false, status: 400, error: "Selected target does not exist." };
        if (active.actionType === "role_ability") {
          const def = ROLE_REGISTRY[rec.roleId];
          if (def.targetRequirement === "dead_any") {
            if (target.isAlive) return { ok: false, status: 400, error: "Select an eliminated player." };
          } else {
            if (!target.isAlive) return { ok: false, status: 400, error: "Select a living player." };
            if (def.targetRequirement === "alive_other" && target.id === player.id) {
              return { ok: false, status: 400, error: "You cannot select yourself." };
            }
            if (rec.roleId === "assassin") {
              const targetRec = room.roles.get(target.id);
              if (targetRec && ROLE_REGISTRY[targetRec.roleId].faction === "imposter") {
                return {
                  ok: false,
                  status: 400,
                  error: "You cannot target a member of your own faction."
                };
              }
              if (room.dayNumber === 1) {
                return {
                  ok: false,
                  status: 400,
                  error: "First Night Truce: Assassin attacks are forbidden on Night 1."
                };
              }
            }
          }
          if (def.noConsecutiveRepeat && rec.lastProtectedTargetId === payload.targetId) {
            return {
              ok: false,
              status: 400,
              error: "You cannot protect the same player on consecutive nights."
            };
          }
        } else if (active.actionType === "instinct_card" && rec.instinctCardId) {
          const card = INSTINCT_CARD_REGISTRY[rec.instinctCardId];
          if (card.requiresTarget) {
            if (!target.isAlive || target.id === player.id) {
              return { ok: false, status: 400, error: "Select another living player." };
            }
          }
        }
      }
      const nextAction = {
        id: this.nextId("act"),
        nightNumber: room.dayNumber,
        actorId: player.id,
        actionType: active.actionType,
        roleId: active.actionType === "role_ability" ? rec.roleId : void 0,
        instinctCardId: active.actionType === "instinct_card" ? rec.instinctCardId : void 0,
        targetId: payload.targetId,
        message: payload.message ? String(payload.message).trim().slice(0, 180) : void 0,
        submittedAt: now
      };
      const existingIdx = room.nightActions.findIndex(
        (a) => a.nightNumber === room.dayNumber && a.actorId === player.id && a.actionType === active.actionType
      );
      if (existingIdx >= 0) {
        room.nightActions[existingIdx] = nextAction;
      } else {
        room.nightActions.push(nextAction);
      }
      this.recordIdempotency(room, idempotencyKey);
      this.emit(room);
      return { ok: true };
    } finally {
      if (inFlightLockKey) {
        this.inFlightNightActionKeys.delete(inFlightLockKey);
      }
    }
  }
  submitVote(session, targetId, now = Date.now()) {
    const player = session.player;
    const room = session.room;
    if (!player) return { ok: false, status: 403, error: "Display mode cannot vote." };
    if (!player.isAlive) return { ok: false, status: 403, error: "Eliminated players cannot vote." };
    if (room.pause.isPaused) return { ok: false, status: 409, error: "The match is paused." };
    if (room.phase !== "VOTING") {
      return { ok: false, status: 400, error: "Voting is not currently open." };
    }
    if (room.phaseDeadlineAt !== null && now >= room.phaseDeadlineAt) {
      return { ok: false, status: 408, error: "Voting has closed." };
    }
    const abandoned = this.getAbandonedVoterIds(room);
    if (abandoned.has(player.id)) {
      return { ok: false, status: 403, error: "Your voting eligibility expired while disconnected." };
    }
    if (room.votes.has(player.id)) {
      return { ok: false, status: 409, error: "Your vote has already been cast and cannot be changed." };
    }
    if (targetId !== null) {
      const target = room.players.get(targetId);
      if (!target || !target.isAlive) {
        return { ok: false, status: 400, error: "Invalid vote target." };
      }
      if (target.id === player.id) {
        return { ok: false, status: 400, error: "You cannot vote for yourself." };
      }
    }
    const rec = room.roles.get(player.id);
    const weight = rec ? ROLE_REGISTRY[rec.roleId].voteWeight : 1;
    room.votes.set(player.id, {
      voterId: player.id,
      targetId,
      weight
    });
    const resolved = this.checkVotingCompletion(room, now);
    if (!resolved) {
      this.emit(room);
    }
    return { ok: true };
  }
  getEligibleVoters(room) {
    const abandoned = this.getAbandonedVoterIds(room);
    return Array.from(room.players.values()).filter(
      (p) => p.isAlive && !abandoned.has(p.id)
    );
  }
  checkVotingCompletion(room, now) {
    if (room.phase !== "VOTING" || room.pause.isPaused) return false;
    const eligible = this.getEligibleVoters(room);
    const allCast = eligible.every((p) => room.votes.has(p.id));
    if (allCast) {
      this.enterExecution(room, now);
      return true;
    }
    return false;
  }
  checkPlayerAbandonmentExpiry(room, now) {
    if (room.phase !== "VOTING" || room.pause.isPaused) return false;
    const abandoned = this.getAbandonedVoterIds(room);
    let newlyAbandoned = false;
    for (const p of room.players.values()) {
      if (!p.isAlive || p.isBot) continue;
      if (room.votes.has(p.id) || abandoned.has(p.id)) continue;
      if (p.isConnected) {
        if (p.disconnectedAt !== null) p.disconnectedAt = null;
        continue;
      }
      if (p.disconnectedAt === null || p.disconnectedAt === void 0) continue;
      if (now - p.disconnectedAt >= this.playerDisconnectGraceMs) {
        abandoned.add(p.id);
        newlyAbandoned = true;
      }
    }
    if (newlyAbandoned) {
      const resolved = this.checkVotingCompletion(room, now);
      if (!resolved) {
        this.emit(room);
      }
      return true;
    }
    return false;
  }
  sendChatMessage(session, params) {
    const player = session.player;
    const room = session.room;
    if (!player) return { ok: false, status: 403, error: "Display mode cannot send chat messages." };
    if (player.isBot) return { ok: false, status: 403, error: "Bot players cannot send chat messages." };
    const body = params.body.trim().slice(0, 400);
    if (!body) return { ok: false, status: 400, error: "Message cannot be empty." };
    const allowedWrite = this.getWritableChatChannels(room, player);
    if (!allowedWrite.includes(params.channel)) {
      return { ok: false, status: 403, error: "You do not have permission to send messages in this channel." };
    }
    const message = {
      id: this.nextId("msg"),
      channel: params.channel,
      senderId: player.id,
      senderName: player.name,
      senderAvatar: player.avatar,
      body,
      timestamp: params.now ?? Date.now()
    };
    room.chat[params.channel].push(message);
    if (room.chat[params.channel].length > 200) {
      room.chat[params.channel].shift();
    }
    this.emit(room);
    return { ok: true, message };
  }
  /**
   * Internal server-only bot chat posting path.
   * - Has NO public HTTP or WebSocket endpoint.
   * - Keeps sendChatMessage() strictly rejecting bots.
   * - Enforces real server-assigned isBot identity, pause freeze, length bounds,
   *   and the exact same authoritative getWritableChatChannels() rules as humans.
   */
  postInternalBotChat(room, botId, channel, rawBody, now = Date.now()) {
    const bot = room.players.get(botId);
    if (!bot || !bot.isBot) {
      return { ok: false, status: 403, error: "Only server-managed bot players may use internal bot chat." };
    }
    if (room.pause.isPaused) {
      return { ok: false, status: 409, error: "Bot chat is frozen while the match is paused." };
    }
    const body = rawBody.trim().slice(0, 400);
    if (!body) {
      return { ok: false, status: 400, error: "Message cannot be empty." };
    }
    const allowedWrite = this.getWritableChatChannels(room, bot);
    if (!allowedWrite.includes(channel)) {
      return { ok: false, status: 403, error: "Bot does not have permission to post in this channel." };
    }
    const message = {
      id: this.nextId("msg"),
      channel,
      senderId: bot.id,
      senderName: bot.name,
      senderAvatar: bot.avatar,
      body,
      timestamp: now
    };
    room.chat[channel].push(message);
    if (room.chat[channel].length > 200) {
      room.chat[channel].shift();
    }
    this.emit(room);
    return { ok: true, message };
  }
  requestAdvance(session, now = Date.now()) {
    const room = session.room;
    if (!session.player?.isHost) {
      return { ok: false, status: 403, error: "Only the host can request an early phase advance." };
    }
    if (room.pause.isPaused) {
      return { ok: false, status: 409, error: "Cannot advance while the match is paused." };
    }
    if (room.phase === "DISCUSSION" || room.phase === "ROLE_ASSIGNMENT" || room.phase === "MORNING_ANNOUNCEMENT") {
      room.phaseDeadlineAt = now;
      this.tick(now);
      return { ok: true };
    }
    return { ok: false, status: 400, error: "This phase advances automatically on the server schedule." };
  }
  isImposterChatOpenInPhase(phase) {
    return phase !== "LOBBY" && phase !== "ROLE_ASSIGNMENT" && phase !== "ROLE_BRIEFING";
  }
  getAllowedReadChatChannels(room, player) {
    if (!player) {
      return room.phase === "LOBBY" ? ["lobby"] : ["public"];
    }
    if (room.phase === "LOBBY") return ["lobby"];
    if (room.phase === "GAME_OVER") return ["lobby", "public", "imposter", "ghost"];
    if (!player.isAlive) {
      return ["public", "ghost"];
    }
    const channels = ["public"];
    const rec = room.roles.get(player.id);
    if (rec && ROLE_REGISTRY[rec.roleId].faction === "imposter" && room.settings.imposterChatEnabled && this.isImposterChatOpenInPhase(room.phase)) {
      channels.push("imposter");
    }
    return channels;
  }
  getWritableChatChannels(room, player) {
    if (room.phase === "LOBBY") return ["lobby"];
    if (room.phase === "GAME_OVER") return ["public", "lobby"];
    if (!player.isAlive) return ["ghost"];
    const channels = [];
    if (room.pause.isPaused || room.phase === "DISCUSSION" || room.phase === "VOTING" || room.phase === "MORNING_ANNOUNCEMENT" || room.phase === "EXECUTION") {
      channels.push("public");
    }
    const rec = room.roles.get(player.id);
    if (rec && ROLE_REGISTRY[rec.roleId].faction === "imposter" && room.settings.imposterChatEnabled && this.isImposterChatOpenInPhase(room.phase)) {
      channels.push("imposter");
    }
    return channels;
  }
  buildNightQueue(room) {
    const queue = [];
    const hasDeadPlayers = Array.from(room.players.values()).some((p) => !p.isAlive);
    for (const player of room.players.values()) {
      if (!player.isAlive) continue;
      const rec = room.roles.get(player.id);
      if (!rec) continue;
      const def = ROLE_REGISTRY[rec.roleId];
      if (rec.roleId === "crew_member") {
        if (rec.instinctCardId && !rec.instinctCardUsed && room.settings.allowInstinctCards) {
          queue.push({
            actorId: player.id,
            actionType: "instinct_card",
            priority: def.nightPriority,
            promptId: this.nextId("prm")
          });
        }
        continue;
      }
      if (!def.actsAtNight) continue;
      if (def.usesPerMatch !== void 0 && (rec.usesRemaining ?? 0) <= 0) continue;
      if (def.cooldownNights && rec.lastUsedNight !== void 0) {
        if (room.dayNumber - rec.lastUsedNight <= def.cooldownNights) continue;
      }
      if (def.targetRequirement === "dead_any" && !hasDeadPlayers) continue;
      queue.push({
        actorId: player.id,
        actionType: "role_ability",
        priority: def.nightPriority,
        promptId: this.nextId("prm")
      });
    }
    queue.sort((a, b) => {
      if (a.priority !== b.priority) return a.priority - b.priority;
      const seatA = room.players.get(a.actorId)?.seatIndex ?? 0;
      const seatB = room.players.get(b.actorId)?.seatIndex ?? 0;
      return seatA - seatB;
    });
    return queue;
  }
  addPrivateEvent(room, playerId, ev) {
    const list = room.privateEvents.get(playerId) ?? [];
    list.push(ev);
    if (list.length > 50) list.shift();
    room.privateEvents.set(playerId, list);
  }
  /**
   * Authoritative combined tick used by deterministic tests (runs both gameplay rules and movement step).
   * Production live scheduler decouples 500ms `tickGameplay` from 20Hz (`50ms`) `tickMovement`.
   */
  tick(now = Date.now()) {
    for (const room of this.roomsById.values()) {
      this.tickRoom(room, now, true);
    }
  }
  /**
   * Decoupled 500ms gameplay scheduler tick (timers, bot decisions, chat, phase transitions).
   * Continuous character physics runs separately in `tickMovement()` at 20Hz.
   */
  tickGameplay(now = Date.now()) {
    for (const room of this.roomsById.values()) {
      this.tickRoom(room, now, false);
    }
  }
  /**
   * Decoupled 20Hz (`50ms`) 3D movement simulation tick with throttled `80ms` (`12.5Hz`)
   * non-empty delta broadcasts. Skips 2D rooms and paused rooms with zero broadcasts.
   */
  tickMovement(now = Date.now()) {
    for (const room of this.roomsById.values()) {
      this.processScheduledMovementRoom(room, now);
    }
  }
  tickRoom(room, now, includeMovement) {
    this.checkHostGraceExpiry(room, now);
    if (!isMatchActive(room.phase)) {
      if (!room.pause.isPaused && (room.phase === "LOBBY" || room.phase === "GAME_OVER")) {
        this.processBotSocial(room, now);
        if (includeMovement) this.processMovement(room, now);
      }
      return;
    }
    if (room.pause.isPaused) return;
    if (room.phase === "ROLE_BRIEFING") {
      if (this.areAllBriefingPlayersReady(room)) {
        this.enterNightIntro(room, now);
      }
      if (includeMovement) this.processMovement(room, now);
      return;
    }
    if (room.phase === "NIGHT_ACTIONS") {
      if (room.phaseDeadlineAt !== null && now >= room.phaseDeadlineAt) {
        this.enterNightResolution(room, now);
        return;
      }
      this.processBots(room, now);
      this.processBotSocial(room, now);
      if (includeMovement) this.processMovement(room, now);
      return;
    }
    if (room.phase === "VOTING") {
      this.checkPlayerAbandonmentExpiry(room, now);
      if (room.phase === "VOTING") {
        this.checkVotingCompletion(room, now);
      }
      if (room.phase === "VOTING") {
        this.processBots(room, now);
        this.processBotSocial(room, now);
        if (includeMovement) this.processMovement(room, now);
      }
      return;
    }
    if (room.phase === "EXECUTION" && room.settings.gameMode === "3d" && room.judgment && room.judgment.stage === "results" && room.judgment.exilePlayerId && room.judgment.exileStartsAt !== null && now >= room.judgment.exileStartsAt && (room.phaseDeadlineAt === null || now < room.phaseDeadlineAt)) {
      room.judgment = {
        ...room.judgment,
        stage: "exile"
      };
      this.emit(room);
    }
    if (room.phaseDeadlineAt !== null && now >= room.phaseDeadlineAt) {
      switch (room.phase) {
        case "ROLE_ASSIGNMENT":
          this.enterRoleBriefing(room, now);
          break;
        case "NIGHT_INTRO":
          this.enterNightActions(room, now);
          break;
        case "MORNING_ANNOUNCEMENT":
          this.checkVictoryAfterMorning(room, now);
          break;
        case "DISCUSSION":
          this.enterVoting(room, now);
          break;
        case "EXECUTION":
          this.checkVictoryAfterExecution(room, now);
          break;
        default:
          break;
      }
    }
    this.processBots(room, now);
    this.processBotSocial(room, now);
    if (includeMovement) this.processMovement(room, now);
  }
  /**
   * Executes host-controlled QA bot decisions strictly within the existing 500ms tick.
   * - Never runs when inactive or paused.
   * - Supports simultaneous shared-timer NIGHT_ACTIONS and untimed VOTING (phaseDeadlineAt === null).
   * - Distinguishes permanent validation rejections (never retry) from transient errors
   *   (bounded max 2 retries with 500ms -> 1000ms backoff).
   * - Isolates each bot in its own try/catch so one failure never blocks others or humans.
   */
  processBots(room, now = Date.now()) {
    if (!isMatchActive(room.phase)) return;
    if (room.pause.isPaused) return;
    if (room.phase !== "NIGHT_ACTIONS" && room.phase !== "VOTING") return;
    const roomPrefix = `${room.id}:`;
    for (const key of this.botSchedules.keys()) {
      if (!key.startsWith(roomPrefix)) continue;
      const pid = key.slice(roomPrefix.length);
      if (!room.players.has(pid)) {
        this.botSchedules.delete(key);
      }
    }
    if (room.phase === "NIGHT_ACTIONS") {
      const deadlineAt = room.phaseDeadlineAt;
      const submissionCutoffAt = deadlineAt !== null ? room.settings.gameMode === "3d" ? deadlineAt - NIGHT_ACTION_CUTOFF_MS : deadlineAt : null;
      if (submissionCutoffAt !== null && now >= submissionCutoffAt) return;
      const skippedPrompts = this.getNightSkippedPromptIds(room);
      const eligibleBotItems = room.nightQueue.filter((item) => {
        const bot = room.players.get(item.actorId);
        return Boolean(bot && bot.isBot && bot.isAlive);
      });
      for (const active of eligibleBotItems) {
        if (room.phase !== "NIGHT_ACTIONS" || room.pause.isPaused) return;
        const bot = room.players.get(active.actorId);
        if (!bot || !bot.isBot || !bot.isAlive) continue;
        const alreadySubmitted = room.nightActions.some(
          (a) => a.nightNumber === room.dayNumber && a.actorId === bot.id && a.actionType === active.actionType
        );
        if (alreadySubmitted || skippedPrompts.has(active.promptId)) continue;
        const actionKey = `NIGHT_ACTIONS:${room.dayNumber}:${active.promptId}`;
        const scheduleKey = `${room.id}:${bot.id}`;
        let sched = this.botSchedules.get(scheduleKey);
        if (!sched || sched.actionKey !== actionKey) {
          const currentRng = typeof bot.botRngState === "number" ? bot.botRngState : bot.botSeed ?? 1;
          const delayDraw = drawBotThinkDelayMs(currentRng, 1e3, 3e3);
          bot.botRngState = delayDraw.nextRngState;
          const desiredAt = now + delayDraw.delayMs;
          const scheduledAt = submissionCutoffAt !== null ? Math.min(desiredAt, Math.max(now, submissionCutoffAt - 1e3)) : desiredAt;
          sched = {
            actionKey,
            scheduledAt,
            status: "pending",
            transientAttempts: 0,
            nextRetryAt: scheduledAt
          };
          this.botSchedules.set(scheduleKey, sched);
        }
        if (sched.status !== "pending" || now < sched.nextRetryAt) continue;
        try {
          if (room.phase !== "NIGHT_ACTIONS" || room.pause.isPaused || !bot.isAlive) continue;
          const latestCutoff = room.phaseDeadlineAt !== null ? room.settings.gameMode === "3d" ? room.phaseDeadlineAt - NIGHT_ACTION_CUTOFF_MS : room.phaseDeadlineAt : null;
          if (latestCutoff !== null && now >= latestCutoff) {
            sched.status = "permanent_failed";
            sched.lastErrorKind = "permanent";
            continue;
          }
          const obs = buildBotObservation(this.buildClientState(room, bot, false, now));
          if (!obs || !obs.activePrompt || obs.activePrompt.submitted || obs.activePrompt.promptId !== active.promptId) {
            sched.status = "permanent_failed";
            sched.lastErrorKind = "permanent";
            continue;
          }
          const currentRng = typeof bot.botRngState === "number" ? bot.botRngState : bot.botSeed ?? 1;
          const reasoningCtx = this.buildBotReasoningContext(room, bot, now);
          const { decision, nextRngState } = decideBotAction(
            obs,
            bot.botProfile ?? "random",
            currentRng,
            now,
            reasoningCtx
          );
          bot.botRngState = nextRngState;
          if (decision.kind !== "night_action" || decision.payload.promptId !== active.promptId) {
            sched.status = "permanent_failed";
            sched.lastErrorKind = "permanent";
            continue;
          }
          const result = this.submitNightAction({ room, player: bot, isDisplayMode: false }, decision.payload, now);
          if (result.ok) {
            sched.status = "completed";
            continue;
          }
          if (result.status >= 500) {
            this.handleTransientBotFailure(sched, now, room.phaseDeadlineAt);
            continue;
          }
          sched.status = "permanent_failed";
          sched.lastErrorKind = "permanent";
        } catch (err) {
          console.error(`[Bots] Transient night error for ${bot.name} in ${room.code}:`, err instanceof Error ? err.message : String(err));
          this.handleTransientBotFailure(sched, now, room.phaseDeadlineAt);
        }
      }
      return;
    }
    const initialDeadlineAt = room.phaseDeadlineAt;
    if (initialDeadlineAt !== null && now >= initialDeadlineAt) return;
    const livingBots = Array.from(room.players.values()).filter((p) => p.isBot && p.isAlive).sort((a, b) => a.seatIndex - b.seatIndex);
    for (const bot of livingBots) {
      if (room.phase !== "VOTING" || room.pause.isPaused) return;
      const liveDeadline = room.phaseDeadlineAt;
      if (liveDeadline !== null && now >= liveDeadline) return;
      const actionKey = `VOTING:${room.dayNumber}:vote`;
      const scheduleKey = `${room.id}:${bot.id}`;
      let sched = this.botSchedules.get(scheduleKey);
      if (!sched || sched.actionKey !== actionKey) {
        const currentRng = typeof bot.botRngState === "number" ? bot.botRngState : bot.botSeed ?? 1;
        const delayDraw = drawBotThinkDelayMs(currentRng, 2e3, 6e3);
        bot.botRngState = delayDraw.nextRngState;
        const desiredAt = now + delayDraw.delayMs;
        const scheduledAt = liveDeadline !== null ? Math.min(desiredAt, Math.max(now, liveDeadline - 1e3)) : desiredAt;
        sched = {
          actionKey,
          scheduledAt,
          status: "pending",
          transientAttempts: 0,
          nextRetryAt: scheduledAt
        };
        this.botSchedules.set(scheduleKey, sched);
      }
      if (sched.status !== "pending" || now < sched.nextRetryAt) continue;
      try {
        if (room.phase !== "VOTING" || room.pause.isPaused || !bot.isAlive) continue;
        if (room.phaseDeadlineAt !== null && now >= room.phaseDeadlineAt) continue;
        if (room.votes.has(bot.id)) {
          sched.status = "completed";
          continue;
        }
        const obs = buildBotObservation(this.buildClientState(room, bot, false, now));
        if (!obs || !obs.voteStatus?.votingOpen || obs.voteStatus.hasVoted) {
          sched.status = "permanent_failed";
          sched.lastErrorKind = "permanent";
          continue;
        }
        const currentRng = typeof bot.botRngState === "number" ? bot.botRngState : bot.botSeed ?? 1;
        const reasoningCtx = this.buildBotReasoningContext(room, bot, now);
        const { decision, nextRngState } = decideBotAction(
          obs,
          bot.botProfile ?? "random",
          currentRng,
          now,
          reasoningCtx
        );
        bot.botRngState = nextRngState;
        if (decision.kind !== "vote") {
          sched.status = "permanent_failed";
          sched.lastErrorKind = "permanent";
          continue;
        }
        const result = this.submitVote({ room, player: bot, isDisplayMode: false }, decision.targetId, now);
        if (result.ok) {
          sched.status = "completed";
          continue;
        }
        if (result.status >= 500) {
          this.handleTransientBotFailure(sched, now, room.phaseDeadlineAt);
          continue;
        }
        sched.status = "permanent_failed";
        sched.lastErrorKind = "permanent";
      } catch (err) {
        console.error(`[Bots] Transient vote error for ${bot.name} in ${room.code}:`, err instanceof Error ? err.message : String(err));
        this.handleTransientBotFailure(sched, now, room.phaseDeadlineAt);
      }
    }
  }
  getSingleBotConfig(room, bot) {
    const roomCfg = this.getRoomBotConfig(room);
    const botCfg = roomCfg.bots[bot.id];
    return {
      difficulty: normalizeBotDifficulty(botCfg?.difficulty ?? bot.botDifficulty),
      personality: normalizeBotPersonality(botCfg?.personality ?? bot.botPersonality),
      language: normalizeBotLanguage(roomCfg.language)
    };
  }
  buildBotReasoningContext(room, bot, now) {
    const singleCfg = this.getSingleBotConfig(room, bot);
    const socialObs = buildBotSocialObservation({
      state: this.buildClientState(room, bot, false, now),
      allowedWriteChannels: this.getWritableChatChannels(room, bot),
      botConfig: singleCfg
    });
    if (!socialObs) {
      return {
        difficulty: singleCfg.difficulty,
        personality: singleCfg.personality
      };
    }
    const evidence = extractLegitimateEvidence(socialObs);
    return {
      difficulty: singleCfg.difficulty,
      personality: singleCfg.personality,
      suspicionByPlayerId: evidence.suspicionByPlayerId,
      ownSuspectIds: evidence.ownSuspectIds,
      ownClearedIds: evidence.ownClearedIds
    };
  }
  isAuthorizedHumanMessageForChannel(room, sender, channel) {
    if (sender.isBot || room.pause.isPaused) return false;
    return this.getWritableChatChannels(room, sender).includes(channel);
  }
  getBotActiveSocialChannel(room, bot) {
    if (room.phase === "LOBBY") return "lobby";
    if (room.phase === "GAME_OVER") return "public";
    if (!bot.isAlive) return "ghost";
    const rec = room.roles.get(bot.id);
    if (rec && ROLE_REGISTRY[rec.roleId].faction === "imposter" && room.settings.imposterChatEnabled && (room.phase === "NIGHT_INTRO" || room.phase === "NIGHT_ACTIONS" || room.phase === "MORNING_ANNOUNCEMENT")) {
      return "imposter";
    }
    return "public";
  }
  getRoomPhaseMessageCap(botCount, phase) {
    if (phase === "LOBBY") return Math.min(6, Math.max(2, botCount));
    if (phase === "GAME_OVER") return Math.min(4, Math.max(1, botCount));
    if (phase === "VOTING") return Math.min(3, Math.max(1, Math.ceil(botCount * 0.5)));
    if (phase === "DISCUSSION") return Math.min(10, Math.max(3, botCount * 2));
    return Math.min(6, Math.max(2, botCount));
  }
  /**
   * Bounded, deterministic, server-only bot social conversation scheduler.
   * - Runs strictly inside the existing 500ms server tick (no uncontrolled timers).
   * - Completely frozen when paused.
   * - Staggers messages across bots (ROOM_BOT_MIN_GAP_MS) and caps bot-to-bot chains.
   * - Cancels pending speech automatically on phase changes, pause, restart, or bot removal.
   */
  processBotSocial(room, now = Date.now()) {
    if (room.pause.isPaused) return;
    if (room.phase === "ROLE_ASSIGNMENT" || room.phase === "ROLE_BRIEFING") return;
    const bots = Array.from(room.players.values()).filter((p) => p.isBot).sort((a, b) => a.seatIndex - b.seatIndex);
    if (bots.length === 0) {
      this.botSocialStates.delete(room.id);
      return;
    }
    const phaseKey = `${room.phase}:${room.dayNumber}`;
    let social = this.botSocialStates.get(room.id);
    if (!social) {
      social = {
        phaseKey,
        phaseMessagesTotal: 0,
        botChainLengthByChannel: createEmptyBotChainLengths(),
        lastBotMessageAt: 0,
        lastBotSenderId: null,
        lastObservedHumanMessageIdByChannel: createEmptyObservedHumanMessageIds(),
        bots: /* @__PURE__ */ new Map()
      };
      this.botSocialStates.set(room.id, social);
    } else if (social.phaseKey !== phaseKey) {
      social.phaseKey = phaseKey;
      social.phaseMessagesTotal = 0;
      social.botChainLengthByChannel = createEmptyBotChainLengths();
      social.lastBotSenderId = null;
      social.lastObservedHumanMessageIdByChannel = createEmptyObservedHumanMessageIds();
      for (const entry of social.bots.values()) {
        entry.messagesThisPhase = 0;
        entry.lastRepliedMessageId = null;
        entry.pendingSpeak = null;
        entry.nextEvalAt = now;
      }
    }
    const liveBotIds = new Set(bots.map((b) => b.id));
    for (const pid of social.bots.keys()) {
      if (!liveBotIds.has(pid)) social.bots.delete(pid);
    }
    for (const channel of SOCIAL_CHANNELS) {
      const list = room.chat[channel];
      for (let i = list.length - 1; i >= 0; i--) {
        const msg = list[i];
        if (msg.isSystem || liveBotIds.has(msg.senderId)) continue;
        const sender = room.players.get(msg.senderId);
        if (!sender || sender.isBot) continue;
        if (!this.isAuthorizedHumanMessageForChannel(room, sender, channel)) continue;
        if (msg.id !== social.lastObservedHumanMessageIdByChannel[channel]) {
          social.lastObservedHumanMessageIdByChannel[channel] = msg.id;
          social.botChainLengthByChannel[channel] = 0;
        }
        break;
      }
    }
    const roomCap = this.getRoomPhaseMessageCap(bots.length, room.phase);
    if (social.phaseMessagesTotal >= roomCap) return;
    for (const bot of bots) {
      const entry = social.bots.get(bot.id);
      if (!entry?.pendingSpeak) continue;
      if (entry.pendingSpeak.phaseKey !== phaseKey) {
        entry.pendingSpeak = null;
        continue;
      }
      if (now < entry.pendingSpeak.sendAt) continue;
      if (social.lastBotMessageAt > 0 && now - social.lastBotMessageAt < ROOM_BOT_MIN_GAP_MS) {
        return;
      }
      const pending = entry.pendingSpeak;
      entry.pendingSpeak = null;
      if (room.phaseDeadlineAt !== null && now >= room.phaseDeadlineAt - 1e3) continue;
      const res = this.postInternalBotChat(room, bot.id, pending.channel, pending.body, now);
      if (res.ok) {
        entry.messagesThisPhase += 1;
        entry.lastSpokeAt = now;
        if (pending.replyToMessageId) entry.lastRepliedMessageId = pending.replyToMessageId;
        entry.recentOwnBodies.push(pending.body);
        if (entry.recentOwnBodies.length > MAX_RECENT_OWN_BODIES) {
          entry.recentOwnBodies.shift();
        }
        social.phaseMessagesTotal += 1;
        social.lastBotMessageAt = now;
        social.lastBotSenderId = bot.id;
        social.botChainLengthByChannel[pending.channel] += 1;
      }
      return;
    }
    for (const bot of bots) {
      if (room.pause.isPaused) return;
      let entry = social.bots.get(bot.id);
      if (!entry) {
        const currentRng = typeof bot.botRngState === "number" ? bot.botRngState : bot.botSeed ?? 1;
        const stagger = drawBotThinkDelayMs(currentRng, 2200, 6500);
        bot.botRngState = stagger.nextRngState;
        entry = {
          recentOwnBodies: [],
          messagesThisPhase: 0,
          lastSpokeAt: null,
          lastRepliedMessageId: null,
          nextEvalAt: now + stagger.delayMs,
          pendingSpeak: null
        };
        social.bots.set(bot.id, entry);
      }
      if (entry.pendingSpeak || now < entry.nextEvalAt) continue;
      const writable = this.getWritableChatChannels(room, bot);
      if (writable.length === 0) {
        entry.nextEvalAt = now + 2500;
        continue;
      }
      try {
        const singleCfg = this.getSingleBotConfig(room, bot);
        const obs = buildBotSocialObservation({
          state: this.buildClientState(room, bot, false, now),
          allowedWriteChannels: writable,
          botConfig: singleCfg
        });
        if (!obs) {
          entry.nextEvalAt = now + 3e3;
          continue;
        }
        const activeChannel = this.getBotActiveSocialChannel(room, bot);
        const memory = {
          recentOwnBodies: entry.recentOwnBodies,
          messagesThisPhase: entry.messagesThisPhase,
          phaseMessagesTotal: social.phaseMessagesTotal,
          lastSpokeAt: entry.lastSpokeAt,
          lastRepliedMessageId: entry.lastRepliedMessageId,
          botChainLength: social.botChainLengthByChannel[activeChannel],
          lastBotSenderId: social.lastBotSenderId
        };
        const currentRng = typeof bot.botRngState === "number" ? bot.botRngState : bot.botSeed ?? 1;
        const decision = decideBotConversation(obs, memory, currentRng, now, MAX_BOT_CHAIN_LENGTH);
        bot.botRngState = decision.nextRngState;
        if (decision.kind === "speak") {
          const desiredAt = now + decision.delayMs;
          const sendAt = room.phaseDeadlineAt !== null ? Math.min(desiredAt, Math.max(now, room.phaseDeadlineAt - 1500)) : desiredAt;
          entry.pendingSpeak = {
            channel: decision.channel,
            body: decision.body,
            sendAt,
            phaseKey,
            ...decision.replyToMessageId ? { replyToMessageId: decision.replyToMessageId } : {}
          };
          entry.nextEvalAt = sendAt + 2e3;
        } else if (decision.kind === "wait") {
          entry.nextEvalAt = now + Math.max(1e3, decision.waitMs);
        } else {
          entry.nextEvalAt = now + 4500;
        }
      } catch (err) {
        console.error(
          `[Bots] Social evaluation error for ${bot.name} in ${room.code}:`,
          err instanceof Error ? err.message : String(err)
        );
        entry.nextEvalAt = now + 5e3;
      }
    }
  }
  handleTransientBotFailure(sched, now, deadlineAt) {
    sched.lastErrorKind = "transient";
    sched.transientAttempts += 1;
    if (sched.transientAttempts > 2) {
      sched.status = "retry_exhausted";
      return;
    }
    const backoffMs = sched.transientAttempts === 1 ? 500 : 1e3;
    const nextRetryAt = now + backoffMs;
    if (deadlineAt !== null && nextRetryAt >= deadlineAt) {
      sched.status = "retry_exhausted";
      return;
    }
    sched.nextRetryAt = nextRetryAt;
  }
  enterRoleBriefing(room, now) {
    assertTransition(room.phase, "ROLE_BRIEFING");
    room.phase = "ROLE_BRIEFING";
    room.dayNumber = 1;
    room.phaseStartedAt = now;
    room.phaseDeadlineAt = null;
    room.nightStepDeadlineAt = null;
    for (const p of room.players.values()) {
      p.isReady = Boolean(p.isBot);
    }
    this.pushNarrator(room, buildRoleBriefingNarration(this.nextId("nar")));
    if (this.areAllBriefingPlayersReady(room)) {
      this.enterNightIntro(room, now);
      return;
    }
    this.emit(room);
  }
  enterNightIntro(room, now) {
    assertTransition(room.phase, "NIGHT_INTRO");
    room.phase = "NIGHT_INTRO";
    room.phaseStartedAt = now;
    room.phaseDeadlineAt = now + room.settings.nightIntroDurationSec * 1e3;
    room.nightActions = [];
    room.nightSilenceIds = /* @__PURE__ */ new Set();
    room.nightSkippedPromptIds = /* @__PURE__ */ new Set();
    room.cameFromMorning = false;
    this.pushNarrator(room, buildNightIntroNarration(this.nextId("nar"), room.dayNumber));
    this.emit(room);
  }
  enterNightActions(room, now) {
    assertTransition(room.phase, "NIGHT_ACTIONS");
    room.phase = "NIGHT_ACTIONS";
    room.phaseStartedAt = now;
    room.nightQueue = this.buildNightQueue(room);
    room.nightQueueIndex = 0;
    room.nightPulseCounter += 1;
    room.pendingAdvanceAfterSubmitTimer = null;
    room.nightSkippedPromptIds = /* @__PURE__ */ new Set();
    room.phaseDeadlineAt = now + room.settings.nightActionDurationSec * 1e3;
    room.nightStepDeadlineAt = null;
    this.pushNarrator(
      room,
      buildNeutralNightActionNarration(this.nextId("nar"), room.dayNumber, room.nightPulseCounter)
    );
    this.emit(room);
  }
  enterNightResolution(room, now) {
    assertTransition(room.phase, "NIGHT_RESOLUTION");
    room.phase = "NIGHT_RESOLUTION";
    room.nightStepDeadlineAt = null;
    room.pendingAdvanceAfterSubmitTimer = null;
    const skippedPrompts = this.getNightSkippedPromptIds(room);
    const skippedActionKeys = this.getSkippedNightActionKeys(room.nightQueue, skippedPrompts);
    room.nightActions = room.nightActions.filter((a) => {
      if (a.nightNumber !== room.dayNumber) return true;
      return !a.skipped && !skippedActionKeys.has(`${a.actorId}:${a.actionType}`);
    });
    const currentNightActions = room.nightActions.filter(
      (a) => a.nightNumber === room.dayNumber
    );
    const rolesForResolution = new Map(
      Array.from(room.roles.entries()).map(([playerId, rec]) => [
        playerId,
        {
          ...rec,
          ...rec.executionerTargetIds ? { executionerTargetIds: [...rec.executionerTargetIds] } : {},
          ...rec.executionerCompletedTargetIds ? { executionerCompletedTargetIds: [...rec.executionerCompletedTargetIds] } : {}
        }
      ])
    );
    const resolution = resolveNight({
      nightNumber: room.dayNumber,
      players: Array.from(room.players.values()).map((p) => ({
        id: p.id,
        name: p.name,
        isAlive: p.isAlive
      })),
      roles: rolesForResolution,
      actions: currentNightActions,
      revealRoleOnElimination: room.settings.revealRoleOnElimination,
      lastNightClueFallback: room.lastNightSummaryClue,
      now
    });
    const committedActors = /* @__PURE__ */ new Set();
    for (let i = currentNightActions.length - 1; i >= 0; i -= 1) {
      const action = currentNightActions[i];
      const key = `${action.actorId}:${action.actionType}`;
      if (committedActors.has(key)) continue;
      const queueItem = room.nightQueue.find(
        (q) => q.actorId === action.actorId && q.actionType === action.actionType
      );
      if (action.skipped || queueItem?.skipped || queueItem && skippedPrompts.has(queueItem.promptId)) {
        committedActors.add(key);
        continue;
      }
      if (resolution.silencedPlayerIds.has(action.actorId)) {
        committedActors.add(key);
        continue;
      }
      const actor = room.players.get(action.actorId);
      const rec = room.roles.get(action.actorId);
      if (!actor?.isAlive || !rec) continue;
      if (action.actionType === "role_ability" && action.targetId !== null) {
        const def = ROLE_REGISTRY[rec.roleId];
        const target = room.players.get(action.targetId);
        if (!target) continue;
        if (def.targetRequirement === "dead_any" ? target.isAlive : !target.isAlive) continue;
        if (def.targetRequirement === "alive_other" && target.id === actor.id) continue;
        if (rec.roleId === "assassin") {
          if (room.dayNumber === 1) continue;
          const targetRec = room.roles.get(target.id);
          if (targetRec && ROLE_REGISTRY[targetRec.roleId].faction === "imposter") continue;
        }
        committedActors.add(key);
        if (def.noConsecutiveRepeat) rec.lastProtectedTargetId = action.targetId;
        if (def.usesPerMatch !== void 0 && rec.usesRemaining !== void 0) {
          if (rec.roleId !== "bodyguard" || resolution.bodyguardInterceptedActorIds.has(action.actorId)) {
            rec.usesRemaining = Math.max(0, rec.usesRemaining - 1);
          }
        }
        if (def.cooldownNights) rec.lastUsedNight = room.dayNumber;
      } else if (action.actionType === "instinct_card" && !rec.instinctCardUsed) {
        committedActors.add(key);
        rec.instinctCardUsed = true;
      }
    }
    room.lastNightSummaryClue = resolution.lastNightSummaryClue;
    room.nightSilenceIds = resolution.silencedPlayerIds;
    const assassinKillTargets = currentNightActions.filter(
      (a) => !a.skipped && !resolution.silencedPlayerIds.has(a.actorId) && a.actionType === "role_ability" && a.roleId === "assassin" && a.targetId !== null
    );
    const hadDoctorOrGuardSave = resolution.bodyguardInterceptedActorIds.size > 0 || room.dayNumber >= 2 && assassinKillTargets.some(
      (a) => a.targetId !== null && !resolution.deaths.some((d) => d.playerId === a.targetId)
    );
    recordNightLedgerFacts(room, {
      nightNumber: room.dayNumber,
      hadSave: hadDoctorOrGuardSave,
      hadSilence: resolution.silencedPlayerIds.size > 0,
      hadDeception: resolution.manipulatedPlayerIds.size > 0,
      hadMultiStrike: assassinKillTargets.length >= 2,
      deathCount: resolution.deaths.length
    });
    const nightDeadIds = /* @__PURE__ */ new Set();
    if (!room.ghostEnteredPlayerIds) room.ghostEnteredPlayerIds = /* @__PURE__ */ new Set();
    for (const d of resolution.deaths) {
      const target = room.players.get(d.playerId);
      const rec = room.roles.get(d.playerId);
      if (!target) continue;
      target.isAlive = false;
      target.eliminationReason = d.reason;
      target.eliminatedDay = room.dayNumber;
      nightDeadIds.add(d.playerId);
      room.ghostEnteredPlayerIds.add(d.playerId);
      if (room.settings.revealRoleOnElimination && rec) {
        target.revealedRole = rec.roleId;
        target.revealedFaction = ROLE_REGISTRY[rec.roleId].faction;
      }
    }
    for (const deadId of nightDeadIds) {
      ensureGhostTasksAssigned(room, deadId, now);
    }
    if (nightDeadIds.size > 0) {
      const replacements = replaceFallenExecutionerTargets({
        roles: room.roles,
        players: Array.from(room.players.values()).map((p) => ({ id: p.id, isAlive: p.isAlive })),
        eliminatedPlayerIds: nightDeadIds,
        rng: secureRandomFloat
      });
      for (const rep of replacements) {
        const fallenName = room.players.get(rep.replacedTargetId)?.name ?? "Your mark";
        const nextName = rep.replacementTargetId ? room.players.get(rep.replacementTargetId)?.name ?? "another guest" : null;
        this.addPrivateEvent(room, rep.executionerId, {
          id: this.nextId("pe"),
          type: "info",
          title: "Mark Replaced",
          message: nextName ? `${fallenName} fell before daytime voting. Your replacement mark is ${nextName}.` : `${fallenName} fell before daytime voting, leaving no additional replacement marks available.`,
          nightNumber: room.dayNumber,
          timestamp: now
        });
      }
    }
    for (const [playerId, events] of resolution.privateEventsByPlayer.entries()) {
      for (const ev of events) {
        this.addPrivateEvent(room, playerId, ev);
      }
    }
    assertTransition("NIGHT_RESOLUTION", "MORNING_ANNOUNCEMENT");
    room.phase = "MORNING_ANNOUNCEMENT";
    room.phaseStartedAt = now;
    room.phaseDeadlineAt = now + room.settings.morningDurationSec * 1e3;
    room.cameFromMorning = true;
    this.pushNarrator(
      room,
      buildMorningAnnouncementNarration(
        this.nextId("nar"),
        room.dayNumber,
        resolution.deaths.map((d) => {
          const rec = room.roles.get(d.playerId);
          const significance = d.reason === "night_attack" && isSignificantCrewRole(rec?.roleId) ? "key_crew_loss" : "standard";
          return {
            name: d.playerName,
            revealedRoleName: d.revealedRoleName,
            reason: d.reason,
            significance
          };
        })
      )
    );
    this.emit(room);
  }
  checkVictoryAfterMorning(room, now) {
    assertTransition(room.phase, "VICTORY_CHECK");
    room.phase = "VICTORY_CHECK";
    room.phaseStartedAt = now;
    room.phaseDeadlineAt = null;
    const result = evaluateVictory({
      players: Array.from(room.players.values()),
      roles: room.roles,
      priorIndependentWinners: room.independentWinners
    });
    room.independentWinners = result.independentWinners;
    if (result.isGameOver) {
      assertTransition("VICTORY_CHECK", "GAME_OVER");
      this.finalizeGameOver(room, result, now);
      return;
    }
    assertTransition("VICTORY_CHECK", "DISCUSSION");
    room.phase = "DISCUSSION";
    room.cameFromMorning = false;
    room.phaseStartedAt = now;
    room.phaseDeadlineAt = now + room.settings.discussionDurationSec * 1e3;
    this.pushNarrator(room, buildDiscussionNarration(this.nextId("nar"), room.dayNumber));
    this.emit(room);
  }
  enterVoting(room, now) {
    assertTransition(room.phase, "VOTING");
    room.phase = "VOTING";
    room.phaseStartedAt = now;
    room.phaseDeadlineAt = null;
    room.votes = /* @__PURE__ */ new Map();
    room.abandonedVoterIds = /* @__PURE__ */ new Set();
    room.lastVoteSummary = void 0;
    this.pushNarrator(room, buildVotingNarration(this.nextId("nar"), room.dayNumber));
    this.emit(room);
  }
  enterExecution(room, now) {
    assertTransition(room.phase, "EXECUTION");
    room.phase = "EXECUTION";
    room.phaseStartedAt = now;
    room.phaseDeadlineAt = now + room.settings.executionDurationSec * 1e3;
    room.judgment = null;
    const alivePlayersAtClose = Array.from(room.players.values()).filter((p) => p.isAlive).sort((a, b) => a.seatIndex - b.seatIndex);
    const aliveIds = new Set(alivePlayersAtClose.map((p) => p.id));
    const tally = tallyVotes({
      votes: Array.from(room.votes.values()),
      alivePlayerIds: aliveIds,
      tieEliminatesNobody: true
    });
    const candidateResults = alivePlayersAtClose.map((p) => ({
      playerId: p.id,
      playerName: p.name,
      avatar: p.avatar,
      seatIndex: p.seatIndex,
      votes: tally.countsByTarget.get(p.id) ?? 0,
      isEliminated: tally.eliminatedPlayerId === p.id
    })).sort((a, b) => b.votes - a.votes || a.seatIndex - b.seatIndex);
    let eliminatedInfo = null;
    if (tally.eliminatedPlayerId) {
      const victim = room.players.get(tally.eliminatedPlayerId);
      const rec = room.roles.get(tally.eliminatedPlayerId);
      if (victim && victim.isAlive && rec) {
        victim.isAlive = false;
        victim.eliminationReason = "day_vote";
        victim.eliminatedDay = room.dayNumber;
        if (room.settings.revealRoleOnElimination) {
          victim.revealedRole = rec.roleId;
          victim.revealedFaction = ROLE_REGISTRY[rec.roleId].faction;
        }
        eliminatedInfo = {
          name: victim.name,
          revealedRoleName: room.settings.revealRoleOnElimination ? ROLE_REGISTRY[rec.roleId].name : void 0,
          revealedFaction: room.settings.revealRoleOnElimination ? ROLE_REGISTRY[rec.roleId].faction : void 0
        };
      }
    }
    room.lastVoteSummary = {
      dayNumber: room.dayNumber,
      eliminatedPlayerId: tally.eliminatedPlayerId,
      eliminatedPlayerName: eliminatedInfo?.name ?? null,
      revealedRoleName: eliminatedInfo?.revealedRoleName,
      revealedFaction: eliminatedInfo?.revealedFaction,
      wasTie: tally.wasTie,
      totalVotes: tally.totalVotes,
      abstainCount: tally.abstainCount,
      candidateResults
    };
    const victoryCheck = evaluateVictory({
      players: Array.from(room.players.values()),
      roles: room.roles,
      votedOutPlayerId: tally.eliminatedPlayerId,
      priorIndependentWinners: room.independentWinners
    });
    room.independentWinners = victoryCheck.independentWinners;
    if (victoryCheck.jokerJustWonPlayerId) {
      this.addPrivateEvent(room, victoryCheck.jokerJustWonPlayerId, {
        id: this.nextId("pe"),
        type: "victory_status",
        title: "Last Laugh Achieved",
        message: "The council voted you out. You have fulfilled your independent objective.",
        nightNumber: room.dayNumber,
        timestamp: now
      });
    }
    for (const prog of victoryCheck.executionerProgressUpdates ?? []) {
      const execRec = room.roles.get(prog.playerId);
      if (execRec) {
        const completed = [...execRec.executionerCompletedTargetIds ?? []];
        if (!completed.includes(prog.eliminatedTargetId)) {
          completed.push(prog.eliminatedTargetId);
        }
        execRec.executionerCompletedTargetIds = completed;
        const activeTargets = execRec.executionerTargetIds && execRec.executionerTargetIds.length > 0 ? execRec.executionerTargetIds : execRec.executionerTargetId ? [execRec.executionerTargetId] : [];
        execRec.executionerTargetId = activeTargets.find((id) => !completed.includes(id));
      }
      this.addPrivateEvent(room, prog.playerId, {
        id: this.nextId("pe"),
        type: prog.justWon ? "victory_status" : "info",
        title: prog.justWon ? "Contract Fulfilled" : `Mark Eliminated (${prog.completedCount}/${prog.quota})`,
        message: prog.justWon ? `All ${prog.quota} marked targets have been voted out while you survived. You claim an independent victory.` : `${eliminatedInfo?.name ?? "Your marked target"} was voted out by the council (${prog.completedCount}/${prog.quota} completed).`,
        nightNumber: room.dayNumber,
        timestamp: now
      });
    }
    if (room.settings.gameMode === "3d") {
      const resultsStartedAt = now;
      const resultsEndsAt = now + VOTING_RESULTS_REVEAL_MS;
      const elimId = tally.eliminatedPlayerId;
      if (elimId) {
        const exileStartsAt = resultsEndsAt;
        const exileEndsAt = exileStartsAt + EXILE_CINEMATIC_MS;
        room.phaseDeadlineAt = exileEndsAt;
        room.judgment = {
          eventId: `judgment-${room.sessionId}-d${room.dayNumber}-${elimId}`,
          stage: "results",
          resultsStartedAt,
          resultsEndsAt,
          exileStartsAt,
          exileEndsAt,
          exileDurationMs: EXILE_CINEMATIC_MS,
          exilePlayerId: elimId
        };
      } else {
        room.phaseDeadlineAt = resultsEndsAt;
        room.judgment = {
          eventId: `judgment-${room.sessionId}-d${room.dayNumber}-none`,
          stage: "results",
          resultsStartedAt,
          resultsEndsAt,
          exileStartsAt: null,
          exileEndsAt: null,
          exileDurationMs: 0,
          exilePlayerId: null
        };
      }
    } else {
      room.judgment = null;
    }
    this.pushNarrator(
      room,
      buildExecutionNarration(this.nextId("nar"), room.dayNumber, eliminatedInfo, tally.wasTie)
    );
    this.emit(room);
  }
  checkVictoryAfterExecution(room, now) {
    assertTransition(room.phase, "VICTORY_CHECK");
    room.phase = "VICTORY_CHECK";
    room.phaseStartedAt = now;
    room.phaseDeadlineAt = null;
    room.judgment = null;
    const result = evaluateVictory({
      players: Array.from(room.players.values()),
      roles: room.roles,
      priorIndependentWinners: room.independentWinners
    });
    room.independentWinners = result.independentWinners;
    if (result.isGameOver) {
      assertTransition("VICTORY_CHECK", "GAME_OVER");
      this.finalizeGameOver(room, result, now);
      return;
    }
    if (!room.ghostEnteredPlayerIds) room.ghostEnteredPlayerIds = /* @__PURE__ */ new Set();
    for (const p of room.players.values()) {
      if (!p.isAlive) {
        room.ghostEnteredPlayerIds.add(p.id);
        ensureGhostTasksAssigned(room, p.id, now);
      }
    }
    room.lastVoteSummary = void 0;
    room.dayNumber += 1;
    assertTransition("VICTORY_CHECK", "NIGHT_INTRO");
    room.phase = "NIGHT_INTRO";
    room.phaseStartedAt = now;
    room.phaseDeadlineAt = now + room.settings.nightIntroDurationSec * 1e3;
    room.nightActions = [];
    room.nightSilenceIds = /* @__PURE__ */ new Set();
    room.cameFromMorning = false;
    this.pushNarrator(room, buildNightIntroNarration(this.nextId("nar"), room.dayNumber));
    this.emit(room);
  }
  finalizeGameOver(room, result, now) {
    assertTransition(room.phase, "GAME_OVER");
    room.phase = "GAME_OVER";
    room.phaseStartedAt = now;
    room.phaseDeadlineAt = null;
    room.nightStepDeadlineAt = null;
    room.pendingAdvanceAfterSubmitTimer = null;
    room.judgment = null;
    room.pause = createInitialPauseRecord();
    for (const p of room.players.values()) {
      const rec = room.roles.get(p.id);
      if (rec) {
        p.revealedRole = rec.roleId;
        p.revealedFaction = ROLE_REGISTRY[rec.roleId].faction;
      }
    }
    room.victory = buildVictorySummary({
      players: Array.from(room.players.values()),
      roles: room.roles,
      result,
      totalDays: room.dayNumber,
      endedAt: now
    });
    this.pushNarrator(
      room,
      buildGameOverNarration(this.nextId("nar"), result.winningFaction, result.reason, room.dayNumber)
    );
    this.emit(room);
  }
  toPublicPlayer(p, room) {
    const pub = {
      id: p.id,
      name: p.name,
      avatar: p.avatar,
      isHost: p.isHost,
      isReady: p.isReady,
      isAlive: p.isAlive,
      isConnected: p.isConnected,
      seatIndex: p.seatIndex,
      joinedAt: p.joinedAt
    };
    if (p.revealedRole) pub.revealedRole = p.revealedRole;
    if (p.revealedFaction) pub.revealedFaction = p.revealedFaction;
    if (p.eliminationReason) pub.eliminationReason = p.eliminationReason;
    if (p.eliminatedDay !== void 0) pub.eliminatedDay = p.eliminatedDay;
    if (p.isBot) {
      pub.isBot = true;
    }
    if (room?.phase === "ROLE_BRIEFING") {
      pub.briefingReady = p.isBot ? true : p.isReady;
    }
    if (room?.phase === "VOTING" && room.abandonedVoterIds?.has(p.id)) {
      pub.votingAbandoned = true;
    }
    return pub;
  }
  /**
   * Builds a strictly privacy-isolated ClientGameState tailored for one specific viewer.
   * NO secret role, NO active night actor, NO unauthorized chat, NO individual vote leaks!
   */
  buildClientState(room, player, isDisplayMode, now = Date.now()) {
    const players = Array.from(room.players.values()).sort((a, b) => a.seatIndex - b.seatIndex).map((p) => this.toPublicPlayer(p, room));
    const self = player ? this.toPublicPlayer(player, room) : null;
    let privateRole = null;
    if (player && !isDisplayMode && room.phase !== "LOBBY") {
      const rec = room.roles.get(player.id);
      if (rec) {
        const def = ROLE_REGISTRY[rec.roleId];
        let cooldownRemainingNights;
        if (def.cooldownNights) {
          if (rec.lastUsedNight !== void 0) {
            const isDaytime = room.phase === "MORNING_ANNOUNCEMENT" || room.phase === "DISCUSSION" || room.phase === "VOTING" || room.phase === "EXECUTION";
            const referenceNight = isDaytime ? room.dayNumber + 1 : room.dayNumber;
            cooldownRemainingNights = Math.max(
              0,
              rec.lastUsedNight + def.cooldownNights + 1 - referenceNight
            );
          } else {
            cooldownRemainingNights = 0;
          }
        }
        privateRole = {
          roleId: rec.roleId,
          roleName: def.name,
          faction: def.faction,
          description: def.description,
          abilityName: def.abilityName,
          abilityDescription: def.abilityDescription,
          winCondition: def.winCondition,
          specialInstructions: def.specialInstructions,
          usesRemaining: rec.usesRemaining,
          cooldownRemainingNights,
          lastProtectedTargetId: rec.lastProtectedTargetId,
          silencedThisNight: room.nightSilenceIds.has(player.id),
          promotedToAssassin: rec.promotedToAssassin
        };
        if (rec.instinctCardId) {
          const card = INSTINCT_CARD_REGISTRY[rec.instinctCardId];
          privateRole.instinctCard = {
            id: card.id,
            name: card.name,
            description: card.description,
            used: rec.instinctCardUsed
          };
        }
        if (rec.roleId === "executioner") {
          const completedIds = rec.executionerCompletedTargetIds ?? [];
          const completedSet = new Set(completedIds);
          const rawTargetIds = rec.executionerTargetIds && rec.executionerTargetIds.length > 0 ? rec.executionerTargetIds : rec.executionerTargetId ? [rec.executionerTargetId] : [];
          const allTrackedIds = [...completedIds];
          for (const id of rawTargetIds) {
            if (!allTrackedIds.includes(id)) allTrackedIds.push(id);
          }
          const primaryId = rawTargetIds.find((id) => !completedSet.has(id)) ?? rec.executionerTargetId ?? allTrackedIds[0];
          const quota = rec.executionerQuota ?? (rawTargetIds.length > 0 ? rawTargetIds.length : 1);
          privateRole.executionerQuota = quota;
          privateRole.executionerCompletedCount = completedIds.length;
          privateRole.executionerCompletedTargetIds = [...completedIds];
          privateRole.executionerTargets = allTrackedIds.map((targetId) => {
            const tp = room.players.get(targetId);
            const status = completedSet.has(targetId) ? "voted_out" : tp && !tp.isAlive ? "eliminated" : "alive";
            return {
              playerId: targetId,
              playerName: tp?.name ?? "Unknown Guest",
              status
            };
          });
          if (primaryId) {
            privateRole.executionerTargetId = primaryId;
            privateRole.executionerTargetName = room.players.get(primaryId)?.name;
          }
        } else if (rec.executionerTargetId) {
          privateRole.executionerTargetId = rec.executionerTargetId;
          privateRole.executionerTargetName = room.players.get(rec.executionerTargetId)?.name;
        }
        if (def.faction === "imposter" && player.isAlive) {
          privateRole.fellowImposters = Array.from(room.players.values()).filter((other) => {
            if (other.id === player.id) return false;
            const oRec = room.roles.get(other.id);
            return oRec && ROLE_REGISTRY[oRec.roleId].faction === "imposter";
          }).sort((a, b) => a.seatIndex - b.seatIndex).map((other) => {
            const oRec = room.roles.get(other.id);
            const oDef = ROLE_REGISTRY[oRec.roleId];
            return {
              id: other.id,
              name: other.name,
              roleId: oRec.roleId,
              roleName: oDef.name,
              faction: oDef.faction,
              isAlive: other.isAlive
            };
          });
        }
      }
    }
    let activePrompt = null;
    if (player && !isDisplayMode && player.isAlive && room.phase === "NIGHT_ACTIONS" && !room.pause.isPaused) {
      const current = room.nightQueue.find((q) => q.actorId === player.id);
      if (current) {
        const rec = room.roles.get(player.id);
        if (rec) {
          const alreadySubmitted = room.nightActions.find(
            (a) => a.nightNumber === room.dayNumber && a.actorId === player.id && a.actionType === current.actionType
          );
          const alreadySkipped = Boolean(
            current.skipped || room.nightSkippedPromptIds?.has(current.promptId)
          );
          if (current.actionType === "role_ability") {
            const def = ROLE_REGISTRY[rec.roleId];
            const eligibleTargets = Array.from(room.players.values()).filter((t) => {
              if (def.targetRequirement === "dead_any") return !t.isAlive;
              if (!t.isAlive) return false;
              if (def.targetRequirement === "alive_other" && t.id === player.id) return false;
              if (rec.roleId === "assassin") {
                const tRec = room.roles.get(t.id);
                if (tRec && ROLE_REGISTRY[tRec.roleId].faction === "imposter") return false;
              }
              if (def.noConsecutiveRepeat && rec.lastProtectedTargetId === t.id) return false;
              return true;
            }).sort((a, b) => a.seatIndex - b.seatIndex).map((t) => ({ id: t.id, name: t.name, avatar: t.avatar }));
            activePrompt = {
              promptId: current.promptId,
              nightNumber: room.dayNumber,
              actionType: "role_ability",
              roleId: rec.roleId,
              title: def.abilityName,
              instruction: def.abilityDescription,
              deadlineAt: room.phaseDeadlineAt,
              eligibleTargets,
              requiresTarget: def.targetRequirement !== "none",
              allowsSkip: true,
              submitted: Boolean(alreadySubmitted || alreadySkipped),
              skipped: alreadySkipped,
              submittedTargetId: alreadySkipped ? null : alreadySubmitted?.targetId ?? null
            };
          } else if (current.actionType === "instinct_card" && rec.instinctCardId) {
            const card = INSTINCT_CARD_REGISTRY[rec.instinctCardId];
            const eligibleTargets = card.requiresTarget ? Array.from(room.players.values()).filter((t) => t.isAlive && t.id !== player.id).sort((a, b) => a.seatIndex - b.seatIndex).map((t) => ({ id: t.id, name: t.name, avatar: t.avatar })) : [];
            activePrompt = {
              promptId: current.promptId,
              nightNumber: room.dayNumber,
              actionType: "instinct_card",
              instinctCardId: card.id,
              title: `Instinct Card \xB7 ${card.name}`,
              instruction: card.description,
              deadlineAt: room.phaseDeadlineAt,
              eligibleTargets,
              requiresTarget: card.requiresTarget,
              allowsSkip: true,
              allowMessage: card.id === "anonymous_tip",
              submitted: Boolean(alreadySubmitted || alreadySkipped),
              skipped: alreadySkipped,
              submittedTargetId: alreadySkipped ? null : alreadySubmitted?.targetId ?? null,
              submittedMessage: alreadySkipped ? void 0 : alreadySubmitted?.message
            };
          }
        }
      }
    }
    const allowedChatChannels = this.getAllowedReadChatChannels(room, player);
    const chat = {
      lobby: allowedChatChannels.includes("lobby") ? room.chat.lobby : [],
      public: allowedChatChannels.includes("public") ? room.chat.public : [],
      imposter: allowedChatChannels.includes("imposter") ? room.chat.imposter : [],
      ghost: allowedChatChannels.includes("ghost") ? room.chat.ghost : []
    };
    const initiatorConnected = room.pause.pausedByPlayerId ? room.players.get(room.pause.pausedByPlayerId)?.isConnected ?? false : false;
    const pauseDTO = {
      isPaused: room.pause.isPaused,
      pausedByPlayerId: room.pause.pausedByPlayerId,
      pausedByName: room.pause.pausedByName,
      pausedAt: room.pause.pausedAt,
      pausedFromPhase: room.pause.pausedFromPhase,
      pausedRemainingMs: room.pause.pausedRemainingMs,
      pauseVersion: room.pause.pauseVersion,
      canResume: player ? canPlayerResume({ pause: room.pause, playerId: player.id, isHost: player.isHost }) : false,
      initiatorConnected
    };
    let voteStatus = null;
    if (room.phase === "VOTING" || room.phase === "EXECUTION" || room.phase === "GAME_OVER") {
      const abandonedCount = room.abandonedVoterIds?.size ?? 0;
      const eligibleVotersCount = this.getEligibleVoters(room).length;
      const myVote = player ? room.votes.get(player.id) : void 0;
      const rec = player ? room.roles.get(player.id) : void 0;
      const playerAbandoned = Boolean(player && room.abandonedVoterIds?.has(player.id));
      voteStatus = {
        votingOpen: room.phase === "VOTING" && !room.pause.isPaused && !playerAbandoned,
        myVoteTargetId: myVote?.targetId ?? null,
        hasVoted: Boolean(myVote),
        votesCastCount: room.votes.size,
        eligibleVotersCount,
        abandonedVotersCount: abandonedCount,
        voteWeight: rec ? ROLE_REGISTRY[rec.roleId].voteWeight : 1,
        tallySummary: room.phase !== "VOTING" ? room.lastVoteSummary : void 0
      };
    }
    return {
      roomCode: room.code,
      roomId: room.id,
      phase: room.phase,
      dayNumber: room.dayNumber,
      revision: room.revision,
      serverTime: now,
      phaseStartedAt: room.phaseStartedAt,
      phaseDeadlineAt: room.pause.isPaused ? null : room.phaseDeadlineAt,
      isDisplayMode,
      settings: (() => {
        const clean = { ...room.settings };
        delete clean._ghost_realm_state;
        delete clean._ghost_evidence_state;
        delete clean.qa_bots;
        delete clean.qa_bot_match;
        delete clean.qa_bot_language;
        return {
          ...clean,
          gameMode: normalizeGameMode(room.settings?.gameMode)
        };
      })(),
      players,
      self,
      pause: pauseDTO,
      narrator: room.narrator,
      narratorHistory: room.narratorHistory,
      privateRole,
      activePrompt,
      privateEvents: player && !isDisplayMode ? room.privateEvents.get(player.id) ?? [] : [],
      voteStatus,
      judgment: room.phase === "EXECUTION" && room.settings.gameMode === "3d" && room.judgment ? { ...room.judgment } : null,
      forgottenEvidence: buildForgottenEvidenceClientDTO(room, player, isDisplayMode),
      allowedChatChannels,
      chat,
      victory: room.phase === "GAME_OVER" ? room.victory : null,
      // Neutral boolean ONLY for the player who owns activePrompt (never exposed for others!)
      hasNightActionPending: Boolean(activePrompt && !activePrompt.submitted),
      isQaBotMatch: Boolean(room.hasBotParticipants),
      ...player && !isDisplayMode && !player.isBot && player.isHost ? { hostBotConfig: this.getRoomBotConfig(room) } : {}
    };
  }
};

// server/persistence/supabaseStore.ts
import crypto2 from "node:crypto";
import { createClient } from "@supabase/supabase-js";

// server/persistence/repository.ts
function computeFavoriteRole(roleCounts) {
  let bestRole = null;
  let bestCount = 0;
  for (const [role, count] of Object.entries(roleCounts)) {
    if (typeof count === "number" && count > bestCount) {
      bestCount = count;
      bestRole = role;
    }
  }
  return bestRole;
}
function emptyStats() {
  return {
    matchesPlayed: 0,
    wins: 0,
    crewWins: 0,
    imposterWins: 0,
    independentWins: 0,
    totalDaysSurvived: 0,
    roleCounts: {},
    favoriteRole: null
  };
}

// server/persistence/supabaseStore.ts
function toIso(ms) {
  if (ms === null || ms === void 0 || !Number.isFinite(ms)) return null;
  return new Date(ms).toISOString();
}
function toMs(val) {
  if (!val) return null;
  const parsed = Date.parse(val);
  return Number.isFinite(parsed) ? parsed : null;
}
function isUuid(value) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
}
function stableUuid(seed) {
  if (isUuid(seed)) return seed;
  const hash = crypto2.createHash("sha256").update(seed).digest("hex");
  return `${hash.slice(0, 8)}-${hash.slice(8, 12)}-4${hash.slice(13, 16)}-a${hash.slice(17, 20)}-${hash.slice(20, 32)}`;
}
var SupabasePersistenceStore = class {
  constructor(supabaseUrl2, serviceRoleKey) {
    this.mode = "supabase";
    this.client = createClient(supabaseUrl2, serviceRoleKey, {
      auth: {
        autoRefreshToken: false,
        persistSession: false
      }
    });
  }
  async saveRoomSnapshot(snapshot) {
    const hostPlayer = snapshot.players.find((p) => p.isHost) ?? null;
    const hasBots = snapshot.players.some((p) => p.isBot);
    const persistedSettings = { ...snapshot.settings };
    delete persistedSettings.qa_bots;
    delete persistedSettings.qa_bot_match;
    delete persistedSettings.qa_bot_language;
    delete persistedSettings._ghost_realm_state;
    delete persistedSettings._ghost_evidence_state;
    if (snapshot.phase !== "LOBBY" && snapshot.ghostRealmState && snapshot.ghostRealmState.ghostPlayerIds.length > 0) {
      persistedSettings._ghost_realm_state = {
        matchId: snapshot.ghostRealmState.matchId,
        ghostPlayerIds: [...snapshot.ghostRealmState.ghostPlayerIds]
      };
    }
    if (snapshot.phase !== "LOBBY" && snapshot.ghostEvidenceState) {
      persistedSettings._ghost_evidence_state = snapshot.ghostEvidenceState;
    }
    if (hasBots) {
      const qaBots = {};
      for (const p of snapshot.players) {
        if (!p.isBot) continue;
        const profile = p.botProfile === "defensive" || p.botProfile === "aggressive" || p.botProfile === "random" ? p.botProfile : "random";
        const difficulty = isValidBotDifficulty(p.botDifficulty) ? p.botDifficulty : "NORMAL";
        const personality = isValidBotPersonality(p.botPersonality) ? p.botPersonality : defaultPersonalityForProfile(profile);
        qaBots[p.id] = {
          profile,
          difficulty,
          personality,
          seed: typeof p.botSeed === "number" ? p.botSeed : 1,
          rngState: typeof p.botRngState === "number" ? p.botRngState : typeof p.botSeed === "number" ? p.botSeed : 1
        };
      }
      persistedSettings.qa_bots = qaBots;
    }
    if (snapshot.botLanguage !== void 0 || hasBots) {
      persistedSettings.qa_bot_language = normalizeBotLanguage(snapshot.botLanguage);
    }
    if (snapshot.isQaBotMatch) {
      persistedSettings.qa_bot_match = true;
    }
    const { error: roomErr } = await this.client.from("rooms").upsert(
      {
        id: snapshot.id,
        code: snapshot.code,
        status: snapshot.phase,
        host_player_id: hostPlayer?.id ?? null,
        settings: persistedSettings,
        created_at: toIso(snapshot.createdAt)
      },
      { onConflict: "id" }
    );
    if (roomErr) throw new Error(`Supabase rooms upsert failed: ${roomErr.message}`);
    if (snapshot.players.length > 0) {
      const playerRows = snapshot.players.map((p) => ({
        id: p.id,
        room_id: snapshot.id,
        display_name: p.name.slice(0, 24),
        avatar: p.avatar,
        session_token_hash: p.tokenHash,
        seat_index: p.seatIndex,
        is_host: p.isHost,
        is_ready: p.isReady,
        is_alive: p.isAlive,
        is_connected: p.isConnected,
        joined_at: toIso(p.joinedAt),
        last_seen_at: toIso(p.lastSeenAt),
        revealed_role: p.revealedRole ?? null,
        revealed_faction: p.revealedFaction ?? null,
        elimination_reason: p.eliminationReason ?? null,
        eliminated_day: p.eliminatedDay ?? null
      }));
      const { error: playerErr } = await this.client.from("room_players").upsert(playerRows, { onConflict: "id" });
      if (playerErr) throw new Error(`Supabase room_players upsert failed: ${playerErr.message}`);
    }
    if (snapshot.displayTokenHashes.length > 0) {
      const dispRows = snapshot.displayTokenHashes.map((hash) => ({
        room_id: snapshot.id,
        token_hash: hash
      }));
      const { error: dispErr } = await this.client.from("room_display_tokens").upsert(dispRows, { onConflict: "room_id,token_hash" });
      if (dispErr) {
        throw new Error(`Supabase room_display_tokens upsert failed: ${dispErr.message}`);
      }
    }
    const { error: sessErr } = await this.client.from("game_sessions").upsert(
      {
        id: snapshot.sessionId,
        room_id: snapshot.id,
        phase: snapshot.phase,
        day_number: snapshot.dayNumber,
        revision: snapshot.revision,
        recovery_lock_version: snapshot.recoveryLockVersion,
        phase_started_at: toIso(snapshot.phaseStartedAt),
        phase_deadline_at: toIso(snapshot.phaseDeadlineAt),
        came_from_morning: snapshot.cameFromMorning,
        is_paused: snapshot.pause.isPaused,
        paused_by_player_id: snapshot.pause.pausedByPlayerId,
        paused_at: toIso(snapshot.pause.pausedAt),
        paused_from_phase: snapshot.pause.pausedFromPhase,
        paused_remaining_ms: snapshot.pause.pausedRemainingMs,
        paused_night_remaining_ms: snapshot.pause.pausedNightRemainingMs,
        pause_version: snapshot.pause.pauseVersion,
        current_night_action_index: snapshot.nightQueueIndex,
        night_queue: snapshot.nightQueue,
        night_step_deadline_at: toIso(snapshot.nightStepDeadlineAt),
        night_pulse_counter: snapshot.nightPulseCounter,
        last_night_summary_clue: snapshot.lastNightSummaryClue,
        last_vote_summary: snapshot.lastVoteSummary ?? null,
        independent_winners: snapshot.independentWinners,
        victory_summary: snapshot.victory,
        winning_faction: snapshot.victory?.winningFaction ?? null,
        ended_at: toIso(snapshot.victory?.endedAt ?? null),
        host_disconnected_at: toIso(snapshot.hostDisconnectedAt),
        pending_advance_after_submit_at: toIso(snapshot.pendingAdvanceAfterSubmitTimer),
        idempotency_keys: snapshot.idempotencyKeys.slice(-250)
      },
      { onConflict: "room_id" }
    );
    if (sessErr) throw new Error(`Supabase game_sessions upsert failed: ${sessErr.message}`);
    if (snapshot.roles.length > 0) {
      const roleRows = snapshot.roles.map((r) => {
        const targetIds = r.executionerTargetIds && r.executionerTargetIds.length > 0 ? r.executionerTargetIds : r.executionerTargetId ? [r.executionerTargetId] : [];
        const completedIds = r.executionerCompletedTargetIds ?? [];
        const primaryTarget = r.executionerTargetId ?? targetIds[0] ?? null;
        return {
          session_id: snapshot.sessionId,
          player_id: r.playerId,
          role_id: r.roleId,
          faction: ROLE_REGISTRY[r.roleId].faction,
          instinct_card_id: r.instinctCardId ?? null,
          instinct_card_used: r.instinctCardUsed,
          executioner_target_id: primaryTarget,
          executioner_target_ids: targetIds,
          executioner_eliminated_target_ids: completedIds,
          executioner_quota: r.executionerQuota ?? null,
          uses_remaining: r.usesRemaining ?? null,
          last_protected_target_id: r.lastProtectedTargetId ?? null,
          last_used_night: r.lastUsedNight ?? null,
          promoted_to_assassin: Boolean(r.promotedToAssassin)
        };
      });
      const { error: roleErr } = await this.client.from("player_roles").upsert(roleRows, { onConflict: "session_id,player_id" });
      if (roleErr) {
        if (roleErr.message.includes("executioner_eliminated_target_ids") || roleErr.message.includes("executioner_target_ids") || roleErr.message.includes("executioner_quota") || roleErr.message.includes("schema cache")) {
          console.warn("[Persistence] player_roles upsert encountered missing executioner columns; retrying with legacy schema subset:", roleErr.message);
          const legacyRoleRows = snapshot.roles.map((r) => ({
            session_id: snapshot.sessionId,
            player_id: r.playerId,
            role_id: r.roleId,
            faction: ROLE_REGISTRY[r.roleId].faction,
            instinct_card_id: r.instinctCardId ?? null,
            instinct_card_used: r.instinctCardUsed,
            executioner_target_id: r.executionerTargetId ?? r.executionerTargetIds?.[0] ?? null,
            uses_remaining: r.usesRemaining ?? null,
            last_protected_target_id: r.lastProtectedTargetId ?? null,
            last_used_night: r.lastUsedNight ?? null,
            promoted_to_assassin: Boolean(r.promotedToAssassin)
          }));
          const { error: legacyRoleErr } = await this.client.from("player_roles").upsert(legacyRoleRows, { onConflict: "session_id,player_id" });
          if (legacyRoleErr) {
            throw new Error(`Supabase player_roles upsert failed: ${legacyRoleErr.message}`);
          }
        } else {
          throw new Error(`Supabase player_roles upsert failed: ${roleErr.message}`);
        }
      }
    }
    if (snapshot.phase === "LOBBY") {
      await Promise.all([
        this.client.from("player_roles").delete().eq("session_id", snapshot.sessionId),
        this.client.from("player_actions").delete().eq("session_id", snapshot.sessionId),
        this.client.from("player_effects").delete().eq("session_id", snapshot.sessionId),
        this.client.from("votes").delete().eq("session_id", snapshot.sessionId)
      ]);
    }
    if (snapshot.phase === "NIGHT_ACTIONS") {
      for (const q of snapshot.nightQueue) {
        if (!q.skipped) continue;
        const { error: skipDelErr } = await this.client.from("player_actions").delete().eq("session_id", snapshot.sessionId).eq("night_number", snapshot.dayNumber).eq("actor_id", q.actorId).eq("action_type", q.actionType);
        if (skipDelErr) {
          throw new Error(`Supabase player_actions skip cleanup failed: ${skipDelErr.message}`);
        }
      }
    }
    if (snapshot.nightActions.length > 0) {
      const actionRows = snapshot.nightActions.map((a) => ({
        id: stableUuid(a.id),
        session_id: snapshot.sessionId,
        night_number: a.nightNumber,
        actor_id: a.actorId,
        action_type: a.actionType,
        role_id: a.roleId ?? null,
        instinct_card_id: a.instinctCardId ?? null,
        target_id: a.targetId && isUuid(a.targetId) ? a.targetId : null,
        message: a.message ?? null,
        submitted_at: toIso(a.submittedAt)
      }));
      const { error: actErr } = await this.client.from("player_actions").upsert(actionRows, { onConflict: "session_id,night_number,actor_id,action_type" });
      if (actErr) throw new Error(`Supabase player_actions upsert failed: ${actErr.message}`);
    }
    const { error: effDelErr } = await this.client.from("player_effects").delete().eq("session_id", snapshot.sessionId).eq("night_number", snapshot.dayNumber).eq("effect_type", "silenced");
    if (effDelErr) throw new Error(`Supabase player_effects delete failed: ${effDelErr.message}`);
    if (snapshot.nightSilenceIds.length > 0) {
      const effectRows = snapshot.nightSilenceIds.map((playerId) => ({
        session_id: snapshot.sessionId,
        night_number: snapshot.dayNumber,
        player_id: playerId,
        effect_type: "silenced",
        metadata: {}
      }));
      const { error: effErr } = await this.client.from("player_effects").insert(effectRows);
      if (effErr) throw new Error(`Supabase player_effects insert failed: ${effErr.message}`);
    }
    if (snapshot.phase === "EXECUTION" && snapshot.lastVoteSummary) {
      const purgeDay = snapshot.lastVoteSummary.dayNumber ?? snapshot.dayNumber;
      const { error: votePurgeErr } = await this.client.from("votes").delete().eq("session_id", snapshot.sessionId).eq("day_number", purgeDay);
      if (votePurgeErr) {
        throw new Error(`Supabase votes purge failed: ${votePurgeErr.message}`);
      }
    } else if (snapshot.votes.length > 0) {
      const voteRows = snapshot.votes.map((v) => ({
        session_id: snapshot.sessionId,
        day_number: snapshot.dayNumber,
        voter_id: v.voterId,
        target_id: v.targetId,
        weight: v.weight
      }));
      const { error: voteErr } = await this.client.from("votes").upsert(voteRows, { onConflict: "session_id,day_number,voter_id" });
      if (voteErr) throw new Error(`Supabase votes upsert failed: ${voteErr.message}`);
    }
    if (snapshot.narratorHistory.length > 0) {
      const narRows = snapshot.narratorHistory.map((ev) => ({
        session_id: snapshot.sessionId,
        event_uid: ev.id,
        day_number: ev.dayNumber,
        phase: ev.phase,
        event_type: ev.type,
        title: ev.title,
        lines: ev.lines,
        scene: ev.scene,
        created_at: toIso(ev.timestamp)
      }));
      const { error: narErr } = await this.client.from("game_events").upsert(narRows, { onConflict: "session_id,event_uid" });
      if (narErr) throw new Error(`Supabase game_events upsert failed: ${narErr.message}`);
    }
    if (snapshot.privateEvents.length > 0) {
      const privRows = snapshot.privateEvents.map(({ playerId, event }) => ({
        session_id: snapshot.sessionId,
        event_uid: event.id,
        recipient_player_id: playerId,
        night_number: event.nightNumber,
        event_type: event.type,
        title: event.title,
        message: event.message,
        created_at: toIso(event.timestamp)
      }));
      const { error: privErr } = await this.client.from("private_events").upsert(privRows, { onConflict: "session_id,event_uid" });
      if (privErr) throw new Error(`Supabase private_events upsert failed: ${privErr.message}`);
    }
    const allChat = [
      ...snapshot.chat.lobby,
      ...snapshot.chat.public,
      ...snapshot.chat.imposter,
      ...snapshot.chat.ghost
    ];
    if (allChat.length > 0) {
      const chatRows = allChat.map((m) => ({
        room_id: snapshot.id,
        message_uid: m.id,
        channel: m.channel,
        sender_id: m.senderId && isUuid(m.senderId) ? m.senderId : null,
        sender_name: m.senderName.slice(0, 24),
        sender_avatar: m.senderAvatar,
        body: m.body.slice(0, 400),
        is_system: Boolean(m.isSystem),
        created_at: toIso(m.timestamp)
      }));
      const { error: chatErr } = await this.client.from("chat_messages").upsert(chatRows, { onConflict: "room_id,message_uid" });
      if (chatErr) throw new Error(`Supabase chat_messages upsert failed: ${chatErr.message}`);
    }
    if (snapshot.phase === "GAME_OVER" && snapshot.victory && !snapshot.isQaBotMatch) {
      const { error: mhErr } = await this.client.from("match_history").upsert(
        {
          session_id: snapshot.sessionId,
          room_code: snapshot.code,
          player_count: snapshot.players.length,
          total_days: snapshot.victory.totalDays,
          winning_faction: snapshot.victory.winningFaction,
          reason: snapshot.victory.reason,
          victory_summary: snapshot.victory,
          ended_at: toIso(snapshot.victory.endedAt)
        },
        { onConflict: "session_id", ignoreDuplicates: true }
      );
      if (mhErr) throw new Error(`Supabase match_history upsert failed: ${mhErr.message}`);
    }
  }
  async loadActiveRoomSnapshots() {
    const { data: roomRows, error: roomErr } = await this.client.from("rooms").select("*").neq("status", "GAME_OVER").order("created_at", { ascending: false }).limit(100);
    if (roomErr) throw new Error(`Supabase recovery failed reading rooms: ${roomErr.message}`);
    if (!roomRows || roomRows.length === 0) return [];
    const snapshots = [];
    for (const r of roomRows) {
      const [
        playersRes,
        dispRes,
        sessionRes,
        chatRes
      ] = await Promise.all([
        this.client.from("room_players").select("*").eq("room_id", r.id).order("seat_index", { ascending: true }),
        this.client.from("room_display_tokens").select("token_hash").eq("room_id", r.id),
        this.client.from("game_sessions").select("*").eq("room_id", r.id).maybeSingle(),
        this.client.from("chat_messages").select("*").eq("room_id", r.id).order("created_at", { ascending: true }).limit(400)
      ]);
      if (playersRes.error) throw new Error(`Supabase recovery failed reading room_players for ${r.code}: ${playersRes.error.message}`);
      if (dispRes.error) throw new Error(`Supabase recovery failed reading room_display_tokens for ${r.code}: ${dispRes.error.message}`);
      if (sessionRes.error) throw new Error(`Supabase recovery failed reading game_sessions for ${r.code}: ${sessionRes.error.message}`);
      if (chatRes.error) throw new Error(`Supabase recovery failed reading chat_messages for ${r.code}: ${chatRes.error.message}`);
      const sess = sessionRes.data;
      if (!sess) continue;
      const [rolesRes, actionsRes, effectsRes, votesRes, eventsRes, privRes] = await Promise.all([
        this.client.from("player_roles").select("*").eq("session_id", sess.id),
        this.client.from("player_actions").select("*").eq("session_id", sess.id).eq("night_number", sess.day_number),
        this.client.from("player_effects").select("*").eq("session_id", sess.id).eq("night_number", sess.day_number).eq("effect_type", "silenced"),
        this.client.from("votes").select("*").eq("session_id", sess.id).eq("day_number", sess.day_number),
        this.client.from("game_events").select("*").eq("session_id", sess.id).order("created_at", { ascending: true }).limit(40),
        this.client.from("private_events").select("*").eq("session_id", sess.id).order("created_at", { ascending: true }).limit(200)
      ]);
      if (rolesRes.error) throw new Error(`Supabase recovery failed reading player_roles for ${r.code}: ${rolesRes.error.message}`);
      if (actionsRes.error) throw new Error(`Supabase recovery failed reading player_actions for ${r.code}: ${actionsRes.error.message}`);
      if (effectsRes.error) throw new Error(`Supabase recovery failed reading player_effects for ${r.code}: ${effectsRes.error.message}`);
      if (votesRes.error) throw new Error(`Supabase recovery failed reading votes for ${r.code}: ${votesRes.error.message}`);
      if (eventsRes.error) throw new Error(`Supabase recovery failed reading game_events for ${r.code}: ${eventsRes.error.message}`);
      if (privRes.error) throw new Error(`Supabase recovery failed reading private_events for ${r.code}: ${privRes.error.message}`);
      const rawSettings = r.settings && typeof r.settings === "object" ? r.settings : {};
      const rawQaBots = rawSettings.qa_bots && typeof rawSettings.qa_bots === "object" ? rawSettings.qa_bots : {};
      const botLanguage = normalizeBotLanguage(rawSettings.qa_bot_language);
      const isQaBotMatch = Boolean(rawSettings.qa_bot_match);
      const rawGhostState = rawSettings._ghost_realm_state && typeof rawSettings._ghost_realm_state === "object" ? rawSettings._ghost_realm_state : null;
      const ghostRealmState = rawGhostState && typeof rawGhostState.matchId === "string" && Array.isArray(rawGhostState.ghostPlayerIds) ? {
        matchId: rawGhostState.matchId,
        ghostPlayerIds: rawGhostState.ghostPlayerIds.filter((id) => typeof id === "string" && id.trim().length > 0)
      } : void 0;
      const rawGhostEvidence = rawSettings._ghost_evidence_state && typeof rawSettings._ghost_evidence_state === "object" ? rawSettings._ghost_evidence_state : void 0;
      const cleanSettings = { ...rawSettings };
      delete cleanSettings.qa_bots;
      delete cleanSettings.qa_bot_match;
      delete cleanSettings.qa_bot_language;
      delete cleanSettings._ghost_realm_state;
      delete cleanSettings._ghost_evidence_state;
      cleanSettings.gameMode = normalizeGameMode(rawSettings.gameMode);
      const seenPlayerIds = /* @__PURE__ */ new Set();
      const players = [];
      for (const p of playersRes.data ?? []) {
        const pid = String(p.id);
        if (seenPlayerIds.has(pid)) continue;
        seenPlayerIds.add(pid);
        const botMeta = Object.prototype.hasOwnProperty.call(rawQaBots, pid) ? rawQaBots[pid] : void 0;
        const isBot = Boolean(botMeta);
        const botSeed = typeof botMeta?.seed === "number" ? botMeta.seed : void 0;
        const botRngState = typeof botMeta?.rngState === "number" ? botMeta.rngState : botSeed;
        const botProfile = botMeta?.profile === "defensive" || botMeta?.profile === "aggressive" || botMeta?.profile === "random" ? botMeta.profile : isBot ? "random" : void 0;
        const botDifficulty = isBot ? isValidBotDifficulty(botMeta?.difficulty) ? botMeta.difficulty : "NORMAL" : void 0;
        const botPersonality = isBot ? isValidBotPersonality(botMeta?.personality) ? botMeta.personality : defaultPersonalityForProfile(botProfile ?? "random") : void 0;
        players.push({
          id: pid,
          name: String(p.display_name),
          avatar: String(p.avatar),
          tokenHash: String(p.session_token_hash),
          isHost: isBot ? false : Boolean(p.is_host),
          isReady: isBot ? true : Boolean(p.is_ready),
          isAlive: Boolean(p.is_alive),
          isConnected: isBot,
          // Bots have no WebSocket; human players wait for WS re-attach
          seatIndex: Number(p.seat_index),
          joinedAt: toMs(p.joined_at) ?? Date.now(),
          lastSeenAt: toMs(p.last_seen_at) ?? Date.now(),
          revealedRole: p.revealed_role ? String(p.revealed_role) : void 0,
          revealedFaction: p.revealed_faction ? String(p.revealed_faction) : void 0,
          eliminationReason: p.elimination_reason ?? void 0,
          eliminatedDay: typeof p.eliminated_day === "number" ? p.eliminated_day : void 0,
          ...isBot ? { isBot: true, botProfile, botDifficulty, botPersonality, botSeed, botRngState } : {}
        });
      }
      const narratorHistory = (eventsRes.data ?? []).map((ev) => ({
        id: String(ev.event_uid || ev.id),
        type: String(ev.event_type),
        title: String(ev.title),
        lines: Array.isArray(ev.lines) ? ev.lines.map(String) : [],
        scene: String(ev.scene || "manor_night"),
        timestamp: toMs(ev.created_at) ?? Date.now(),
        dayNumber: Number(ev.day_number),
        phase: String(ev.phase)
      }));
      const latestNarrator = narratorHistory[narratorHistory.length - 1] ?? {
        id: `recovered-${sess.id}`,
        type: "system",
        title: "After Hours",
        lines: ["The session has been restored."],
        scene: "manor_night",
        timestamp: Date.now(),
        dayNumber: Number(sess.day_number),
        phase: String(sess.phase)
      };
      const chat = {
        lobby: [],
        public: [],
        imposter: [],
        ghost: []
      };
      for (const m of chatRes.data ?? []) {
        const ch = String(m.channel);
        if (!(ch in chat)) continue;
        chat[ch].push({
          id: String(m.message_uid || m.id),
          channel: ch,
          senderId: m.sender_id ? String(m.sender_id) : "system",
          senderName: String(m.sender_name),
          senderAvatar: String(m.sender_avatar || "seal"),
          body: String(m.body),
          timestamp: toMs(m.created_at) ?? Date.now(),
          isSystem: Boolean(m.is_system)
        });
      }
      const privateEvents = (privRes.data ?? []).map((ev) => ({
        playerId: String(ev.recipient_player_id),
        event: {
          id: String(ev.event_uid || ev.id),
          type: String(ev.event_type),
          title: String(ev.title),
          message: String(ev.message),
          nightNumber: Number(ev.night_number),
          timestamp: toMs(ev.created_at) ?? Date.now()
        }
      }));
      snapshots.push({
        id: String(r.id),
        sessionId: String(sess.id),
        code: String(r.code),
        createdAt: toMs(r.created_at) ?? Date.now(),
        phase: String(sess.phase),
        dayNumber: Number(sess.day_number),
        revision: Number(sess.revision),
        recoveryLockVersion: Number(sess.recovery_lock_version ?? 0),
        phaseStartedAt: toMs(sess.phase_started_at) ?? Date.now(),
        phaseDeadlineAt: toMs(sess.phase_deadline_at),
        cameFromMorning: Boolean(sess.came_from_morning),
        settings: cleanSettings,
        isQaBotMatch,
        botLanguage,
        players,
        displayTokenHashes: (dispRes.data ?? []).map((d) => String(d.token_hash)),
        roles: (rolesRes.data ?? []).map((role) => {
          const targetIds = Array.isArray(role.executioner_target_ids) ? role.executioner_target_ids.map(String) : role.executioner_target_id ? [String(role.executioner_target_id)] : void 0;
          const completedIds = Array.isArray(role.executioner_eliminated_target_ids) ? role.executioner_eliminated_target_ids.map(String) : void 0;
          return {
            playerId: String(role.player_id),
            roleId: String(role.role_id),
            instinctCardId: role.instinct_card_id ?? void 0,
            instinctCardUsed: Boolean(role.instinct_card_used),
            executionerTargetId: role.executioner_target_id ? String(role.executioner_target_id) : targetIds?.[0],
            executionerTargetIds: targetIds,
            executionerCompletedTargetIds: completedIds,
            executionerQuota: typeof role.executioner_quota === "number" ? role.executioner_quota : void 0,
            usesRemaining: typeof role.uses_remaining === "number" ? role.uses_remaining : void 0,
            lastProtectedTargetId: role.last_protected_target_id ? String(role.last_protected_target_id) : void 0,
            lastUsedNight: typeof role.last_used_night === "number" ? role.last_used_night : void 0,
            promotedToAssassin: Boolean(role.promoted_to_assassin)
          };
        }),
        pause: {
          isPaused: Boolean(sess.is_paused),
          pausedByPlayerId: sess.paused_by_player_id ? String(sess.paused_by_player_id) : null,
          pausedByName: sess.paused_by_player_id ? players.find((p) => p.id === String(sess.paused_by_player_id))?.name ?? "Guest" : null,
          pausedAt: toMs(sess.paused_at),
          pausedFromPhase: sess.paused_from_phase ? String(sess.paused_from_phase) : null,
          pausedRemainingMs: typeof sess.paused_remaining_ms === "number" ? sess.paused_remaining_ms : null,
          pausedNightRemainingMs: typeof sess.paused_night_remaining_ms === "number" ? sess.paused_night_remaining_ms : null,
          pauseVersion: Number(sess.pause_version ?? 0)
        },
        narrator: latestNarrator,
        narratorHistory,
        privateEvents,
        nightQueue: Array.isArray(sess.night_queue) ? sess.night_queue : [],
        nightQueueIndex: Number(sess.current_night_action_index ?? 0),
        nightStepDeadlineAt: toMs(sess.night_step_deadline_at),
        nightActions: (actionsRes.data ?? []).map((a) => ({
          id: String(a.id),
          nightNumber: Number(a.night_number),
          actorId: String(a.actor_id),
          actionType: String(a.action_type),
          roleId: a.role_id ? String(a.role_id) : void 0,
          instinctCardId: a.instinct_card_id ? String(a.instinct_card_id) : void 0,
          targetId: a.target_id ? String(a.target_id) : null,
          message: a.message ? String(a.message) : void 0,
          submittedAt: toMs(a.submitted_at) ?? Date.now()
        })),
        nightPulseCounter: Number(sess.night_pulse_counter ?? 0),
        nightSilenceIds: (effectsRes.data ?? []).map((e) => String(e.player_id)),
        lastNightSummaryClue: String(sess.last_night_summary_clue || "The gathering has only just begun."),
        votes: (votesRes.data ?? []).map((v) => ({
          voterId: String(v.voter_id),
          targetId: v.target_id ? String(v.target_id) : null,
          weight: Number(v.weight ?? 1)
        })),
        lastVoteSummary: sess.last_vote_summary ?? void 0,
        independentWinners: Array.isArray(sess.independent_winners) ? sess.independent_winners : [],
        victory: sess.victory_summary ?? null,
        chat,
        idempotencyKeys: Array.isArray(sess.idempotency_keys) ? sess.idempotency_keys.map(String) : [],
        hostDisconnectedAt: toMs(sess.host_disconnected_at),
        pendingAdvanceAfterSubmitTimer: toMs(sess.pending_advance_after_submit_at),
        ...ghostRealmState ? { ghostRealmState } : {},
        ...rawGhostEvidence ? { ghostEvidenceState: rawGhostEvidence } : {}
      });
    }
    return snapshots;
  }
  async deleteRoom(roomId) {
    const { error } = await this.client.from("rooms").delete().eq("id", roomId);
    if (error) throw new Error(`Supabase delete room failed: ${error.message}`);
  }
  async verifyAuthToken(accessToken) {
    if (!accessToken || accessToken.length < 20) return null;
    const { data, error } = await this.client.auth.getUser(accessToken);
    if (error || !data?.user) return null;
    return { id: data.user.id, email: data.user.email };
  }
  async deleteLobbyPlayer(roomId, playerId) {
    const { error } = await this.client.from("room_players").delete().eq("room_id", roomId).eq("id", playerId);
    if (error) throw new Error(`Supabase lobby player delete failed: ${error.message}`);
  }
  async loadCompletedMatchByPlayerSession(roomCode, tokenHash) {
    const normalized = roomCode.trim().toUpperCase();
    const { data: roomRow, error: roomErr } = await this.client.from("rooms").select("id, code, status, settings").eq("code", normalized).maybeSingle();
    if (roomErr) throw new Error(`Supabase rooms lookup failed: ${roomErr.message}`);
    if (!roomRow) return { status: "not_found" };
    const rawSettings = roomRow.settings && typeof roomRow.settings === "object" ? roomRow.settings : {};
    if (rawSettings.qa_bot_match === true) {
      return { status: "qa_bot_forbidden" };
    }
    const { data: playerRow, error: playerErr } = await this.client.from("room_players").select("id").eq("room_id", roomRow.id).eq("session_token_hash", tokenHash).maybeSingle();
    if (playerErr) throw new Error(`Supabase room_players lookup failed: ${playerErr.message}`);
    if (!playerRow) return { status: "not_found" };
    const qaBots = rawSettings.qa_bots && typeof rawSettings.qa_bots === "object" ? rawSettings.qa_bots : {};
    if (Object.prototype.hasOwnProperty.call(qaBots, String(playerRow.id))) {
      return { status: "not_found" };
    }
    const { data: sessionRow, error: sessErr } = await this.client.from("game_sessions").select("id, phase").eq("room_id", roomRow.id).maybeSingle();
    if (sessErr) throw new Error(`Supabase game_sessions lookup failed: ${sessErr.message}`);
    if (!sessionRow) return { status: "not_found" };
    if (String(sessionRow.phase) !== "GAME_OVER") {
      return { status: "in_progress" };
    }
    const { data: matchRow, error: mhErr } = await this.client.from("match_history").select("room_code, player_count, total_days, winning_faction, reason, victory_summary").eq("session_id", sessionRow.id).maybeSingle();
    if (mhErr) throw new Error(`Supabase match_history lookup failed: ${mhErr.message}`);
    if (!matchRow || !matchRow.victory_summary) return { status: "not_found" };
    const victory = matchRow.victory_summary;
    const entry = Array.isArray(victory.fullRoster) ? victory.fullRoster.find((r) => r.playerId === String(playerRow.id)) : void 0;
    if (!entry) return { status: "not_found" };
    return {
      status: "completed",
      match: {
        sessionId: String(sessionRow.id),
        roomCode: String(matchRow.room_code),
        playerId: String(playerRow.id),
        playerCount: Number(matchRow.player_count),
        totalDays: Number(matchRow.total_days),
        winningFaction: String(matchRow.winning_faction),
        myRoleId: entry.roleId,
        myRoleName: entry.roleName,
        myFaction: entry.faction,
        didWin: Boolean(entry.won),
        reason: String(matchRow.reason)
      }
    };
  }
  async saveMatchArchiveAndStats(userId, input) {
    if (!input.sessionId || !input.playerId) {
      throw new Error("Verified sessionId and playerId are required to archive a match.");
    }
    const { data, error } = await this.client.rpc("archive_verified_match_and_update_stats", {
      p_owner_id: userId,
      p_session_id: input.sessionId,
      p_player_id: input.playerId,
      p_display_name: input.displayName,
      p_preferred_avatar: input.preferredAvatar
    });
    if (error) throw new Error(`Supabase archive RPC failed: ${error.message}`);
    const payload = data ?? {};
    return {
      archived: Boolean(payload.archived),
      id: payload.id,
      conflict: payload.conflict === "seat_already_archived" ? "seat_already_archived" : void 0
    };
  }
  async loadUserArchive(userId) {
    const [profileRes, statsRes, matchesRes] = await Promise.all([
      this.client.from("profiles").select("display_name, preferred_avatar").eq("id", userId).maybeSingle(),
      this.client.from("player_stats").select("*").eq("user_id", userId).maybeSingle(),
      this.client.from("match_archives").select("*").eq("owner_id", userId).order("played_at", { ascending: false }).limit(30)
    ]);
    if (profileRes.error) throw new Error(`Supabase profiles read failed: ${profileRes.error.message}`);
    if (statsRes.error) throw new Error(`Supabase player_stats read failed: ${statsRes.error.message}`);
    if (matchesRes.error) throw new Error(`Supabase match_archives read failed: ${matchesRes.error.message}`);
    const rawCounts = statsRes.data?.role_counts ?? {};
    const stats = statsRes.data ? {
      matchesPlayed: Number(statsRes.data.matches_played ?? 0),
      wins: Number(statsRes.data.wins ?? 0),
      crewWins: Number(statsRes.data.crew_wins ?? 0),
      imposterWins: Number(statsRes.data.imposter_wins ?? 0),
      independentWins: Number(statsRes.data.independent_wins ?? 0),
      totalDaysSurvived: Number(statsRes.data.total_days_survived ?? 0),
      roleCounts: rawCounts,
      favoriteRole: computeFavoriteRole(rawCounts)
    } : emptyStats();
    return {
      profile: profileRes.data ? {
        displayName: String(profileRes.data.display_name),
        preferredAvatar: String(profileRes.data.preferred_avatar)
      } : null,
      stats,
      matches: (matchesRes.data ?? []).map((m) => ({
        id: String(m.id),
        roomCode: String(m.room_code),
        playedAt: toMs(m.played_at) ?? Date.now(),
        playerCount: Number(m.player_count),
        totalDays: Number(m.total_days),
        winningFaction: String(m.winning_faction),
        myRoleId: m.my_role_id ? String(m.my_role_id) : void 0,
        myRoleName: String(m.my_role_name),
        myFaction: String(m.my_faction),
        didWin: Boolean(m.did_win),
        reason: String(m.reason)
      }))
    };
  }
  async deleteArchivedMatch(userId, matchId) {
    if (!isUuid(matchId)) return { deleted: false, reason: "not_found" };
    const { data, error } = await this.client.rpc("delete_archived_match_and_update_stats", {
      p_owner_id: userId,
      p_match_id: matchId
    });
    if (error) throw new Error(`Supabase archive delete RPC failed: ${error.message}`);
    const payload = data ?? {};
    if (payload.deleted) {
      return { deleted: true };
    }
    return {
      deleted: false,
      reason: payload.reason === "forbidden" ? "forbidden" : "not_found"
    };
  }
};

// server/persistence/inMemoryStore.ts
import crypto3 from "node:crypto";
function clone(value) {
  return JSON.parse(JSON.stringify(value));
}
function safeTokenHashEqual(aHex, bHex) {
  const aBuf = Buffer.from(aHex, "hex");
  const bBuf = Buffer.from(bHex, "hex");
  if (aBuf.length === 0 || aBuf.length !== bBuf.length) return false;
  return crypto3.timingSafeEqual(aBuf, bBuf);
}
var InMemoryPersistenceStore = class {
  constructor() {
    this.mode = "memory";
    this.rooms = /* @__PURE__ */ new Map();
    this.profiles = /* @__PURE__ */ new Map();
    this.archives = /* @__PURE__ */ new Map();
    this.stats = /* @__PURE__ */ new Map();
    this.archiveKeys = /* @__PURE__ */ new Set();
    this.archiveSessionOwners = /* @__PURE__ */ new Map();
    this.archiveMeta = /* @__PURE__ */ new Map();
    this.failNextDelete = false;
  }
  /** Test hook to simulate a transactional DB failure during archive deletion */
  setFailNextDeleteForTest(shouldFail) {
    this.failNextDelete = shouldFail;
  }
  async saveRoomSnapshot(snapshot) {
    const persisted = clone(snapshot);
    if (persisted.phase === "EXECUTION" && persisted.lastVoteSummary) {
      persisted.votes = [];
    }
    this.rooms.set(snapshot.id, persisted);
  }
  async loadActiveRoomSnapshots() {
    const out = [];
    for (const snap of this.rooms.values()) {
      if (snap.phase !== "GAME_OVER") {
        out.push(clone(snap));
      }
    }
    return out;
  }
  async deleteRoom(roomId) {
    this.rooms.delete(roomId);
  }
  async deleteLobbyPlayer(roomId, playerId) {
    const snap = this.rooms.get(roomId);
    if (!snap || snap.phase !== "LOBBY") return;
    snap.players = snap.players.filter((p) => p.id !== playerId);
  }
  async verifyAuthToken(_accessToken) {
    return null;
  }
  async loadCompletedMatchByPlayerSession(roomCode, tokenHash) {
    const normalized = roomCode.trim().toUpperCase();
    for (const snap of this.rooms.values()) {
      if (snap.code.toUpperCase() !== normalized) continue;
      if (snap.isQaBotMatch) return { status: "qa_bot_forbidden" };
      const player = snap.players.find((p) => safeTokenHashEqual(p.tokenHash, tokenHash));
      if (!player) return { status: "not_found" };
      if (player.isBot) return { status: "not_found" };
      if (snap.phase !== "GAME_OVER" || !snap.victory) {
        return { status: "in_progress" };
      }
      const entry = snap.victory.fullRoster.find((r) => r.playerId === player.id);
      if (!entry) return { status: "not_found" };
      return {
        status: "completed",
        match: {
          sessionId: snap.sessionId,
          roomCode: snap.code,
          playerId: player.id,
          playerCount: snap.players.length,
          totalDays: snap.victory.totalDays,
          winningFaction: snap.victory.winningFaction,
          myRoleId: entry.roleId,
          myRoleName: entry.roleName,
          myFaction: entry.faction,
          didWin: entry.won,
          reason: snap.victory.reason
        }
      };
    }
    return { status: "not_found" };
  }
  async saveMatchArchiveAndStats(userId, input) {
    if (input.sessionId && input.playerId) {
      const seatKey = `${input.sessionId}:${input.playerId}`;
      const existingOwner = this.archiveSessionOwners.get(seatKey);
      if (existingOwner) {
        if (existingOwner === userId) {
          return { archived: false };
        }
        return { archived: false, conflict: "seat_already_archived" };
      }
      const ownerSessionKey = `session:${userId}:${input.sessionId}`;
      if (this.archiveKeys.has(ownerSessionKey)) {
        return { archived: false };
      }
      this.archiveSessionOwners.set(seatKey, userId);
      this.archiveKeys.add(ownerSessionKey);
    }
    const dedupeKey = `${userId}:${input.roomCode.toUpperCase()}:${input.totalDays}:${input.winningFaction}`;
    if (this.archiveKeys.has(dedupeKey)) {
      return { archived: false };
    }
    this.archiveKeys.add(dedupeKey);
    this.profiles.set(userId, {
      displayName: input.displayName.trim().slice(0, 24) || "Guest",
      preferredAvatar: input.preferredAvatar
    });
    const id = crypto3.randomUUID();
    this.archiveMeta.set(id, {
      ownerId: userId,
      dedupeKey,
      ownerSessionKey: input.sessionId ? `session:${userId}:${input.sessionId}` : void 0,
      seatKey: input.sessionId && input.playerId ? `${input.sessionId}:${input.playerId}` : void 0
    });
    const list = this.archives.get(userId) ?? [];
    list.unshift({
      id,
      roomCode: input.roomCode.toUpperCase(),
      playedAt: Date.now(),
      playerCount: input.playerCount,
      totalDays: input.totalDays,
      winningFaction: input.winningFaction,
      myRoleId: input.myRoleId,
      myRoleName: input.myRoleName,
      myFaction: input.myFaction,
      didWin: input.didWin,
      reason: input.reason
    });
    this.archives.set(userId, list);
    const current = this.stats.get(userId) ?? emptyStats();
    current.matchesPlayed += 1;
    if (input.didWin) {
      current.wins += 1;
      if (input.myFaction === "crew") current.crewWins += 1;
      if (input.myFaction === "imposter") current.imposterWins += 1;
      if (input.myFaction === "independent") current.independentWins += 1;
    }
    current.totalDaysSurvived += Math.max(0, input.totalDays);
    const roleKey = input.myRoleId?.trim() || input.myRoleName.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "") || "unknown_role";
    current.roleCounts[roleKey] = (current.roleCounts[roleKey] ?? 0) + 1;
    current.favoriteRole = computeFavoriteRole(current.roleCounts);
    this.stats.set(userId, current);
    return { archived: true, id };
  }
  async loadUserArchive(userId) {
    return {
      profile: this.profiles.get(userId) ?? null,
      stats: clone(this.stats.get(userId) ?? emptyStats()),
      matches: clone(this.archives.get(userId) ?? [])
    };
  }
  async deleteArchivedMatch(userId, matchId) {
    const list = this.archives.get(userId) ?? [];
    const idx = list.findIndex((m) => m.id === matchId);
    if (idx === -1) {
      const meta2 = this.archiveMeta.get(matchId);
      if (meta2 && meta2.ownerId !== userId) {
        return { deleted: false, reason: "forbidden" };
      }
      return { deleted: false, reason: "not_found" };
    }
    const prevList = clone(list);
    const prevStats = clone(this.stats.get(userId) ?? emptyStats());
    const meta = this.archiveMeta.get(matchId);
    const removed = list[idx];
    try {
      if (this.failNextDelete) {
        this.failNextDelete = false;
        throw new Error("Simulated archive deletion failure");
      }
      const nextList = list.filter((m) => m.id !== matchId);
      this.archives.set(userId, nextList);
      if (meta) {
        this.archiveKeys.delete(meta.dedupeKey);
        if (meta.ownerSessionKey) this.archiveKeys.delete(meta.ownerSessionKey);
        if (meta.seatKey) this.archiveSessionOwners.delete(meta.seatKey);
        this.archiveMeta.delete(matchId);
      }
      const nextStats = clone(prevStats);
      nextStats.matchesPlayed = Math.max(0, nextStats.matchesPlayed - 1);
      if (removed.didWin) {
        nextStats.wins = Math.max(0, nextStats.wins - 1);
        if (removed.myFaction === "crew") nextStats.crewWins = Math.max(0, nextStats.crewWins - 1);
        if (removed.myFaction === "imposter") {
          nextStats.imposterWins = Math.max(0, nextStats.imposterWins - 1);
        }
        if (removed.myFaction === "independent") {
          nextStats.independentWins = Math.max(0, nextStats.independentWins - 1);
        }
      }
      nextStats.totalDaysSurvived = Math.max(
        0,
        nextStats.totalDaysSurvived - Math.max(0, removed.totalDays)
      );
      const roleKey = removed.myRoleId?.trim() || removed.myRoleName.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "") || "unknown_role";
      const currentRoleCount = Number(nextStats.roleCounts[roleKey] ?? 0);
      if (currentRoleCount <= 1) {
        delete nextStats.roleCounts[roleKey];
      } else {
        nextStats.roleCounts[roleKey] = currentRoleCount - 1;
      }
      nextStats.favoriteRole = computeFavoriteRole(nextStats.roleCounts);
      this.stats.set(userId, nextStats);
      return { deleted: true };
    } catch (err) {
      this.archives.set(userId, prevList);
      this.stats.set(userId, prevStats);
      if (meta) {
        this.archiveKeys.add(meta.dedupeKey);
        if (meta.ownerSessionKey) this.archiveKeys.add(meta.ownerSessionKey);
        if (meta.seatKey) this.archiveSessionOwners.set(meta.seatKey, userId);
        this.archiveMeta.set(matchId, meta);
      }
      throw err;
    }
  }
};

// server.ts
var PORT = Number(process.env.PORT ?? 3e3);
var IS_PROD = process.env.NODE_ENV === "production";
var SESSION_COOKIE = "ah_session";
var ROOM_COOKIE = "ah_room";
var BOOT_TIME = Date.now();
var supabaseUrl = process.env.SUPABASE_URL?.trim();
var supabaseServerKey = process.env.SUPABASE_SECRET_KEY?.trim() || process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
var allowInMemoryInProd = process.env.ALLOW_IN_MEMORY_PERSISTENCE === "true";
if (IS_PROD && (!supabaseUrl || !supabaseServerKey) && !allowInMemoryInProd) {
  console.error(
    "[Startup] Refusing to start in production without SUPABASE_URL and SUPABASE_SECRET_KEY (or SUPABASE_SERVICE_ROLE_KEY). Set these server environment variables to enable SupabasePersistenceStore."
  );
  process.exit(1);
}
var persistence = supabaseUrl && supabaseServerKey ? new SupabasePersistenceStore(supabaseUrl, supabaseServerKey) : new InMemoryPersistenceStore();
var persistenceProvider = persistence.mode === "supabase" ? "SupabasePersistenceStore" : "InMemoryPersistenceStore";
var recoveryStatus = persistence.mode === "supabase" ? "ok" : "memory";
var manager = new AfterHoursGameManager(persistence);
var rateLimits = createDefaultRateLimitSuite();
var healthCheckSecret = process.env.HEALTH_CHECK_SECRET?.trim() || "";
var app = express();
app.set("trust proxy", 1);
app.use(express.json({ limit: "64kb" }));
var extraAllowedOrigins = new Set(
  (process.env.ALLOWED_ORIGINS ?? "").split(",").map((o) => o.trim().replace(/\/$/, "")).filter(Boolean)
);
function isOriginValueAllowed(rawOrigin, headers) {
  const normalized = rawOrigin.replace(/\/$/, "");
  if (extraAllowedOrigins.has(normalized)) return true;
  try {
    const originHost = new URL(rawOrigin).host;
    const expectedHost = headers["x-forwarded-host"]?.split(",")[0].trim() || headers.host;
    return originHost === expectedHost;
  } catch {
    return false;
  }
}
function isHeaderOriginAllowed(headers) {
  const origin = headers.origin;
  if (!origin) return true;
  return isOriginValueAllowed(origin, headers);
}
function isOriginAllowed(req) {
  return isHeaderOriginAllowed(req.headers);
}
function isCookieMutationOriginAllowed(req) {
  if (extractBearer(req)) return true;
  const origin = req.headers.origin;
  if (origin) {
    return isOriginValueAllowed(origin, req.headers);
  }
  const referer = req.headers.referer;
  if (referer) {
    try {
      const refOrigin = new URL(referer).origin;
      return isOriginValueAllowed(refOrigin, req.headers);
    } catch {
      return false;
    }
  }
  const cookies = parseCookies(req.headers.cookie);
  if (cookies[SESSION_COOKIE]) {
    return false;
  }
  return true;
}
function safeSecretEqual(provided, expected) {
  const a = Buffer.from(provided, "utf8");
  const b = Buffer.from(expected, "utf8");
  if (a.length === 0 || a.length !== b.length) return false;
  return crypto4.timingSafeEqual(a, b);
}
app.use((req, res, next) => {
  const origin = req.headers.origin;
  if (origin && extraAllowedOrigins.has(origin.replace(/\/$/, ""))) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Access-Control-Allow-Credentials", "true");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization, X-Player-Session");
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS");
    res.setHeader("Vary", "Origin");
  }
  if (req.method === "OPTIONS") {
    return res.status(204).end();
  }
  next();
});
var rlRoomCreate = createRateLimitMiddleware({
  limiter: rateLimits.roomCreate,
  keyFn: getClientIp,
  message: "Too many rooms created recently. Please wait a bit before creating another."
});
var rlRoomJoin = createRateLimitMiddleware({
  limiter: rateLimits.roomJoin,
  keyFn: getClientIp,
  message: "Too many join attempts. Please wait a moment and try again."
});
var rlRoomDisplay = createRateLimitMiddleware({
  limiter: rateLimits.roomDisplay,
  keyFn: getClientIp,
  message: "Too many display connection attempts. Please wait a moment and try again."
});
var rlRoomLeave = createRateLimitMiddleware({
  limiter: rateLimits.roomLeave,
  keyFn: getClientIp
});
var rlReconnect = createRateLimitMiddleware({
  limiter: rateLimits.reconnect,
  keyFn: getClientIp,
  message: "Too many reconnect attempts. Please wait a moment before retrying."
});
var rlGameState = createRateLimitMiddleware({
  limiter: rateLimits.gameState,
  keyFn: getClientIp
});
var rlArchive = createRateLimitMiddleware({
  limiter: rateLimits.archive,
  keyFn: getClientIp,
  message: "Too many archive requests. Please wait a moment and try again."
});
function checkSessionRateLimit(res, limiter, key, message) {
  const result = limiter.check(key);
  res.setHeader("X-RateLimit-Remaining", String(result.remaining));
  if (!result.allowed) {
    res.setHeader("Retry-After", String(result.retryAfterSec));
    res.status(429).json({ error: message, retryAfterSec: result.retryAfterSec });
    return false;
  }
  return true;
}
function parseCookies(cookieHeader) {
  const result = {};
  if (!cookieHeader) return result;
  for (const part of cookieHeader.split(";")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    try {
      result[key] = decodeURIComponent(val);
    } catch {
      result[key] = val;
    }
  }
  return result;
}
function setSessionCookies(req, res, token, roomCode) {
  const isHttps = req.secure || req.headers["x-forwarded-proto"] === "https";
  const attrs = [
    "HttpOnly",
    "Path=/",
    `Max-Age=${60 * 60 * 12}`,
    isHttps ? "SameSite=None" : "SameSite=Lax",
    ...isHttps ? ["Secure", "Partitioned"] : []
  ];
  res.setHeader("Set-Cookie", [
    `${SESSION_COOKIE}=${encodeURIComponent(token)}; ${attrs.join("; ")}`,
    `${ROOM_COOKIE}=${encodeURIComponent(roomCode)}; ${attrs.join("; ")}`
  ]);
}
function clearSessionCookies(req, res) {
  const isHttps = req.secure || req.headers["x-forwarded-proto"] === "https";
  const attrs = [
    "HttpOnly",
    "Path=/",
    "Max-Age=0",
    isHttps ? "SameSite=None" : "SameSite=Lax",
    ...isHttps ? ["Secure", "Partitioned"] : []
  ];
  res.setHeader("Set-Cookie", [
    `${SESSION_COOKIE}=; ${attrs.join("; ")}`,
    `${ROOM_COOKIE}=; ${attrs.join("; ")}`
  ]);
}
function extractBearer(req) {
  const authHeader = req.headers.authorization;
  return authHeader && authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : void 0;
}
function extractAuth(req, explicitRoomCode) {
  const cookies = parseCookies(req.headers.cookie);
  const bearerToken = extractBearer(req);
  const token = bearerToken || cookies[SESSION_COOKIE];
  const roomHint = explicitRoomCode || cookies[ROOM_COOKIE] || req.query.roomCode;
  return manager.authenticateToken(roomHint, token);
}
function requireAuth(req, res, roomCodeHint) {
  if (req.method !== "GET" && !isCookieMutationOriginAllowed(req)) {
    res.status(403).json({ error: "Cross-origin request rejected." });
    return null;
  }
  const session = extractAuth(req, roomCodeHint);
  if (!session) {
    res.status(401).json({ error: "Invalid or expired player session." });
    return null;
  }
  return session;
}
async function requireSupabaseUser(req, res) {
  if (!isOriginAllowed(req)) {
    res.status(403).json({ error: "Cross-origin request rejected." });
    return null;
  }
  const token = extractBearer(req);
  if (!token) {
    res.status(401).json({ error: "Sign in required to access your archive." });
    return null;
  }
  const user = await persistence.verifyAuthToken(token);
  if (!user) {
    res.status(401).json({ error: "Invalid or expired account session." });
    return null;
  }
  return user;
}
var AVATARS = [
  "lantern",
  "mask",
  "raven",
  "hourglass",
  "key",
  "quill",
  "mirror",
  "crown",
  "rose",
  "compass",
  "chalice",
  "candle",
  "moth",
  "dagger",
  "moon",
  "chess",
  "owl",
  "pocketwatch",
  "spectacles",
  "seal"
];
var createRoomSchema = z2.object({
  hostName: z2.string().trim().min(1).max(24),
  hostAvatar: z2.enum(AVATARS).default("lantern"),
  minPlayers: z2.number().int().min(6).max(20).optional(),
  maxPlayers: z2.number().int().min(6).max(20).optional(),
  gameMode: z2.enum(["2d", "3d"]).optional().default("2d"),
  preset: z2.union([
    z2.literal(6),
    z2.literal(8),
    z2.literal(10),
    z2.literal(12),
    z2.literal(15),
    z2.literal(20)
  ]).optional()
}).refine(
  (data) => {
    const min = data.minPlayers ?? 6;
    const max = data.maxPlayers ?? 20;
    return min <= max;
  },
  { message: "Minimum players cannot exceed maximum players." }
);
var updateSettingsSchema = z2.object({
  preset: z2.union([
    z2.literal(6),
    z2.literal(8),
    z2.literal(10),
    z2.literal(12),
    z2.literal(15),
    z2.literal(20)
  ]).optional(),
  minPlayers: z2.number().optional(),
  maxPlayers: z2.number().optional(),
  discussionDurationSec: z2.number().optional(),
  votingDurationSec: z2.number().optional(),
  nightActionDurationSec: z2.number().optional(),
  morningDurationSec: z2.number().optional(),
  executionDurationSec: z2.number().optional(),
  roleRevealDurationSec: z2.number().optional(),
  nightIntroDurationSec: z2.number().optional(),
  narratorTextSpeed: z2.enum(["slow", "normal", "instant"]).optional(),
  revealRoleOnElimination: z2.boolean().optional(),
  tieEliminatesNobody: z2.boolean().optional(),
  imposterChatEnabled: z2.boolean().optional(),
  allowInstinctCards: z2.boolean().optional(),
  audioEnabled: z2.boolean().optional(),
  soundEffectsEnabled: z2.boolean().optional(),
  captionsEnabled: z2.boolean().optional()
}).strip();
var joinRoomSchema = z2.object({
  roomCode: z2.string().trim().min(4).max(10),
  name: z2.string().trim().min(1).max(24),
  avatar: z2.enum(AVATARS).default("mask")
});
var archiveSaveSchema = z2.object({
  roomCode: z2.string().trim().min(4).max(8).regex(/^[A-Za-z0-9]+$/),
  displayName: z2.string().trim().min(1).max(24).optional(),
  preferredAvatar: z2.enum(AVATARS).default("lantern")
}).strip();
async function resolveVerifiedCompletedMatch(roomCode, playerToken) {
  const normalizedCode = roomCode.trim().toUpperCase();
  const liveSession = manager.authenticateToken(normalizedCode, playerToken);
  if (liveSession && liveSession.room.code.toUpperCase() === normalizedCode) {
    if (liveSession.isDisplayMode || !liveSession.player) {
      return { status: "display_forbidden" };
    }
    if (liveSession.player.isBot) {
      return { status: "not_found" };
    }
    if (liveSession.room.hasBotParticipants) {
      return { status: "qa_bot_forbidden" };
    }
    if (liveSession.room.phase !== "GAME_OVER" || !liveSession.room.victory) {
      return { status: "in_progress" };
    }
    const entry = liveSession.room.victory.fullRoster.find(
      (r) => r.playerId === liveSession.player.id
    );
    if (!entry) return { status: "not_found" };
    return {
      status: "completed",
      playerName: liveSession.player.name,
      match: {
        sessionId: liveSession.room.sessionId,
        roomCode: liveSession.room.code,
        playerId: liveSession.player.id,
        playerCount: liveSession.room.players.size,
        totalDays: liveSession.room.victory.totalDays,
        winningFaction: liveSession.room.victory.winningFaction,
        myRoleId: entry.roleId,
        myRoleName: entry.roleName,
        myFaction: entry.faction,
        didWin: entry.won,
        reason: liveSession.room.victory.reason
      }
    };
  }
  const persisted = await persistence.loadCompletedMatchByPlayerSession(
    normalizedCode,
    hashToken(playerToken)
  );
  if (persisted.status !== "completed") return persisted;
  return {
    status: "completed",
    playerName: "Guest",
    match: persisted.match
  };
}
var movementInputSchema = z2.object({
  type: z2.literal("movement:input"),
  seq: z2.number().int().min(0).max(1e9),
  dx: z2.number().finite().min(-1).max(1),
  dz: z2.number().finite().min(-1).max(1)
});
var MOVEMENT_INPUT_MIN_INTERVAL_MS = 38;
var clients = /* @__PURE__ */ new Set();
function computeViewerMovementZoneKey(room, playerId, isDisplayMode) {
  if (!room) return "";
  const player = playerId ? room.players.get(playerId) ?? null : null;
  const lifeTag = player ? player.isAlive ? "A" : "D" : isDisplayMode ? "DISP" : "NONE";
  const exileTag = room.phase === "EXECUTION" && playerId && room.judgment?.exilePlayerId === playerId ? "EXILE" : "STD";
  return `${room.matchId ?? "m1"}:${room.phase}:${lifeTag}:${exileTag}`;
}
function pushStateToSocket(client) {
  if (client.ws.readyState !== WebSocket.OPEN) return;
  const room = manager.getRoomById(client.roomId);
  if (!room) return;
  const player = client.playerId ? room.players.get(client.playerId) ?? null : null;
  const state = manager.buildClientState(room, player, client.isDisplayMode);
  client.ws.send(JSON.stringify({ type: "state", payload: state }));
  if (room.settings.gameMode === "3d") {
    const nextZoneKey = computeViewerMovementZoneKey(room, client.playerId, client.isDisplayMode);
    if (nextZoneKey !== client.lastMovementZoneKey) {
      client.lastMovementZoneKey = nextZoneKey;
      const snapshot = manager.getMovementSnapshot(room, Date.now(), {
        playerId: client.playerId,
        isDisplayMode: client.isDisplayMode
      });
      if (snapshot && client.ws.readyState === WebSocket.OPEN) {
        client.ws.send(JSON.stringify(snapshot));
      }
    }
  }
}
manager.onRoomUpdate((room) => {
  for (const client of clients) {
    if (client.roomId === room.id) {
      pushStateToSocket(client);
    }
  }
});
var unsubscribeMovementUpdates = manager.onMovementUpdate((roomId, message) => {
  const room = manager.getRoomById(roomId);
  if (!room || room.settings.gameMode !== "3d") return;
  for (const client of clients) {
    if (client.roomId !== roomId || client.ws.readyState !== WebSocket.OPEN) continue;
    const filtered = manager.filterMovementMessageForViewer(
      room,
      message,
      client.playerId,
      client.isDisplayMode
    );
    if (filtered) {
      client.ws.send(JSON.stringify(filtered));
    }
  }
});
app.get("/api/health", (_req, res) => {
  const healthy = recoveryStatus !== "degraded";
  res.status(healthy ? 200 : 503).json({
    ok: healthy,
    status: healthy ? "ok" : "degraded"
  });
});
app.get("/api/health/details", (req, res) => {
  if (!healthCheckSecret) {
    return res.status(404).json({ error: "Not found." });
  }
  const provided = extractBearer(req) || (typeof req.headers["x-health-token"] === "string" ? req.headers["x-health-token"].trim() : "");
  if (!safeSecretEqual(provided, healthCheckSecret)) {
    return res.status(401).json({ error: "Unauthorized." });
  }
  const hasPersistError = Boolean(manager.getLastPersistError());
  const healthy = recoveryStatus !== "degraded";
  return res.status(healthy ? 200 : 503).json({
    ok: healthy,
    persistence: manager.getPersistenceMode(),
    persistenceProvider,
    supabaseConfigured: Boolean(supabaseUrl && supabaseServerKey),
    recoveryStatus,
    hasPersistError,
    activeRooms: manager.getActiveRoomCount(),
    uptimeSec: Math.floor((Date.now() - BOOT_TIME) / 1e3)
  });
});
app.get("/api/archive", rlArchive, async (req, res) => {
  const user = await requireSupabaseUser(req, res);
  if (!user) return;
  try {
    const data = await persistence.loadUserArchive(user.id);
    return res.json(data);
  } catch (err) {
    console.error("[Archive] Load failed:", err instanceof Error ? err.message : String(err));
    return res.status(500).json({ error: "Unable to load match archive." });
  }
});
app.post("/api/archive/save", rlArchive, async (req, res) => {
  const user = await requireSupabaseUser(req, res);
  if (!user) return;
  if (!checkSessionRateLimit(
    res,
    rateLimits.archive,
    `archive:user:${user.id}`,
    "Too many archive save requests. Please wait a moment and try again."
  )) {
    return;
  }
  const parsed = archiveSaveSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: "Invalid match archive payload." });
  }
  const cookies = parseCookies(req.headers.cookie);
  const headerToken = typeof req.headers["x-player-session"] === "string" ? req.headers["x-player-session"].trim() : "";
  const playerToken = headerToken || cookies[SESSION_COOKIE] || "";
  if (!playerToken) {
    return res.status(401).json({
      error: "A valid player session for that match is required to archive results."
    });
  }
  try {
    const verified = await resolveVerifiedCompletedMatch(parsed.data.roomCode, playerToken);
    if (verified.status === "display_forbidden") {
      return res.status(403).json({
        error: "Shared display sessions cannot archive player match records."
      });
    }
    if (verified.status === "qa_bot_forbidden") {
      return res.status(403).json({
        error: "QA matches with bot players cannot be archived or counted toward player statistics."
      });
    }
    if (verified.status === "in_progress") {
      return res.status(409).json({
        error: "This match has not finished yet and cannot be archived."
      });
    }
    if (verified.status === "not_found") {
      return res.status(404).json({
        error: "Completed match participation could not be verified."
      });
    }
    const result = await persistence.saveMatchArchiveAndStats(user.id, {
      displayName: parsed.data.displayName || verified.playerName || "Guest",
      preferredAvatar: parsed.data.preferredAvatar,
      sessionId: verified.match.sessionId,
      playerId: verified.match.playerId,
      roomCode: verified.match.roomCode,
      playerCount: verified.match.playerCount,
      totalDays: verified.match.totalDays,
      winningFaction: verified.match.winningFaction,
      myRoleId: verified.match.myRoleId,
      myRoleName: verified.match.myRoleName,
      myFaction: verified.match.myFaction,
      didWin: verified.match.didWin,
      reason: verified.match.reason
    });
    if (result.conflict === "seat_already_archived") {
      return res.status(409).json({
        error: "This player result has already been archived by another account."
      });
    }
    return res.status(result.archived ? 201 : 200).json({
      archived: result.archived,
      id: result.id
    });
  } catch (err) {
    console.error("[Archive] Save failed:", err instanceof Error ? err.message : String(err));
    return res.status(500).json({ error: "Unable to save match archive." });
  }
});
app.delete("/api/archive/:id", rlArchive, async (req, res) => {
  const user = await requireSupabaseUser(req, res);
  if (!user) return;
  try {
    const result = await persistence.deleteArchivedMatch(user.id, req.params.id);
    if (result.deleted) {
      return res.status(200).json({ ok: true, deleted: true });
    }
    if (result.reason === "forbidden") {
      return res.status(403).json({ error: "You do not have permission to delete this archive." });
    }
    return res.status(404).json({ error: "Archived match not found." });
  } catch (err) {
    console.error("[Archive] Delete failed:", err instanceof Error ? err.message : String(err));
    return res.status(500).json({ error: "Unable to delete archived match." });
  }
});
app.post("/api/rooms/create", rlRoomCreate, (req, res) => {
  if (!isOriginAllowed(req)) {
    return res.status(403).json({ error: "Cross-origin request rejected." });
  }
  const parsed = createRoomSchema.safeParse(req.body);
  if (!parsed.success) {
    const issue = parsed.error.issues[0]?.message;
    const isModeError = parsed.error.issues.some((item) => item.path.includes("gameMode"));
    return res.status(400).json({
      error: isModeError ? "Invalid game mode. Choose either 2d or 3d." : issue && issue.includes("Minimum") ? issue : "Please provide a valid display name, emblem, and player range (6\u201320)."
    });
  }
  const { room, host, sessionToken } = manager.createRoom({
    hostName: parsed.data.hostName,
    hostAvatar: parsed.data.hostAvatar,
    minPlayers: parsed.data.minPlayers,
    maxPlayers: parsed.data.maxPlayers,
    gameMode: parsed.data.gameMode,
    preset: parsed.data.preset
  });
  setSessionCookies(req, res, sessionToken, room.code);
  return res.status(201).json({
    sessionToken,
    roomCode: room.code,
    state: manager.buildClientState(room, host, false)
  });
});
app.post("/api/rooms/join", rlRoomJoin, (req, res) => {
  if (!isOriginAllowed(req)) {
    return res.status(403).json({ error: "Cross-origin request rejected." });
  }
  const parsed = joinRoomSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: "Please enter a valid room code and display name." });
  }
  const result = manager.joinRoom({
    roomCode: parsed.data.roomCode,
    name: parsed.data.name,
    avatar: parsed.data.avatar
  });
  if (!result.ok) {
    return res.status(result.status).json({ error: result.error });
  }
  setSessionCookies(req, res, result.sessionToken, result.room.code);
  return res.status(201).json({
    sessionToken: result.sessionToken,
    roomCode: result.room.code,
    state: manager.buildClientState(result.room, result.player, false)
  });
});
app.post("/api/rooms/display", rlRoomDisplay, (req, res) => {
  if (!isOriginAllowed(req)) {
    return res.status(403).json({ error: "Cross-origin request rejected." });
  }
  const schema = z2.object({ roomCode: z2.string().trim().min(4).max(10) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: "Enter a valid room code." });
  }
  const result = manager.joinDisplay(parsed.data.roomCode);
  if (!result.ok) {
    return res.status(result.status).json({ error: result.error });
  }
  setSessionCookies(req, res, result.displayToken, result.room.code);
  return res.json({
    sessionToken: result.displayToken,
    roomCode: result.room.code,
    state: manager.buildClientState(result.room, null, true)
  });
});
app.post("/api/rooms/leave", rlRoomLeave, (req, res) => {
  if (!isCookieMutationOriginAllowed(req)) {
    return res.status(403).json({ error: "Cross-origin request rejected." });
  }
  const session = extractAuth(req, req.body?.roomCode);
  if (session?.player) {
    const leavingRoomId = session.room.id;
    const leavingPlayerId = session.player.id;
    manager.leaveRoom(session);
    for (const client of Array.from(clients)) {
      if (client.roomId === leavingRoomId && client.playerId === leavingPlayerId) {
        clients.delete(client);
        try {
          client.ws.close(1e3, "Left room");
        } catch {
        }
      }
    }
  }
  clearSessionCookies(req, res);
  return res.json({ ok: true });
});
app.post("/api/rooms/ready", (req, res) => {
  const session = requireAuth(req, res);
  if (!session) return;
  if (!checkSessionRateLimit(
    res,
    rateLimits.gameMutation,
    `mut:${session.player?.id ?? getClientIp(req)}`,
    "Too many actions. Please wait a moment."
  )) {
    return;
  }
  const parsed = z2.object({ ready: z2.boolean() }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Invalid ready flag." });
  const result = manager.setReady(session, parsed.data.ready);
  if (!result.ok) return res.status(result.status).json({ error: result.error });
  return res.json({ state: manager.buildClientState(session.room, session.player, session.isDisplayMode) });
});
app.post("/api/rooms/settings", (req, res) => {
  const session = requireAuth(req, res);
  if (!session) return;
  if (!checkSessionRateLimit(
    res,
    rateLimits.gameMutation,
    `mut:${session.player?.id ?? getClientIp(req)}`,
    "Too many settings updates. Please wait a moment."
  )) {
    return;
  }
  const parsed = updateSettingsSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    return res.status(400).json({ error: "Invalid room settings update." });
  }
  const result = manager.updateSettings(session, parsed.data);
  if (!result.ok) return res.status(result.status).json({ error: result.error });
  return res.json({ state: manager.buildClientState(session.room, session.player, session.isDisplayMode) });
});
app.post("/api/rooms/transfer-host", (req, res) => {
  const session = requireAuth(req, res);
  if (!session) return;
  if (!checkSessionRateLimit(
    res,
    rateLimits.gameMutation,
    `mut:${session.player?.id ?? getClientIp(req)}`,
    "Too many host requests. Please wait a moment."
  )) {
    return;
  }
  const parsed = z2.object({ targetPlayerId: z2.string().min(1).max(128) }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Invalid target player." });
  const result = manager.transferHost(session, parsed.data.targetPlayerId);
  if (!result.ok) return res.status(result.status).json({ error: result.error });
  return res.json({ state: manager.buildClientState(session.room, session.player, session.isDisplayMode) });
});
var botProfileSchema = z2.enum(["random", "defensive", "aggressive"]);
var botDifficultySchema = z2.enum(["EASY", "NORMAL", "HARD"]);
var botPersonalitySchema = z2.enum([
  "QUIET",
  "TALKATIVE",
  "SUSPICIOUS",
  "DEFENSIVE",
  "ANALYTICAL",
  "MANIPULATIVE",
  "FRIENDLY",
  "UNPREDICTABLE"
]);
var botLanguageSchema = z2.enum(["ENGLISH", "FILIPINO"]);
app.post("/api/rooms/bots/add", async (req, res) => {
  const session = requireAuth(req, res);
  if (!session) return;
  if (!session.player || session.isDisplayMode || session.player.isBot || !session.player.isHost) {
    return res.status(403).json({ error: "Only the human room host can manage bot players." });
  }
  if (!checkSessionRateLimit(
    res,
    rateLimits.gameMutation,
    `mut:${session.player.id}`,
    "Too many bot management requests. Please wait a moment."
  )) {
    return;
  }
  const parsed = z2.object({
    profile: botProfileSchema.optional(),
    difficulty: botDifficultySchema.optional(),
    personality: botPersonalitySchema.optional(),
    count: z2.number().int().min(1).max(20).optional()
  }).safeParse(req.body ?? {});
  if (!parsed.success) return res.status(400).json({ error: "Invalid bot request." });
  const result = await manager.addBots(session, parsed.data);
  if (!result.ok) return res.status(result.status).json({ error: result.error });
  return res.status(201).json({
    addedBotIds: result.addedBotIds,
    state: manager.buildClientState(session.room, session.player, session.isDisplayMode)
  });
});
app.post("/api/rooms/bots/fill", async (req, res) => {
  const session = requireAuth(req, res);
  if (!session) return;
  if (!session.player || session.isDisplayMode || session.player.isBot || !session.player.isHost) {
    return res.status(403).json({ error: "Only the human room host can manage bot players." });
  }
  if (!checkSessionRateLimit(
    res,
    rateLimits.gameMutation,
    `mut:${session.player.id}`,
    "Too many bot management requests. Please wait a moment."
  )) {
    return;
  }
  const parsed = z2.object({
    profile: botProfileSchema.optional(),
    difficulty: botDifficultySchema.optional(),
    personality: botPersonalitySchema.optional()
  }).safeParse(req.body ?? {});
  if (!parsed.success) return res.status(400).json({ error: "Invalid bot configuration." });
  const result = await manager.fillBotsToMin(session, parsed.data);
  if (!result.ok) return res.status(result.status).json({ error: result.error });
  return res.status(200).json({
    addedBotIds: result.addedBotIds,
    state: manager.buildClientState(session.room, session.player, session.isDisplayMode)
  });
});
app.post("/api/rooms/bots/update", async (req, res) => {
  const session = requireAuth(req, res);
  if (!session) return;
  if (!session.player || session.isDisplayMode || session.player.isBot || !session.player.isHost) {
    return res.status(403).json({ error: "Only the human room host can manage bot players." });
  }
  if (!checkSessionRateLimit(
    res,
    rateLimits.gameMutation,
    `mut:${session.player.id}`,
    "Too many bot management requests. Please wait a moment."
  )) {
    return;
  }
  const parsed = z2.object({
    playerId: z2.string().min(1).max(128),
    profile: botProfileSchema.optional(),
    difficulty: botDifficultySchema.optional(),
    personality: botPersonalitySchema.optional()
  }).refine(
    (data) => data.profile !== void 0 || data.difficulty !== void 0 || data.personality !== void 0,
    { message: "At least one bot setting is required." }
  ).safeParse(req.body ?? {});
  if (!parsed.success) return res.status(400).json({ error: "Invalid bot update request." });
  const result = await manager.updateBotConfig(session, parsed.data.playerId, {
    profile: parsed.data.profile,
    difficulty: parsed.data.difficulty,
    personality: parsed.data.personality
  });
  if (!result.ok) return res.status(result.status).json({ error: result.error });
  return res.json({ state: manager.buildClientState(session.room, session.player, session.isDisplayMode) });
});
app.post("/api/rooms/bots/language", async (req, res) => {
  const session = requireAuth(req, res);
  if (!session) return;
  if (!session.player || session.isDisplayMode || session.player.isBot || !session.player.isHost) {
    return res.status(403).json({ error: "Only the human room host can manage bot players." });
  }
  if (!checkSessionRateLimit(
    res,
    rateLimits.gameMutation,
    `mut:${session.player.id}`,
    "Too many bot management requests. Please wait a moment."
  )) {
    return;
  }
  const parsed = z2.object({ language: botLanguageSchema }).safeParse(req.body ?? {});
  if (!parsed.success) return res.status(400).json({ error: "Invalid bot language preference." });
  const result = await manager.updateBotLanguage(session, parsed.data.language);
  if (!result.ok) return res.status(result.status).json({ error: result.error });
  return res.json({ state: manager.buildClientState(session.room, session.player, session.isDisplayMode) });
});
app.post("/api/rooms/bots/remove", async (req, res) => {
  const session = requireAuth(req, res);
  if (!session) return;
  if (!session.player || session.isDisplayMode || session.player.isBot || !session.player.isHost) {
    return res.status(403).json({ error: "Only the human room host can manage bot players." });
  }
  if (!checkSessionRateLimit(
    res,
    rateLimits.gameMutation,
    `mut:${session.player.id}`,
    "Too many bot management requests. Please wait a moment."
  )) {
    return;
  }
  const parsed = z2.object({ playerId: z2.string().min(1).max(128) }).safeParse(req.body ?? {});
  if (!parsed.success) return res.status(400).json({ error: "Invalid bot removal request." });
  const result = await manager.removeBot(session, parsed.data.playerId);
  if (!result.ok) return res.status(result.status).json({ error: result.error });
  return res.json({ state: manager.buildClientState(session.room, session.player, session.isDisplayMode) });
});
app.post("/api/game/start", (req, res) => {
  const session = requireAuth(req, res);
  if (!session) return;
  if (!checkSessionRateLimit(
    res,
    rateLimits.gameMutation,
    `mut:${session.player?.id ?? getClientIp(req)}`,
    "Too many game commands. Please wait a moment."
  )) {
    return;
  }
  const result = manager.startMatch(session);
  if (!result.ok) return res.status(result.status).json({ error: result.error });
  return res.json({ state: manager.buildClientState(session.room, session.player, session.isDisplayMode) });
});
app.post("/api/game/restart", (req, res) => {
  const session = requireAuth(req, res);
  if (!session) return;
  if (!checkSessionRateLimit(
    res,
    rateLimits.gameMutation,
    `mut:${session.player?.id ?? getClientIp(req)}`,
    "Too many game commands. Please wait a moment."
  )) {
    return;
  }
  const result = manager.restartToLobby(session);
  if (!result.ok) return res.status(result.status).json({ error: result.error });
  return res.json({ state: manager.buildClientState(session.room, session.player, session.isDisplayMode) });
});
app.post("/api/game/end", (req, res) => {
  const session = requireAuth(req, res);
  if (!session) return;
  if (!checkSessionRateLimit(
    res,
    rateLimits.gameMutation,
    `mut:${session.player?.id ?? getClientIp(req)}`,
    "Too many game commands. Please wait a moment."
  )) {
    return;
  }
  const result = manager.endMatchByHost(session);
  if (!result.ok) return res.status(result.status).json({ error: result.error });
  return res.json({ state: manager.buildClientState(session.room, session.player, session.isDisplayMode) });
});
app.get("/api/game/state", rlGameState, (req, res) => {
  const session = requireAuth(req, res);
  if (!session) return;
  return res.json({
    state: manager.buildClientState(session.room, session.player, session.isDisplayMode)
  });
});
app.post("/api/game/action", (req, res) => {
  const session = requireAuth(req, res);
  if (!session) return;
  if (!checkSessionRateLimit(
    res,
    rateLimits.gameAction,
    `action:${session.player?.id ?? getClientIp(req)}`,
    "Too many night action submissions. Please wait a moment."
  )) {
    return;
  }
  const schema = z2.object({
    promptId: z2.string().min(1).max(128),
    targetId: z2.string().min(1).max(128).nullable(),
    message: z2.string().max(180).optional(),
    skip: z2.boolean().optional(),
    idempotencyKey: z2.string().max(128).optional()
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Invalid action payload." });
  const result = manager.submitNightAction(session, parsed.data);
  if (!result.ok) return res.status(result.status).json({ error: result.error });
  return res.json({ state: manager.buildClientState(session.room, session.player, session.isDisplayMode) });
});
app.post("/api/game/vote", (req, res) => {
  const session = requireAuth(req, res);
  if (!session) return;
  if (!checkSessionRateLimit(
    res,
    rateLimits.gameVote,
    `vote:${session.player?.id ?? getClientIp(req)}`,
    "Too many vote submissions. Please wait a moment."
  )) {
    return;
  }
  const parsed = z2.object({ targetId: z2.string().min(1).max(128).nullable() }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Invalid vote payload." });
  const result = manager.submitVote(session, parsed.data.targetId);
  if (!result.ok) return res.status(result.status).json({ error: result.error });
  return res.json({ state: manager.buildClientState(session.room, session.player, session.isDisplayMode) });
});
app.post("/api/game/ghost-task", (req, res) => {
  const session = requireAuth(req, res);
  if (!session) return;
  const ghostRateKey = session.player ? buildGhostTaskRateLimitKey(session.room.id, session.player.id) : `ghost:ip:${getClientIp(req)}`;
  if (!checkSessionRateLimit(
    res,
    rateLimits.ghostTask,
    ghostRateKey,
    GHOST_TASK_RATE_LIMIT_MESSAGE
  )) {
    return;
  }
  const parsed = ghostTaskPayloadSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Invalid ghost task payload." });
  const result = manager.submitGhostTask(session, parsed.data);
  if (!result.ok) return res.status(result.status).json({ error: result.error });
  return res.json({
    ok: true,
    alreadyProcessed: result.alreadyProcessed,
    clueUnlocked: result.clueUnlocked,
    state: manager.buildClientState(session.room, session.player, session.isDisplayMode)
  });
});
app.post("/api/game/pause", (req, res) => {
  const session = requireAuth(req, res);
  if (!session) return;
  if (!checkSessionRateLimit(
    res,
    rateLimits.gameMutation,
    `mut:${session.player?.id ?? getClientIp(req)}`,
    "Too many pause requests. Please wait a moment."
  )) {
    return;
  }
  const parsed = z2.object({
    expectedPauseVersion: z2.number().int().min(0).optional(),
    idempotencyKey: z2.string().max(128).optional()
  }).safeParse(req.body ?? {});
  if (!parsed.success) return res.status(400).json({ error: "Invalid pause payload." });
  const result = manager.pauseGame(session, parsed.data);
  if (!result.ok) return res.status(result.status).json({ error: result.error });
  return res.json({ state: manager.buildClientState(session.room, session.player, session.isDisplayMode) });
});
app.post("/api/game/resume", (req, res) => {
  const session = requireAuth(req, res);
  if (!session) return;
  if (!checkSessionRateLimit(
    res,
    rateLimits.gameMutation,
    `mut:${session.player?.id ?? getClientIp(req)}`,
    "Too many resume requests. Please wait a moment."
  )) {
    return;
  }
  const parsed = z2.object({
    expectedPauseVersion: z2.number().int().min(0).optional(),
    idempotencyKey: z2.string().max(128).optional()
  }).safeParse(req.body ?? {});
  if (!parsed.success) return res.status(400).json({ error: "Invalid resume payload." });
  const result = manager.resumeGame(session, parsed.data);
  if (!result.ok) return res.status(result.status).json({ error: result.error });
  return res.json({ state: manager.buildClientState(session.room, session.player, session.isDisplayMode) });
});
app.post("/api/game/advance", (req, res) => {
  const session = requireAuth(req, res);
  if (!session) return;
  if (!checkSessionRateLimit(
    res,
    rateLimits.gameMutation,
    `mut:${session.player?.id ?? getClientIp(req)}`,
    "Too many advance requests. Please wait a moment."
  )) {
    return;
  }
  const result = manager.requestAdvance(session);
  if (!result.ok) return res.status(result.status).json({ error: result.error });
  return res.json({ state: manager.buildClientState(session.room, session.player, session.isDisplayMode) });
});
app.post("/api/game/reconnect", rlReconnect, (req, res) => {
  const requestedCode = typeof req.body?.roomCode === "string" ? req.body.roomCode.trim().toUpperCase() : void 0;
  const session = requireAuth(req, res, requestedCode);
  if (!session) return;
  manager.markConnection(session, true);
  const cookies = parseCookies(req.headers.cookie);
  const activeToken = extractBearer(req) || cookies[SESSION_COOKIE];
  if (activeToken) {
    setSessionCookies(req, res, activeToken, session.room.code);
  }
  return res.json({
    roomCode: session.room.code,
    state: manager.buildClientState(session.room, session.player, session.isDisplayMode)
  });
});
app.post("/api/chat/send", (req, res) => {
  const session = requireAuth(req, res);
  if (!session) return;
  const playerKey = `chat:p:${session.player?.id ?? getClientIp(req)}`;
  if (!checkSessionRateLimit(
    res,
    rateLimits.chatPerPlayer,
    playerKey,
    "You are sending messages too quickly. Please wait a moment."
  )) {
    return;
  }
  if (!checkSessionRateLimit(
    res,
    rateLimits.chatPerRoom,
    `chat:r:${session.room.id}`,
    "Room chat is busy right now. Please try again in a few seconds."
  )) {
    return;
  }
  const schema = z2.object({
    channel: z2.enum(["lobby", "public", "imposter", "ghost"]),
    body: z2.string().trim().min(1).max(400)
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Please enter a valid message." });
  const result = manager.sendChatMessage(session, {
    channel: parsed.data.channel,
    body: parsed.data.body
  });
  if (!result.ok) return res.status(result.status).json({ error: result.error });
  return res.status(201).json({ message: result.message });
});
var server = http.createServer(app);
var wss = new WebSocketServer({
  server,
  path: "/ws",
  verifyClient: ({ req }, done) => {
    if (!isHeaderOriginAllowed(req.headers)) {
      return done(false, 403, "Cross-origin WebSocket rejected.");
    }
    return done(true);
  }
});
var WS_HEARTBEAT_INTERVAL_MS = 25e3;
var WS_STALE_TIMEOUT_MS = 75e3;
var wsHeartbeatHandle = setInterval(() => {
  const now = Date.now();
  for (const client of Array.from(clients)) {
    if (client.ws.readyState !== WebSocket.OPEN) {
      clients.delete(client);
      continue;
    }
    if (now - client.lastPongAt > WS_STALE_TIMEOUT_MS) {
      try {
        client.ws.terminate();
      } catch {
      }
      continue;
    }
    try {
      client.ws.ping();
    } catch {
    }
  }
}, WS_HEARTBEAT_INTERVAL_MS);
wsHeartbeatHandle.unref?.();
wss.on("close", () => {
  clearInterval(wsHeartbeatHandle);
  unsubscribeMovementUpdates();
});
wss.on("connection", (ws, req) => {
  const cookies = parseCookies(req.headers.cookie);
  let activeClient = null;
  const attachSession = (rawToken, roomHint) => {
    const session = manager.authenticateToken(
      roomHint || cookies[ROOM_COOKIE],
      rawToken || cookies[SESSION_COOKIE]
    );
    if (!session) {
      ws.send(JSON.stringify({ type: "error", error: "Unauthorized session." }));
      ws.close(4401, "Unauthorized");
      return;
    }
    const nextPlayerId = session.player?.id ?? null;
    if (activeClient && activeClient.roomId === session.room.id && activeClient.playerId === nextPlayerId && activeClient.isDisplayMode === session.isDisplayMode) {
      activeClient.lastPongAt = Date.now();
      activeClient.lastMovementZoneKey = computeViewerMovementZoneKey(
        session.room,
        nextPlayerId,
        session.isDisplayMode
      );
      pushStateToSocket(activeClient);
      if (session.room.settings.gameMode === "3d") {
        const snapshot = manager.getMovementSnapshot(session.room, Date.now(), {
          playerId: nextPlayerId,
          isDisplayMode: session.isDisplayMode
        });
        if (snapshot && ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify(snapshot));
        }
      }
      return;
    }
    if (activeClient) clients.delete(activeClient);
    activeClient = {
      ws,
      roomId: session.room.id,
      playerId: nextPlayerId,
      isDisplayMode: session.isDisplayMode,
      lastPongAt: Date.now(),
      lastMovementInputAt: 0,
      lastMovementZoneKey: computeViewerMovementZoneKey(
        session.room,
        nextPlayerId,
        session.isDisplayMode
      )
    };
    clients.add(activeClient);
    manager.markConnection(session, true);
    pushStateToSocket(activeClient);
    if (session.room.settings.gameMode === "3d") {
      const snapshot = manager.getMovementSnapshot(session.room, Date.now(), {
        playerId: nextPlayerId,
        isDisplayMode: session.isDisplayMode
      });
      if (snapshot && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify(snapshot));
      }
    }
  };
  ws.on("pong", () => {
    if (activeClient) activeClient.lastPongAt = Date.now();
  });
  if (cookies[SESSION_COOKIE]) {
    attachSession(cookies[SESSION_COOKIE], cookies[ROOM_COOKIE]);
  }
  ws.on("message", (raw) => {
    try {
      const msg = JSON.parse(String(raw));
      if (msg.type === "auth") {
        attachSession(msg.token, msg.roomCode);
      } else if (msg.type === "ping") {
        if (activeClient) {
          activeClient.lastPongAt = Date.now();
          const room = manager.getRoomById(activeClient.roomId);
          ws.send(
            JSON.stringify({
              type: "pong",
              serverTime: Date.now(),
              revision: room?.revision,
              phase: room?.phase
            })
          );
        } else {
          ws.send(JSON.stringify({ type: "pong", serverTime: Date.now() }));
        }
      } else if (msg.type === "movement:input") {
        if (!activeClient || activeClient.isDisplayMode || !activeClient.playerId) return;
        const parsed = movementInputSchema.safeParse(msg);
        if (!parsed.success) return;
        const now = Date.now();
        const isStopPacket = parsed.data.dx === 0 && parsed.data.dz === 0;
        if (!isStopPacket && now - activeClient.lastMovementInputAt < MOVEMENT_INPUT_MIN_INTERVAL_MS) {
          return;
        }
        activeClient.lastMovementInputAt = now;
        const room = manager.getRoomById(activeClient.roomId);
        const player = room?.players.get(activeClient.playerId);
        if (!room || !player || room.settings.gameMode !== "3d") return;
        manager.submitMovementInput(
          { room, player, isDisplayMode: false },
          parsed.data,
          now
        );
      } else if (msg.type === "bedroom:request" || msg.type === "bedroom:enter") {
        const rawBedroomId = typeof msg.bedroomId === "string" ? String(msg.bedroomId) : "";
        if (!activeClient || activeClient.isDisplayMode || !activeClient.playerId) {
          ws.send(JSON.stringify({ type: "bedroom:denied", error: "Unauthorized bedroom access." }));
          return;
        }
        const room = manager.getRoomById(activeClient.roomId);
        if (!room || room.settings.gameMode !== "3d") {
          ws.send(JSON.stringify({ type: "bedroom:denied", error: "Bedrooms unavailable." }));
          return;
        }
        const check = manager.getMovementManager().requestBedroomAccess(
          room,
          activeClient.playerId,
          rawBedroomId,
          false
        );
        if (!check.ok) {
          ws.send(JSON.stringify({ type: "bedroom:denied", error: check.reason }));
          return;
        }
        const snap = manager.getMovementSnapshot(room, Date.now(), {
          playerId: activeClient.playerId,
          isDisplayMode: false
        });
        if (snap && ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify(snap));
        }
      } else if (msg.type === "ghost:task_submit") {
        const response = processGhostTaskWsSubmission({
          client: activeClient,
          rawMessage: msg,
          limiter: rateLimits.ghostTask,
          resolveRoomAndPlayer: (roomId, playerId) => {
            const room = manager.getRoomById(roomId);
            const player = room?.players.get(playerId);
            if (!room || !player) return null;
            return { room, player };
          },
          submitGhostTask: (room, player, payload) => manager.submitGhostTask({ room, player, isDisplayMode: false }, payload)
        });
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify(response));
        }
      }
    } catch {
    }
  });
  ws.on("close", () => {
    if (!activeClient) return;
    const closed = activeClient;
    clients.delete(closed);
    if (closed.playerId) {
      const hasOtherSocket = Array.from(clients).some(
        (c) => c.roomId === closed.roomId && c.playerId === closed.playerId
      );
      if (!hasOtherSocket) {
        const room = manager.getRoomById(closed.roomId);
        const player = room?.players.get(closed.playerId);
        if (room && player) {
          manager.markConnection({ room, player, isDisplayMode: false }, false);
        }
      }
    }
  });
});
async function boot() {
  try {
    const recovery = await manager.recoverFromPersistence();
    if (persistence.mode === "supabase") {
      recoveryStatus = "ok";
      console.log(
        `AFTER HOURS persistence: ${persistenceProvider} (recovered ${recovery.recoveredRooms} active room(s), ${recovery.pausedRooms} paused, ${recovery.advancedRooms} advanced)`
      );
    } else {
      recoveryStatus = "memory";
      console.log(
        `AFTER HOURS persistence: ${persistenceProvider} (dev fallback \u2014 set SUPABASE_URL and SUPABASE_SECRET_KEY or SUPABASE_SERVICE_ROLE_KEY for PostgreSQL durability)`
      );
    }
  } catch (err) {
    if (persistence.mode === "supabase") {
      recoveryStatus = "degraded";
    }
    console.error("[Recovery] Error recovering active rooms on startup:", err);
  }
  manager.startScheduler();
  if (!IS_PROD) {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: "spa"
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), "dist");
    const indexFile = path.join(distPath, "index.html");
    if (fs.existsSync(indexFile)) {
      app.use(express.static(distPath));
      app.get("*", (req, res) => {
        if (req.path.startsWith("/api/")) {
          return res.status(404).json({ error: "Not found." });
        }
        res.sendFile(indexFile);
      });
    } else {
      app.get("/", (_req, res) => {
        res.json({
          service: "after-hours-server",
          ok: recoveryStatus !== "degraded"
        });
      });
    }
  }
  server.listen(PORT, "0.0.0.0", () => {
    console.log(`AFTER HOURS server listening on port ${PORT}`);
  });
}
async function shutdown(signal) {
  console.log(`Received ${signal}, flushing persistence queue...`);
  clearInterval(wsHeartbeatHandle);
  unsubscribeMovementUpdates();
  rateLimits.disposeAll();
  manager.stopScheduler();
  manager.getMovementManager().dispose();
  await manager.flushPendingWrites();
  wss.close();
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 5e3).unref();
}
process.on("SIGTERM", () => {
  void shutdown("SIGTERM");
});
process.on("SIGINT", () => {
  void shutdown("SIGINT");
});
boot().catch((err) => {
  console.error("Failed to boot AFTER HOURS server:", err);
  process.exit(1);
});
