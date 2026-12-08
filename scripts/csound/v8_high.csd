<CsoundSynthesizer>
<CsOptions>
-d -m0 -W -f --sample-rate=44100 --ksmps=16 -o /app/applet/public/audio/_raw_v8_high.wav
</CsOptions>
<CsInstruments>
sr = 44100
ksmps = 16
nchnls = 1
0dbfs = 1.0

opcode HemiCylPulse, a, akkk
  aphs, kPhaseOff, kRise, kDecay xin
  ap = aphs - kPhaseOff
  ap = ap - floor(ap)
  aRise = 1.0 - exp(-ap * kRise)
  aFall = exp(-ap * kDecay)
  aRaw = aRise * aFall
  xout aRaw
endop

instr 1 ; 426 Hemi Cross-Plane V8 Continuous Engine Loop (Phase-Locked)
  iDur      = p3
  iRpm      = p4
  iLoad     = p5   ; 0.0 (idle/decel) .. 1.0 (WOT load)
  iLopeAmt  = p6   ; camshaft chop / irregularity
  iOverrun  = p7   ; 1.0 for decel burble/pop texture

  kCamHz    = iRpm / 120.0 ; 720-degree 4-stroke cycle frequency
  kRpmNorm  = limit((iRpm - 750.0) / 5600.0, 0.0, 1.0)

  ; Phase-locked master 720-degree crank/cam phasor (0 drift -> seamless loop!)
  aphs      phasor kCamHz

  ; Subtle periodic cam-lope phase wobble (integer harmonic of kCamHz -> loopable!)
  kChop     poscil iLopeAmt * 0.045, kCamHz, -1

  ; 8 cylinders of 1-8-4-3-6-5-7-2 cross-plane V8 firing order
  ; Left bank (1,3,5,7): 0°, 180°, 270°, 540° | Right bank (2,4,6,8): 90°, 360°, 450°, 630°
  kRise     = 58.0 + kRpmNorm * 52.0
  kDecay    = 11.5 + kRpmNorm * 7.5 - iLoad * 1.8

  aCyl1 HemiCylPulse aphs, 0.000, kRise, kDecay
  aCyl8 HemiCylPulse aphs, 0.125 + kChop * 0.15, kRise * 0.96, kDecay * 1.03
  aCyl4 HemiCylPulse aphs, 0.250, kRise * 1.04, kDecay * 0.96
  aCyl3 HemiCylPulse aphs, 0.375 - kChop * 0.12, kRise * 0.92, kDecay * 1.06
  aCyl6 HemiCylPulse aphs, 0.500, kRise * 1.05, kDecay * 0.94
  aCyl5 HemiCylPulse aphs, 0.625 + kChop * 0.10, kRise * 0.98, kDecay * 1.01
  aCyl7 HemiCylPulse aphs, 0.750, kRise * 1.01, kDecay * 0.98
  aCyl2 HemiCylPulse aphs, 0.875 - kChop * 0.14, kRise * 0.94, kDecay * 1.04

  ; Individual cylinder breathing asymmetry + subtle organic amplitude jitter
  kW1 = 1.08 + jitter:k(0.08, 3.5, 10.0)
  kW3 = 0.88 + jitter:k(0.07, 4.1, 12.0)
  kW5 = 1.15 + jitter:k(0.08, 3.2, 9.5)
  kW7 = 0.86 + jitter:k(0.07, 4.6, 13.0)

  kW8 = 0.94 + jitter:k(0.07, 3.8, 11.0)
  kW4 = 1.11 + jitter:k(0.08, 4.4, 12.5)
  kW6 = 0.89 + jitter:k(0.07, 3.9, 10.5)
  kW2 = 1.13 + jitter:k(0.08, 3.4, 13.5)

  ; Left & right exhaust manifold banks (keep low-frequency pressure intact!)
  aBankL = aCyl1*kW1 + aCyl4*kW3 + aCyl3*kW5 + aCyl7*kW7
  aBankR = aCyl8*kW8 + aCyl6*kW4 + aCyl5*kW6 + aCyl2*kW2
  aRawPulse = dcblock2(aBankL + aBankR)

  ; Dual-header waveguide comb pipe resonances
  aPipeL streson dcblock2(aBankL), 108.0 + kRpmNorm * 72.0, 0.36
  aPipeR streson dcblock2(aBankR), 116.0 + kRpmNorm * 76.0, 0.34
  aExhWave = aRawPulse * 0.72 + (aPipeL + aPipeR) * 0.28

  ; Dedicated sub-chest & crank-order V8 body weight (38..130 Hz stays audible on speakers!)
  aSub1 poscil 0.24, kCamHz * 2.0, -1    ; 1.0x crank (14..90 Hz)
  aSub2 poscil 0.56, kCamHz * 4.0, -1    ; 2.0x crank / half-firing (28..180 Hz)
  aSub3 poscil 0.48, kCamHz * 6.0, -1    ; 3.0x crank firing harmonic (42..270 Hz)
  aSub4 poscil 0.52, max(54.0, kCamHz * 8.0), -1 ; 4.0x V8 firing fundamental (56..360 Hz)
  aSubEnv follow2 abs(aRawPulse), 0.006, 0.045
  aChestWeight = butterhp((aSub1 * 0.25 + aSub2 * 0.48 + aSub3 * 0.42 + aSub4 * 0.50) * (0.60 + aSubEnv * 0.65), 36.0)

  ; Asymmetric tube/exhaust-gas saturation adds natural odd+even grit
  aDrive = aExhWave * (1.75 + iLoad * 1.20)
  aSat   = tanh(aDrive + 0.16) - tanh(0.16)
  aSat   = dcblock2(aSat)

  ; Pulse-modulated intake & exhaust air rush (breathes with cylinder strokes!)
  aPink   pinkish 1.0, 0, 20
  aAirLo  butterbp aPink * (0.25 + aSubEnv * 2.8), 175.0 + kRpmNorm * 220.0, 130.0
  aAirMid butterbp aPink * (0.18 + aSubEnv * 2.2), 540.0 + kRpmNorm * 650.0, 360.0
  aAirHi  butterbp aPink * (0.12 + aSubEnv * 1.9), 1250.0 + kRpmNorm * 1100.0, 680.0
  aAir    = aAirLo * 0.34 + aAirMid * (0.20 + iLoad * 0.30) + aAirHi * (0.10 + iLoad * 0.24 + kRpmNorm * 0.22)

  ; Off-throttle overrun hollow burbles & fuel pops
  aBurble = 0
  if iOverrun > 0.5 then
    aPopTrig dust2 0.85, 13.0
    aPopTrig = aPopTrig * (0.45 + 0.55 * poscil:a(1.0, kCamHz * 2.0))
    aPopLo   reson aPopTrig, 130.0, 42.0, 1
    aPopHi   reson aPopTrig, 780.0, 280.0, 1
    aBurble  = tanh((aPopLo * 1.1 + aPopHi * 0.8) * 3.4) * 0.48
  endif

  ; Mechanical valvetrain / timing gear / intake snarl harmonics
  aMechRaw vco2 0.18 * (0.20 + iLoad * 0.45 + kRpmNorm * 0.65), kCamHz * 12.0, 10
  aMech    butterbp aMechRaw, 820.0 + kRpmNorm * 950.0, 480.0 + kRpmNorm * 420.0

  ; Acoustic exhaust shaping: chest weight (40-130Hz) + muscle throat (130-350Hz) + header bite (350-2kHz)
  aSubClean butterlp aChestWeight + aSat * 0.55, 128.0
  aMidCore  butterbp aSat + aAir * 0.55, 210.0 + kRpmNorm * 130.0, 185.0 + kRpmNorm * 110.0
  aSnarl    butterbp aSat + aAir + aMech, 560.0 + kRpmNorm * 580.0, 460.0 + kRpmNorm * 450.0
  aBite     butterbp aSat * 0.65 + aAir + aMech * 1.3, 1350.0 + kRpmNorm * 650.0, 820.0

  aShaped = aSubClean * (0.92 - kRpmNorm * 0.25) + aMidCore * 1.05 + aSnarl * (0.48 + iLoad * 0.42 + kRpmNorm * 0.35) + aBite * (0.16 + iLoad * 0.24 + kRpmNorm * 0.22) + aBurble

  ; Subtle open-air exhaust body ambience + clean 34Hz subsonic protection
  aRevL, aRevR reverbsc aShaped, aShaped, 0.22, 1750.0
  aFinal = butterhp(aShaped * 0.91 + aRevL * 0.09, 34.0)
  aFinal = tanh(aFinal * 1.05) * 0.82

  out aFinal
endin
</CsInstruments>
<CsScore>
i 1 0 3.2 5400.0 0.96 0.14 0.0
e
</CsScore>
</CsoundSynthesizer>
