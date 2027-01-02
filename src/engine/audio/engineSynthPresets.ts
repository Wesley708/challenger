export type VehicleAudioProfile =
  | 'muscle'
  | 'hatch'
  | 'buggy'
  | 'flat6'
  | 'rally'
  | 'compacto';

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
    lp: 1550,
    shelf: 7.4,
    stems: {
      intake: 1.1,
      engine: 1.05,
      exhaust: 0.86,
      mechanical: 0.68,
      turbo: 0.85,
    },
  },
  exterior: {
    lp: 3800,
    shelf: 4.2,
    stems: {
      intake: 0.82,
      engine: 1.05,
      exhaust: 1.28,
      mechanical: 0.52,
      turbo: 0.74,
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
  muscle: {
    rpmScale: 0.595,
    rpmOffset: 0,
    outputTrim: 1.04,
    cabinBoomDb: 5.4,
    cabinModes: [62, 108, 172],
    params: {
      'engine.cylinders': 8,
      'engine.limiter': 3808,
      'engine.lope': 0.38,
      'exhaust.rumble': 1.0,
      'exhaust.rasp': 0.34,
      'intake.growl': 0.74,
      'turbo.enabled': false,
      'turbo.spoolGain': 0.0,
      'mix.intake': -3.8,
      'mix.engine': 0.8,
      'mix.exhaust': 2.4,
      'mix.mechanical': -8.5,
      'mix.turbo': -36.0,
    },
  },
  hatch: {
    rpmScale: 0.6307,
    rpmOffset: 48,
    outputTrim: 0.98,
    cabinBoomDb: 4.4,
    cabinModes: [76, 132, 215],
    params: {
      'engine.cylinders': 4,
      'engine.limiter': 4305,
      'engine.lope': 0.14,
      'exhaust.rumble': 0.58,
      'exhaust.rasp': 0.58,
      'intake.growl': 0.8,
      'turbo.enabled': true,
      'turbo.spoolGain': 0.54,
      'mix.intake': -2.4,
      'mix.engine': 0.4,
      'mix.exhaust': 1.6,
      'mix.mechanical': -7.5,
      'mix.turbo': -5.5,
    },
  },
  buggy: {
    rpmScale: 0.5474,
    rpmOffset: 24,
    outputTrim: 1.08,
    cabinBoomDb: 4.8,
    cabinModes: [66, 118, 188],
    params: {
      'engine.cylinders': 8,
      'engine.limiter': 3582,
      'engine.lope': 0.46,
      'exhaust.rumble': 1.04,
      'exhaust.rasp': 0.5,
      'intake.growl': 0.78,
      'turbo.enabled': false,
      'turbo.spoolGain': 0.0,
      'mix.intake': -2.8,
      'mix.engine': 1.2,
      'mix.exhaust': 3.0,
      'mix.mechanical': -6.5,
      'mix.turbo': -36.0,
    },
  },
  flat6: {
    rpmScale: 0.6426,
    rpmOffset: 60,
    outputTrim: 1.02,
    cabinBoomDb: 4.8,
    cabinModes: [72, 128, 206],
    params: {
      'engine.cylinders': 6,
      'engine.limiter': 4429,
      'engine.lope': 0.22,
      'exhaust.rumble': 0.78,
      'exhaust.rasp': 0.65,
      'intake.growl': 0.9,
      'turbo.enabled': true,
      'turbo.spoolGain': 0.66,
      'mix.intake': -2.0,
      'mix.engine': 1.0,
      'mix.exhaust': 2.0,
      'mix.mechanical': -5.8,
      'mix.turbo': -4.2,
    },
  },
  rally: {
    // 2.0 turbo rally four: quick spool, raspy exhaust and aggressive overrun.
    rpmScale: 0.64,
    rpmOffset: 55,
    outputTrim: 1.04,
    cabinBoomDb: 4.4,
    cabinModes: [74, 128, 210],
    params: {
      'engine.cylinders': 4,
      'engine.limiter': 4380,
      'engine.lope': 0.22,
      'exhaust.rumble': 0.68,
      'exhaust.rasp': 0.74,
      'intake.growl': 0.86,
      'turbo.enabled': true,
      'turbo.spoolGain': 0.68,
      'mix.intake': -2.2,
      'mix.engine': 0.6,
      'mix.exhaust': 1.9,
      'mix.mechanical': -7.2,
      'mix.turbo': -4.6,
    },
  },
  compacto: {
    // Flat-4 boxer refrigerado a ar: ronco grave e compassado, sem turbo, giro baixo.
    rpmScale: 0.62,
    rpmOffset: 40,
    outputTrim: 1.0,
    cabinBoomDb: 4.8,
    cabinModes: [68, 122, 196],
    params: {
      'engine.cylinders': 4,
      'engine.limiter': 3472,
      'engine.lope': 0.34,
      'exhaust.rumble': 0.96,
      'exhaust.rasp': 0.44,
      'intake.growl': 0.66,
      'turbo.enabled': false,
      'turbo.spoolGain': 0.0,
      'mix.intake': -3.0,
      'mix.engine': 1.1,
      'mix.exhaust': 2.5,
      'mix.mechanical': -7.4,
      'mix.turbo': -36.0,
    },
  },
};
