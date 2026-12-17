export type VehicleAudioProfile =
  | 'challenger'
  | 'i30'
  | 'baja_buggy'
  | 'porsche_911'
  | 'urus';

export const SYNTH_STEMS = [
  'intake',
  'engine',
  'exhaust',
  'mechanical',
  'turbo',
] as const;

export type SynthStem = (typeof SYNTH_STEMS)[number];

export interface SynthCameraSpec {
  lp: number;
  shelf: number;
  stems: Record<SynthStem, number>;
}

export const SYNTH_CAMERAS: Record<'interior' | 'exterior', SynthCameraSpec> = {
  interior: {
    lp: 2350,
    shelf: 5.5,
    stems: {
      intake: 1.15,
      engine: 1.0,
      exhaust: 0.72,
      mechanical: 0.85,
      turbo: 1.05,
    },
  },
  exterior: {
    lp: 16500,
    shelf: 0,
    stems: {
      intake: 0.85,
      engine: 0.95,
      exhaust: 1.18,
      mechanical: 0.65,
      turbo: 0.9,
    },
  },
};

export interface VehicleSynthConfig {
  rpmScale: number;
  rpmOffset: number;
  outputTrim: number;
  cabinBoomDb: number;
  cabinModes: readonly [number, number, number];
  params: Record<string, number | boolean>;
}

export const VEHICLE_SYNTH_CONFIGS: Record<VehicleAudioProfile, VehicleSynthConfig> = {
  challenger: {
    rpmScale: 1.0,
    rpmOffset: 0,
    outputTrim: 1.0,
    cabinBoomDb: 4.2,
    cabinModes: [78, 138, 224],
    params: {
      'engine.cylinders': 8,
      'engine.limiter': 6400,
      'engine.lope': 0.36,
      'exhaust.rumble': 0.90,
      'exhaust.rasp': 0.42,
      'intake.growl': 0.70,
      'turbo.enabled': false,
      'turbo.spoolGain': 0.0,
      'mix.intake': -3.5,
      'mix.engine': 0.0,
      'mix.exhaust': 1.8,
      'mix.mechanical': -7.0,
      'mix.turbo': -36.0,
    },
  },
  i30: {
    rpmScale: 1.06,
    rpmOffset: 80,
    outputTrim: 0.94,
    cabinBoomDb: 3.2,
    cabinModes: [96, 168, 280],
    params: {
      'engine.cylinders': 4,
      'engine.limiter': 6750,
      'engine.lope': 0.12,
      'exhaust.rumble': 0.45,
      'exhaust.rasp': 0.72,
      'intake.growl': 0.78,
      'turbo.enabled': true,
      'turbo.spoolGain': 0.62,
      'mix.intake': -2.0,
      'mix.engine': -0.5,
      'mix.exhaust': 0.8,
      'mix.mechanical': -6.0,
      'mix.turbo': -4.5,
    },
  },
  baja_buggy: {
    rpmScale: 0.92,
    rpmOffset: 40,
    outputTrim: 1.04,
    cabinBoomDb: 3.6,
    cabinModes: [84, 152, 245],
    params: {
      'engine.cylinders': 8,
      'engine.limiter': 6500,
      'engine.lope': 0.44,
      'exhaust.rumble': 0.94,
      'exhaust.rasp': 0.62,
      'intake.growl': 0.74,
      'turbo.enabled': false,
      'turbo.spoolGain': 0.0,
      'mix.intake': -2.5,
      'mix.engine': 0.5,
      'mix.exhaust': 2.4,
      'mix.mechanical': -5.0,
      'mix.turbo': -36.0,
    },
  },
  porsche_911: {
    rpmScale: 1.08,
    rpmOffset: 100,
    outputTrim: 0.98,
    cabinBoomDb: 3.8,
    cabinModes: [92, 164, 268],
    params: {
      'engine.cylinders': 6,
      'engine.limiter': 6800,
      'engine.lope': 0.20,
      'exhaust.rumble': 0.66,
      'exhaust.rasp': 0.80,
      'intake.growl': 0.88,
      'turbo.enabled': true,
      'turbo.spoolGain': 0.78,
      'mix.intake': -1.5,
      'mix.engine': 0.4,
      'mix.exhaust': 1.2,
      'mix.mechanical': -4.2,
      'mix.turbo': -3.2,
    },
  },
  urus: {
    // 4.0 twin-turbo V8: deep rumble, rounded rasp, audible spool and turbo mix.
    rpmScale: 1.02,
    rpmOffset: 70,
    outputTrim: 1.02,
    cabinBoomDb: 3.5,
    cabinModes: [86, 154, 252],
    params: {
      'engine.cylinders': 8,
      'engine.limiter': 6800,
      'engine.lope': 0.24,
      'exhaust.rumble': 0.78,
      'exhaust.rasp': 0.58,
      'intake.growl': 0.74,
      'turbo.enabled': true,
      'turbo.spoolGain': 0.72,
      'mix.intake': -2.4,
      'mix.engine': 0.2,
      'mix.exhaust': 1.6,
      'mix.mechanical': -5.4,
      'mix.turbo': -4.0,
    },
  },
};
