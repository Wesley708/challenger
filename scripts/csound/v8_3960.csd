<CsoundSynthesizer>
<CsOptions>
-d -m0 -W -f --sample-rate=44100 --ksmps=8 -o /app/applet/public/audio/_raw_v8_3960.wav
</CsOptions>
<CsInstruments>
sr = 44100
ksmps = 8
nchnls = 1
0dbfs = 1.0

; Biphasic physical combustion pressure pulse (positive blowdown + negative header rarefaction dip)
opcode HemiBlowdownPulse, a, akkkk
  aphs, kPhaseOff, kRise, kDecay, kRare xin
  ap = aphs - kPhaseOff
  ap = ap - floor(ap)
  aRise = 1.0 - exp(-ap * kRise)
  aBlow = exp(-ap * kDecay)
  ; Secondary rarefaction wave reflected back from open header collector
  aDip  = 0.38 * exp(-ap * (kDecay * 0.42)) * sin(ap * 6.2831853 * kRare)
  aPulse = aRise * (aBlow - aDip)
  xout aPulse
endop

instr 1 ; 426 Hemi Cross-Plane V8 Multi-Bank Acoustic Engine Loop
  iDur      = p3
  iRpm      = p4
  iLoad     = p5   ; 0.12 (idle/coast) .. 1.0 (WOT)
  iLopeAmt  = p6   ; cam lope intensity
  iOverrun  = p7   ; 1.0 for closed-throttle decel burble

  kCamHz    = iRpm / 120.0
  kRpmNorm  = limit((iRpm - 750.0) / 5200.0, 0.0, 1.0)

  ; Master phase-locked 720-degree 4-stroke cycle
  aphs      phasor kCamHz

  ; Periodic cam lope timing sway (locked to kCamHz for seamless looping)
  kLopeSway poscil iLopeAmt * 0.032, kCamHz, -1

  ; Combustion speed & pulse sharpness scales cleanly with RPM & load for smooth harmonic rise
  kRise     = 42.0 + kRpmNorm * 95.0 + iLoad * 22.0
  kDecay    = 10.5 + kRpmNorm * 12.0 - iLoad * 1.2
  kRare     = 1.55 + kRpmNorm * 1.15

  ; 1-8-4-3-6-5-7-2 cross-plane V8 firing schedule across 720 degrees:
  ; Left Bank  (1,3,5,7): 0.000, 0.250, 0.375, 0.750 (180->270 back-to-back bank hit!)
  ; Right Bank (2,4,6,8): 0.125, 0.500, 0.625, 0.875 (360->450 back-to-back bank hit!)
  aCyl1 HemiBlowdownPulse aphs, 0.000,                   kRise, kDecay,        kRare
  aCyl8 HemiBlowdownPulse aphs, 0.125 + kLopeSway*0.25,  kRise*0.95, kDecay*1.04, kRare*0.97
  aCyl4 HemiBlowdownPulse aphs, 0.250,                   kRise*1.03, kDecay*0.96, kRare*1.03
  aCyl3 HemiBlowdownPulse aphs, 0.375 - kLopeSway*0.20,  kRise*0.92, kDecay*1.06, kRare*0.94
  aCyl6 HemiBlowdownPulse aphs, 0.500,                   kRise*1.04, kDecay*0.95, kRare*1.04
  aCyl5 HemiBlowdownPulse aphs, 0.625 + kLopeSway*0.18,  kRise*0.97, kDecay*1.01, kRare*0.99
  aCyl7 HemiBlowdownPulse aphs, 0.750,                   kRise*1.01, kDecay*0.98, kRare*1.01
  aCyl2 HemiBlowdownPulse aphs, 0.875 - kLopeSway*0.22,  kRise*0.94, kDecay*1.03, kRare*0.96

  ; Stochastic cycle-to-cycle combustion turbulence per cylinder (organic mechanical life)
  kTurb1 = 1.08 + randi:k(0.14 + iLopeAmt*0.12, kCamHz * 3.1, 0.11)
  kTurb3 = 0.88 + randi:k(0.14 + iLopeAmt*0.12, kCamHz * 3.7, 0.23)
  kTurb5 = 1.16 + randi:k(0.16 + iLopeAmt*0.14, kCamHz * 2.9, 0.37)
  kTurb7 = 0.86 + randi:k(0.14 + iLopeAmt*0.12, kCamHz * 4.3, 0.51)

  kTurb8 = 0.94 + randi:k(0.14 + iLopeAmt*0.12, kCamHz * 3.3, 0.63)
  kTurb4 = 1.12 + randi:k(0.15 + iLopeAmt*0.13, kCamHz * 3.9, 0.77)
  kTurb6 = 0.89 + randi:k(0.14 + iLopeAmt*0.12, kCamHz * 2.7, 0.89)
  kTurb2 = 1.14 + randi:k(0.15 + iLopeAmt*0.13, kCamHz * 4.1, 0.93)

  aBankL = dcblock2(aCyl1*kTurb1 + aCyl4*kTurb3 + aCyl3*kTurb5 + aCyl7*kTurb7)
  aBankR = dcblock2(aCyl8*kTurb8 + aCyl6*kTurb4 + aCyl5*kTurb6 + aCyl2*kTurb2)

  ; Short primary header tube acoustic reflections (~75cm steel primaries, no mid-RPM notch)
  aBufL  delayr 0.015
  aTapL  deltap 0.0023 - kRpmNorm * 0.0005
  aFiltL butterlp aTapL, 1200.0 + kRpmNorm * 1400.0
         delayw aBankL + aFiltL * 0.30

  aBufR  delayr 0.015
  aTapR  deltap 0.0027 - kRpmNorm * 0.0006
  aFiltR butterlp aTapR, 1250.0 + kRpmNorm * 1450.0
         delayw aBankR + aFiltR * 0.28

  ; H-pipe crossover mixes both banks cleanly without comb holes
  aPipeMix = (aBankL + aBankR) * 0.72 + (aFiltL + aFiltR) * 0.28

  ; Warm asymmetric exhaust gas saturation
  aDrive = aPipeMix * (1.35 + iLoad * 1.15 + kRpmNorm * 0.35)
  aSat   = tanh(aDrive + 0.14) - tanh(0.14)
  aSat   = dcblock2(aSat)

  ; Pulsing 4-barrel carbureted air intake & tailpipe rush driven by live cylinder envelope
  aEnv   follow2 abs(aBankL + aBankR), 0.003, 0.024
  aPink1 pinkish 1.0, 0, 20
  aPink2 noise 0.5, 0.0
  aAirSrc = aPink1 * 0.78 + aPink2 * 0.22
  aAirLo  butterbp aAirSrc * (0.16 + aEnv * 2.1), 170.0 + kRpmNorm * 220.0, 160.0
  aAirMid butterbp aAirSrc * (0.12 + aEnv * 2.2), 540.0 + kRpmNorm * 780.0, 480.0
  aAirHi  butterlp butterhp(aAirSrc * (0.06 + aEnv * 1.8), 950.0), 2200.0 + kRpmNorm * 2000.0
  aAir    = aAirLo * 0.28 + aAirMid * (0.16 + iLoad * 0.28 + kRpmNorm * 0.14) + aAirHi * (0.04 + iLoad * 0.14 + kRpmNorm * 0.20)

  ; Overrun vacuum burble & irregular fuel pops on deceleration
  aBurble = 0
  if iOverrun > 0.5 then
    aPopTrig dust2 0.90, 16.0
    aPopTrig = aPopTrig * (0.35 + 0.65 * poscil:a(1.0, kCamHz * 2.0))
    aPopBody butterbp aPopTrig, 145.0, 95.0
    aPopSnap butterbp aPopTrig, 740.0, 480.0
    aBurble  = tanh((aPopBody * 1.6 + aPopSnap * 1.1) * 2.8) * 0.44
  endif

  ; Broadband muffler acoustic EQ (smooth progressive roar from deep idle thump to screaming top-end)
  aRawMix  = aSat + aAir + aBurble
  aClean   butterhp aRawMix, 38.0
  aWarm    pareq aClean, 85.0 + kRpmNorm * 45.0, 1.95 - kRpmNorm * 0.80, 0.70, 1    ; Deep chest at idle, tighter at peak
  aScoop   pareq aWarm, 290.0 + kRpmNorm * 100.0, 0.80, 0.90, 0
  aGrowl   pareq aScoop, 460.0 + kRpmNorm * 620.0, 1.15 + kRpmNorm * 0.75 + iLoad * 0.25, 0.72, 0
  aTop     butterlp aGrowl, 950.0 + kRpmNorm * 2850.0 + iLoad * 750.0

  ; Subtle underbody & asphalt reflection
  aRevL, aRevR reverbsc aTop, aTop, 0.16, 1900.0
  aOut = aTop * 0.92 + aRevL * 0.08
  aOut = tanh(aOut * 1.05) * 0.85

  out aOut
endin
</CsInstruments>
<CsScore>
i 1 0 3.0 3960.0 0.88 0.15 0.0
e
</CsScore>
</CsoundSynthesizer>
