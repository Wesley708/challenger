<CsoundSynthesizer>
<CsOptions>
-d -m0 -W -f --sample-rate=44100 --ksmps=16 -o /app/applet/public/audio/exhaust_pop.wav
</CsOptions>
<CsInstruments>
sr = 44100
ksmps = 16
nchnls = 1
0dbfs = 1.0

instr 2 ; Off-Throttle V8 Exhaust Backfire / Overrun Pop
  kFreq  expseg 185.0, 0.032, 86.0, p3 - 0.032, 48.0
  aThump poscil expon(0.32, 0.14, 0.001), kFreq
  aNoise noise 0.95, 0.0
  aEnv1  expon 1.0, 0.042, 0.001
  aEnv2  delay aEnv1, 0.075
  aCrack = aNoise * (aEnv1 + 0.55 * aEnv2)
  aPipe1 butterbp aCrack, 175.0, 95.0
  aPipe2 butterbp aCrack, 560.0, 340.0
  aPipe3 butterbp aCrack, 1380.0, 720.0
  aRaw   = tanh((aThump * 0.55 + aPipe1 * 1.1 + aPipe2 * 1.35 + aPipe3 * 0.95) * 2.2)
  aRevL, aRevR reverbsc aRaw, aRaw, 0.32, 2400.0
  aOut   = butterhp(aRaw * 0.84 + aRevL * 0.16, 42.0) * linen(0.85, 0.002, p3, 0.08)
  out aOut
endin

instr 5 ; Mechanical Hurst 4-Speed Gated Shifter Clunk
  aImp  mpulse 1.0, 0.0
  aImp2 mpulse 0.80, 0.024
  aComb = aImp + aImp2 + pinkish(0.35) * expon(1.0, 0.016, 0.001)
  aM1   mode aComb, 340.0, 18.0
  aM2   mode aComb, 790.0, 24.0
  aM3   mode aComb, 1620.0, 28.0
  aThud poscil expon(0.55, 0.045, 0.001), expseg(195.0, 0.04, 48.0)
  aOut  = tanh((aM1 * 1.4 + aM2 * 1.2 + aM3 * 0.9 + aThud * 0.65) * 1.7) * linen(0.85, 0.002, p3, 0.04)
  out aOut
endin

instr 6 ; Classic 1970 Chrysler Twin-Shell Horn (F4 + A4)
  aEnv   linen 0.80, 0.016, p3, 0.055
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

instr 10 ; Countdown Tone (p4 = freq, p5 = amp)
  iAmp  = (p5 > 0 ? p5 : 0.45)
  aEnv  linen iAmp, 0.012, p3, 0.12
  aTone1 poscil 0.65, p4
  aTone2 poscil 0.25, p4 * 1.5
  aTone3 poscil 0.12, p4 * 2.0
  aMix  = aTone1 + aTone2 + aTone3
  aRevL, aRevR reverbsc aMix, aMix, 0.35, 2800.0
  out (aMix * 0.82 + aRevL * 0.18) * aEnv
endin
</CsInstruments>
<CsScore>
i 2 0 0.42
e
</CsScore>
</CsoundSynthesizer>
