import type {
  DriveMode,
  SteeringControlMode,
  TransmissionMode,
} from '../../engine/vehicles/carMechanics';
import type {
  GraphicsQualityId,
  ResolvedGraphicsQuality,
} from '../../engine/scene/graphicsQuality';
import type { CameraPreset } from '../../engine/scene/studioScene';
import type { NpcTuningConfig } from '../../engine/race/npcRacers';

export type MenuPanel = 'home' | 'circuits' | 'garage' | 'settings' | 'rivals' | 'howto';

/** Ajustes compartilhados entre o menu principal e o menu de pausa. */
export interface SettingsBindings {
  graphicsQuality: GraphicsQualityId;
  resolvedGraphicsQuality: ResolvedGraphicsQuality | null;
  onChangeGraphicsQuality: (quality: GraphicsQualityId) => void;
  volume: number;
  audioOn: boolean;
  onChangeVolume: (percent: number) => void;
  onToggleAudio: () => void;
  showFps: boolean;
  onToggleFps: () => void;
  currentTime: number;
  formatTimeOfDay: (hour: number) => { timeStr: string; isNight: boolean };
  onSetTime: (hour: number) => void;
  onAdjustTime: (delta: number) => void;
  cameraPreset: CameraPreset;
  onCycleCamera: () => void;
  driveMode: DriveMode;
  transmissionMode: TransmissionMode;
  steeringMode: SteeringControlMode;
  onChangeDriveMode: (mode: DriveMode) => void;
  onChangeTransmissionMode: (mode: TransmissionMode) => void;
  onChangeSteeringMode: (mode: SteeringControlMode) => void;
  isFullscreen: boolean;
  onToggleFullscreen: () => void;
  onOpenHandlingPanel: () => void;
}

/** Rivaís / presets de IA / painel de tuning de NPC. */
export interface NpcBindings {
  tuning: NpcTuningConfig;
  onApplyPreset: (patch: Partial<NpcTuningConfig>) => void;
  onReset: () => void;
  onRespawn: () => void;
  onOpenPanel: () => void;
}

export const CAMERA_LABELS: Record<CameraPreset, string> = {
  chase: 'Chase',
  hood: 'Capô',
  studio: 'Estúdio',
  suspension: 'Suspensão',
  overview: 'Mapa',
};

export const CAMERA_ORDER: readonly CameraPreset[] = ['chase', 'hood', 'studio', 'suspension', 'overview'];
