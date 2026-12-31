import { useEffect, useRef, useState } from 'react';
import { ManorEngine } from '../../3d/manorEngine.ts';
import type { ManorEngineStatusInfo, ManorSceneInput } from '../../3d/types.ts';
import type { MovementServerMessage } from '../../../shared/manorMovement.ts';
import type { GhostStationId } from '../../../shared/ghostEvidence.ts';

export type MovementHandlerRegistrar = (
  handler: ((message: MovementServerMessage) => void) | null
) => void;

export function GothicManorCanvas({
  sceneInput,
  onStatusChange,
  registerMovementHandler,
  skillPulseTrigger,
  activeGhostStationIds,
  onNearbyGhostStationChange,
  getMovementIntent,
}: {
  sceneInput: ManorSceneInput;
  onStatusChange?: (info: ManorEngineStatusInfo) => void;
  registerMovementHandler?: MovementHandlerRegistrar;
  skillPulseTrigger?: { seq: number; kind: 'primary' | 'skip' } | null;
  activeGhostStationIds?: readonly GhostStationId[];
  onNearbyGhostStationChange?: (stationId: GhostStationId | null) => void;
  getMovementIntent?: () => { dx: number; dz: number };
}) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<ManorEngine | null>(null);
  const initialInputRef = useRef<ManorSceneInput>(sceneInput);
  const onStatusChangeRef = useRef(onStatusChange);
  onStatusChangeRef.current = onStatusChange;
  const onNearbyGhostStationChangeRef = useRef(onNearbyGhostStationChange);
  onNearbyGhostStationChangeRef.current = onNearbyGhostStationChange;
  const registerMovementHandlerRef = useRef(registerMovementHandler);
  registerMovementHandlerRef.current = registerMovementHandler;
  const getMovementIntentRef = useRef(getMovementIntent);
  getMovementIntentRef.current = getMovementIntent;

  const [statusInfo, setStatusInfo] = useState<ManorEngineStatusInfo>({ status: 'idle' });

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const engine = new ManorEngine({
      container,
      initialInput: initialInputRef.current,
      onStatusChange: (info) => {
        setStatusInfo(info);
        onStatusChangeRef.current?.(info);
      },
      onNearbyGhostStationChange: (stationId) => {
        onNearbyGhostStationChangeRef.current?.(stationId);
      },
      getMovementIntent: () => getMovementIntentRef.current?.() ?? { dx: 0, dz: 0 },
    });

    engineRef.current = engine;
    engine.start();

    const registrar = registerMovementHandlerRef.current;
    registrar?.((message) => {
      engineRef.current?.applyMovementMessage(message);
    });

    return () => {
      registerMovementHandlerRef.current?.(null);
      engineRef.current = null;
      engine.dispose();
    };
  }, []);

  useEffect(() => {
    engineRef.current?.updateScene(sceneInput);
  }, [sceneInput]);

  useEffect(() => {
    engineRef.current?.setActiveGhostStationIds(activeGhostStationIds);
  }, [activeGhostStationIds]);

  useEffect(() => {
    if (!skillPulseTrigger) return;
    engineRef.current?.triggerSkillCardPulse(skillPulseTrigger.kind);
  }, [skillPulseTrigger]);

  return (
    <div
      ref={mountRef}
      role="img"
      aria-label="Stylized 3D gothic manor council chamber"
      data-3d-canvas-host="true"
      data-3d-status={statusInfo.status}
      data-3d-quality={statusInfo.qualityTier ?? 'none'}
      className="fixed inset-0 z-0 pointer-events-none select-none overflow-hidden bg-[#0d0f15]"
    />
  );
}
