<CsoundSynthesizer>
<CsOptions>
-d -m0 -W -f --sample-rate=44100 --ksmps=16 -o /app/applet/public/audio/victory_chime.wav
</CsOptions>
<CsInstruments>
sr = 44100
ksmps = 16
nchnls = 1
0dbfs = 1.0

instr 2 ; Off-Throttle V8 Exhaust Pop / Backfire (p4 = crackle pitch, p5 = double-pop delay)
  iFreq1 = (p4 > 0 ? p4 : 580.0)
  iDel   = (p5 > 0 ? p5 : 0.085)
  kFreq  expseg 190.0, 0.035, 86.0, p3 - 0.035, 52.0
  aThump poscil expon(0.55, 0.16, 0.001), kFreq
  aNoise pinkish 1.0, 0, 20
  aEnv1  expon 1.0, 0.065, 0.001
  aEnv2  delay aEnv1, iDel
  aCrack = aNoise * (aEnv1 + 0.72 * aEnv2)
  aPipe1 butterbp aCrack, 175.0, 120.0
  aPipe2 butterbp aCrack, iFreq1, 360.0
  aPipe3 butterbp aCrack, iFreq1 * 2.1, 780.0
  aRaw   = tanh((aThump * 0.75 + aPipe1 * 1.45 + aPipe2 * 1.25 + aPipe3 * 0.65) * 2.2)
  aRevL, aRevR reverbsc aRaw, aRaw, 0.34, 2400.0
  aOut   = butterhp(aRaw * 0.82 + aRevL * 0.18, 42.0) * linen(0.86, 0.002, p3, 0.09)
  out aOut
endin

instr 4 ; Upshift Exhaust Snarl / Bark (short punchy combustion shift pop)
  kPitch expseg 220.0, 0.060, 118.0, p3 - 0.060, 74.0
  aBark  gbuzz expon(0.75, 0.16, 0.001), kPitch, 9, 1, 0.62, -1
  aNoise pinkish 0.90, 0, 20
  aSnap  butterbp aNoise * expon(1.0, 0.085, 0.001), 540.0, 460.0
  aRaw   = tanh((aBark * 0.95 + aSnap * 0.90) * 2.2)
  aRevL, aRevR reverbsc aRaw, aRaw, 0.25, 2200.0
  out butterhp(aRaw * 0.84 + aRevL * 0.16, 52.0) * linen(0.86, 0.002, p3, 0.07)
endin

instr 5 ; Mechanical Hurst 4-Speed Gated Shifter Clunk
  aImp  mpulse 1.0, 0.0
  aImp2 mpulse 0.82, 0.025
  aComb = aImp + aImp2 + pinkish(0.35) * expon(1.0, 0.015, 0.001)
  aM1   mode aComb, 330.0, 18.0
  aM2   mode aComb, 790.0, 24.0
  aM3   mode aComb, 1620.0, 28.0
  aThud poscil expon(0.55, 0.045, 0.001), expseg(195.0, 0.04, 48.0)
  aOut  = tanh((aM1 * 1.4 + aM2 * 1.2 + aM3 * 0.9 + aThud * 0.65) * 1.7) * linen(0.85, 0.002, p3, 0.04)
  out aOut
endin

instr 6 ; Classic 1970 Chrysler Twin-Shell Horn (F4 + A4)
  aEnv   linen 0.80, 0.015, p3, 0.055
  kClick expon 1.0, 0.012, 0.001
  aSnap  pinkish 0.25 * kClick
  aHorn1 gbuzz 0.42, 349.23, 11, 1, 0.58, -1
  aHorn2 gbuzz 0.42, 440.00, 11, 1, 0.56, -1
  aDrive = tanh((aHorn1 + aHorn2 + aSnap) * 2.0)
  aForm1 reson aDrive, 720.0, 280.0, 1
  aForm2 reson aDrive, 1420.0, 480.0, 1
  aBody  butterlp aDrive, 2500.0
  aMix   = aBody * 0.55 + aForm1 * 0.25 + aForm2 * 0.18
  aRevL, aRevR reverbsc aMix, aMix, 0.24, 2200.0
  out (aMix * 0.88 + aRevL * 0.12) * aEnv
endin

instr 7 ; Heavy Car Body & Chassis Collision Crunch/Thud
  aImp   mpulse 1.0, 0.0
  kPitch expseg 145.0, 0.085, 36.0, p3 - 0.085, 28.0
  aSub   poscil expon(0.75, 0.18, 0.001), kPitch
  aNoise pinkish 1.0, 0, 20
  aScr   butterbp aNoise * expon(1.0, 0.24, 0.001), 620.0, 560.0
  aM1    mode aImp + aNoise * expon(0.6, 0.035, 0.001), 175.0, 15.0
  aM2    mode aImp + aNoise * expon(0.6, 0.035, 0.001), 360.0, 19.0
  aM3    mode aImp + aNoise * expon(0.4, 0.025, 0.001), 720.0, 22.0
  aMix   = tanh((aSub * 0.65 + aScr * 0.60 + aM1 * 2.2 + aM2 * 1.9 + aM3 * 1.4) * 1.7)
  out aMix * linen(0.88, 0.002, p3, 0.11)
endin

instr 8 ; Hollow Galvanized Steel Pole Crash
  aImp  mpulse 1.0, 0.0
  aThud poscil expon(0.55, 0.12, 0.001), expseg(145.0, 0.07, 40.0)
  aM1   mode aImp, 315.0, 46.0
  aM2   mode aImp, 588.0, 52.0
  aM3   mode aImp, 924.0, 42.0
  aM4   mode aImp, 1390.0, 34.0
  aRing = (aM1 * 3.8 + aM2 * 3.4 + aM3 * 2.4 + aM4 * 1.5)
  aOut  = tanh((aThud * 0.55 + aRing) * 1.6) * linen(0.86, 0.002, p3, 0.16)
  out aOut
endin

instr 9 ; Track Wood/Fiberglass Marker Stake Hit
  aImp  mpulse 1.0, 0.0
  aSnap pinkish 0.85 * expon(1.0, 0.035, 0.001)
  aM1   mode aImp + aSnap, 285.0, 12.0
  aM2   mode aImp + aSnap, 660.0, 16.0
  aM3   mode aImp + aSnap, 1180.0, 14.0
  aOut  = tanh((aM1 * 2.2 + aM2 * 1.8 + aM3 * 1.2 + aSnap * 0.55) * 1.7) * linen(0.85, 0.002, p3, 0.06)
  out aOut
endin

instr 10 ; Race Tone / Chime (p4 = freq, p5 = amp)
  iAmp  = (p5 > 0 ? p5 : 0.42)
  aEnv  linen iAmp, 0.012, p3, 0.14
  aTone1 poscil 0.62, p4
  aTone2 poscil 0.24, p4 * 1.5
  aTone3 poscil 0.14, p4 * 2.0
  aMix  = aTone1 + aTone2 + aTone3
  aRevL, aRevR reverbsc aMix, aMix, 0.36, 3000.0
  out (aMix * 0.80 + aRevL * 0.20) * aEnv
endin

instr 11 ; Mechanical Turn-Signal Flasher Relay Click
  aImp  mpulse 1.0, 0.0
  aM1   mode aImp, 1380.0, 8.0
  aM2   mode aImp, 2450.0, 6.0
  aOut  = tanh((aM1 * 2.5 + aM2 * 1.8) * 1.5) * linen(0.80, 0.001, p3, 0.012)
  out aOut
endin

instr 12 ; Classic Muscle-Car Starter Crank + V8 Ignition Catch Flare
  ; 3 compression cranks (0.00s, 0.18s, 0.36s) -> catches fire at 0.50s -> crisp bark decay!
  kTime     line 0.0, p3, p3
  kCrankEnv linseg 1.0, 0.48, 1.0, 0.08, 0.0, 0.60, 0.0
  kGearFreq = 540.0 + 90.0 * sin(kTime * 34.0)
  aStarter  gbuzz 0.24 * kCrankEnv, kGearFreq, 6, 1, 0.45, -1
  aGearWhir butterbp aStarter, 620.0, 320.0

  ; Catch combustion flare peaking around 0.52s -> roaring down to idle
  kCatEnv   linseg 0.0, 0.46, 0.05, 0.08, 1.0, 0.28, 0.48, 0.28, 0.0
  kFlareHz  linseg 16.0, 0.48, 22.0, 0.10, 44.0, 0.52, 18.0
  aphs      phasor kFlareHz
  aBurst    = dcblock2((1.0 - exp(-aphs * 70.0)) * exp(-aphs * 9.0))
  aPink     pinkish 0.45, 0, 20
  aV8Raw    = tanh((aBurst * 1.8 + aPink * aBurst) * 2.2) * kCatEnv
  aV8Warm   butterlp aV8Raw, 1600.0
  aRevL, aRevR reverbsc aV8Warm, aV8Warm, 0.26, 2000.0
  aFinal    = butterhp(aGearWhir + aV8Warm * 0.90 + aRevL * 0.10, 40.0)
  out tanh(aFinal * 1.1) * 0.86
endin
</CsInstruments>
<CsScore>
i 10 0 0.24 523.25 0.34
i 10 0.09 0.24 659.25 0.34
i 10 0.18 0.26 783.99 0.34
i 10 0.27 0.40 1046.5 0.38
e
</CsScore>
</CsoundSynthesizer>
