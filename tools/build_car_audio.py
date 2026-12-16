import math
import os
import struct
import subprocess
import tempfile
import wave
import numpy as np

SAMPLE_RATE = 44100
OUT_DIR = os.path.abspath("public/audio")
SCRIPTS_CSD_DIR = os.path.abspath("scripts/csound")

# Acoustic 426 Hemi Cross-Plane V8 Csound Synthesizer:
# - Uses physical biphasic combustion-blowdown + exhaust wave rarefaction impulse per cylinder
# - Staggered dual-bank firing order (1-8-4-3-6-5-7-2) with header delay waveguides (no organ sine hum!)
# - Broadband low-Q muffler shelf shaping instead of narrow resonant synth honks
V8_CSD = r"""<CsoundSynthesizer>
<CsOptions>
-d -m0 -W -f --sample-rate=44100 --ksmps=8 -o {out_wav}
</CsOptions>
<CsInstruments>
sr = 44100
ksmps = 8
nchnls = 1
0dbfs = 1.0

; 23.2 ms (1024 samples @ 44100 Hz) synthetic metallic IR for 4-into-1 header + 3" chambered muffler
giExhaustIR ftgen 1, 0, 1024, -7, 1.0, 12, 0.0, 98, 0.0, 4, -0.62, 10, 0.0, 110, 0.0, 4, 0.48, 10, 0.0, 130, 0.0, 4, -0.36, 10, 0.0, 150, 0.0, 4, 0.26, 10, 0.0, 168, 0.0, 4, -0.18, 10, 0.0, 180, 0.0, 4, 0.11, 10, 0.0, 92, 0.0

opcode HemiBlowdownPulse, a, akkkk
  aphs, kPhaseOff, kRise, kDecay, kRare xin
  ap = aphs - kPhaseOff
  ap = ap - floor(ap)
  aRise = 1.0 - exp(-ap * kRise)
  aBlow = exp(-ap * kDecay)
  aDip  = 0.38 * exp(-ap * (kDecay * 0.42)) * sin(ap * 6.2831853 * kRare)
  aPulse = aRise * (aBlow - aDip)
  xout aPulse
endop

instr 1 ; 426 Hemi Cross-Plane V8 Multi-Bank Acoustic Engine Loop (On-Load / Off-Load with ftconv Convolution)
  iDur      = p3
  iRpm      = p4
  iLoad     = p5   ; on-load vs off-load intensity
  iLopeAmt  = p6   ; cam lope intensity
  iOverrun  = p7   ; 1.0 for closed-throttle decel burble / vacuum

  kCamHz    = iRpm / 120.0
  kRpmNorm  = limit((iRpm - 750.0) / 4800.0, 0.0, 1.0)

  aphs      phasor kCamHz
  kLopeSway poscil iLopeAmt * 0.032, kCamHz, -1

  kRise     = 42.0 + kRpmNorm * 95.0 + iLoad * 24.0
  kDecay    = 10.5 + kRpmNorm * 12.0 - iLoad * 1.4
  kRare     = 1.55 + kRpmNorm * 1.15

  aCyl1 HemiBlowdownPulse aphs, 0.000,                   kRise, kDecay,        kRare
  aCyl8 HemiBlowdownPulse aphs, 0.125 + kLopeSway*0.25,  kRise*0.95, kDecay*1.04, kRare*0.97
  aCyl4 HemiBlowdownPulse aphs, 0.250,                   kRise*1.03, kDecay*0.96, kRare*1.03
  aCyl3 HemiBlowdownPulse aphs, 0.375 - kLopeSway*0.20,  kRise*0.92, kDecay*1.06, kRare*0.94
  aCyl6 HemiBlowdownPulse aphs, 0.500,                   kRise*1.04, kDecay*0.95, kRare*1.04
  aCyl5 HemiBlowdownPulse aphs, 0.625 + kLopeSway*0.18,  kRise*0.97, kDecay*1.01, kRare*0.99
  aCyl7 HemiBlowdownPulse aphs, 0.750,                   kRise*1.01, kDecay*0.98, kRare*1.01
  aCyl2 HemiBlowdownPulse aphs, 0.875 - kLopeSway*0.22,  kRise*0.94, kDecay*1.03, kRare*0.96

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

  aBufL  delayr 0.015
  aTapL  deltap 0.0023 - kRpmNorm * 0.0005
  aFiltL butterlp aTapL, 1200.0 + kRpmNorm * 1400.0
         delayw aBankL + aFiltL * 0.30

  aBufR  delayr 0.015
  aTapR  deltap 0.0027 - kRpmNorm * 0.0006
  aFiltR butterlp aTapR, 1250.0 + kRpmNorm * 1450.0
         delayw aBankR + aFiltR * 0.28

  aPipeMix = (aBankL + aBankR) * 0.72 + (aFiltL + aFiltR) * 0.28

  iSatBias = (iOverrun > 0.5 ? 0.06 : 0.18)
  aDrive = aPipeMix * (1.38 + iLoad * 1.25 + kRpmNorm * 0.40)
  aSat   = tanh(aDrive + iSatBias) - tanh(iSatBias)
  if iOverrun < 0.5 then
    aSat = aSat + 0.26 * tanh(aPipeMix * (2.6 + iLoad * 1.1))
  endif
  aSat   = dcblock2(aSat)

  aEnv   follow2 abs(aBankL + aBankR), 0.003, 0.024
  aPink1 pinkish 1.0, 0, 20
  aPink2 noise 0.5, 0.0
  aAirSrc = aPink1 * 0.78 + aPink2 * 0.22
  aAirLo  butterbp aAirSrc * (0.16 + aEnv * 2.1), 170.0 + kRpmNorm * 220.0, 160.0
  aAirMid butterbp aAirSrc * (0.12 + aEnv * 2.2), 540.0 + kRpmNorm * 780.0, 480.0
  aAirHi  butterlp butterhp(aAirSrc * (0.06 + aEnv * 1.8), 950.0), 2200.0 + kRpmNorm * 2000.0
  
  iAirMix = (iOverrun > 0.5 ? 0.25 : 1.15)
  aAir    = (aAirLo * 0.28 + aAirMid * (0.16 + iLoad * 0.28 + kRpmNorm * 0.14) + aAirHi * (0.04 + iLoad * 0.14 + kRpmNorm * 0.20)) * iAirMix

  aBurble = 0
  if iOverrun > 0.5 then
    aPopTrig dust2 1.15, 22.0
    aPopTrig = aPopTrig * (0.45 + 0.55 * poscil:a(1.0, kCamHz * 2.2))
    aPopBody butterbp aPopTrig, 135.0, 85.0
    aPopSnap butterbp aPopTrig, 680.0, 420.0
    aBurble  = tanh((aPopBody * 1.8 + aPopSnap * 1.3) * 3.2) * 0.58
  endif

  aRawMix  = aSat + aAir + aBurble
  if iOverrun > 0.5 then
    aRawMix butterlp aRawMix, 1600.0
  endif

  aClean   butterhp aRawMix, 38.0
  aWarm    pareq aClean, 85.0 + kRpmNorm * 45.0, 1.95 - kRpmNorm * 0.80, 0.70, 1
  aScoop   pareq aWarm, 290.0 + kRpmNorm * 100.0, 0.80, 0.90, 0
  aGrowl   pareq aScoop, 460.0 + kRpmNorm * 620.0, 1.15 + kRpmNorm * 0.75 + iLoad * 0.25, 0.72, 0
  aTop     butterlp aGrowl, 950.0 + kRpmNorm * 2850.0 + iLoad * 750.0

  aConv ftconv aTop, giExhaustIR, 512
  aConv = aConv * 0.38
  aExhaustMix = aTop * 0.70 + aConv * 0.30

  aRevL, aRevR reverbsc aExhaustMix, aExhaustMix, 0.16, 1900.0
  aOut = aExhaustMix * 0.92 + aRevL * 0.08
  aOut = tanh(aOut * 1.05) * 0.85

  out aOut
endin
</CsInstruments>
<CsScore>
i 1 0 {dur} {rpm} {load} {lope} {overrun}
e
</CsScore>
</CsoundSynthesizer>
"""

ENV_AND_TIRE_CSD = r"""<CsoundSynthesizer>
<CsOptions>
-d -m0 -W -f --sample-rate=44100 --ksmps=16 -o {out_wav}
</CsOptions>
<CsInstruments>
sr = 44100
ksmps = 16
nchnls = 1
0dbfs = 1.0

instr 1 ; Pre-Slip Grip-Limit Rubber Tire Chirp Loop (Chaotic FM Pink Noise + Short Granular Envelopes)
  aPink1 pinkish 1.0, 0, 20
  aPink2 pinkish 1.0, 0, 21
  kJit1  jitter 1.0, 32.0, 88.0
  kJit2  jitter 1.0, 14.0, 42.0
  kCenter = limit(1050.0 + (kJit1 * 0.65 + kJit2 * 0.35) * 400.0, 650.0, 1450.0)

  aFreqFM   = limit(kCenter + aPink1 * 320.0, 650.0, 1450.0)
  aFM1      poscil 1.0, aFreqFM
  aBandFM   butterbp aPink2, kCenter, 240.0
  aRawChirp = aFM1 * 0.42 + aBandFM * 1.15

  aTrig1    dust2 1.0, 58.0
  aTrig2    dust2 0.85, 112.0
  aEnv1     follow2 abs(aTrig1), 0.0015, 0.016
  aEnv2     follow2 abs(aTrig2), 0.0012, 0.011
  aGrainEnv = limit(0.18 + (aEnv1 * 2.8 + aEnv2 * 2.1), 0.12, 1.0)

  aChirp    = tanh(aRawChirp * aGrainEnv * 1.45) * 0.72
  aOut      butterlp butterhp(aChirp, 420.0), 3400.0
  out aOut * 0.85
endin

instr 2 ; Asphalt Tire Rolling & Chassis Road Hum Loop
  aPink  pinkish 1.0, 0, 20
  aGrain dust2 0.32, 85.0
  aLow   butterlp aPink + aGrain * 0.45, 195.0
  aLow   butterhp aLow, 42.0
  aMid   butterbp aPink, 340.0, 240.0
  aMix   = aLow * 0.82 + aMid * 0.24
  out tanh(aMix * 1.3) * 0.80
endin

instr 3 ; High-Speed Aerodynamic Cockpit Wind Rush Loop
  aPink  pinkish 1.0, 0, 20
  kSway  jitter 0.22, 1.4, 4.2
  aWind1 butterbp aPink, 360.0 * (1.0 + kSway * 0.18), 280.0
  aWind2 butterbp aPink, 920.0 * (1.0 + kSway * 0.12), 680.0
  aWind3 butterlp butterhp(aPink, 1100.0), 2600.0
  aMix   = aWind1 * 0.52 + aWind2 * 0.36 + aWind3 * 0.18
  out aMix * 0.85
endin

instr 4 ; Off-Road Gravel Crunch & Rumble Curb Chatter Loop
  aPink  pinkish 1.0, 0, 20
  aPeb1  dust2 0.85, 165.0
  aPeb2  dust2 0.70, 520.0
  aThump butterbp aPink + aPeb1, 105.0, 75.0
  aCrack butterbp aPeb1 * 0.7 + aPeb2 * 0.5 + aPink * 0.25, 1250.0, 950.0
  aGrit  butterbp aPeb2, 2600.0, 1400.0
  aMix   = tanh((aThump * 1.15 + aCrack * 0.75 + aGrit * 0.45) * 1.65)
  out butterhp(aMix, 42.0) * 0.82
endin

instr 5 ; Intense Rubber-Tearing-Asphalt Tire Skid Loop (8 Stochastic Narrow Bands + Tape Saturation)
  aPink1 pinkish 1.0, 0, 20
  aPink2 pinkish 1.0, 0, 23
  aGrit  dust2 0.48, 520.0
  aExc   butterhp (aPink1 * 0.55 + aPink2 * 0.25 + aGrit * 0.20), 260.0

  kJ1 jitter 0.055, 9.0, 27.0
  kJ2 jitter 0.055, 11.0, 31.0
  kJ3 jitter 0.055, 13.0, 37.0
  kJ4 jitter 0.055, 15.0, 41.0
  kJ5 jitter 0.055, 17.0, 43.0
  kJ6 jitter 0.055, 19.0, 47.0
  kJ7 jitter 0.055, 21.0, 53.0
  kJ8 jitter 0.055, 23.0, 59.0

  aB1 butterbp aExc, 420.0  * (1.0 + kJ1), 46.0
  aB2 butterbp aExc, 585.0  * (1.0 + kJ2), 58.0
  aB3 butterbp aExc, 770.0  * (1.0 + kJ3), 68.0
  aB4 butterbp aExc, 990.0  * (1.0 + kJ4), 82.0
  aB5 butterbp aExc, 1260.0 * (1.0 + kJ5), 96.0
  aB6 butterbp aExc, 1580.0 * (1.0 + kJ6), 115.0
  aB7 butterbp aExc, 1960.0 * (1.0 + kJ7), 135.0
  aB8 butterbp aExc, 2450.0 * (1.0 + kJ8), 165.0

  aBufA delayr 0.008
  aD1   deltap3 0.0014 + jitter:k(0.0007, 14.0, 39.0)
  aD2   deltap3 0.0031 + jitter:k(0.0009, 18.0, 46.0)
        delayw (aB1 * 1.15 + aB2 * 1.25 + aB3 * 1.35 + aB4 * 1.30)

  aBufB delayr 0.008
  aD3   deltap3 0.0019 + jitter:k(0.0008, 16.0, 42.0)
  aD4   deltap3 0.0037 + jitter:k(0.0010, 22.0, 54.0)
        delayw (aB5 * 1.20 + aB6 * 1.05 + aB7 * 0.85 + aB8 * 0.65)

  aTorn = (aD1 * 0.52 + aD2 * 0.48) + (aD3 * 0.50 + aD4 * 0.50) + butterbp(aExc, 650.0, 380.0) * 0.30
  aTape = tanh(aTorn * 1.48 + 0.04) - tanh(0.04)
  aOut  butterlp butterhp(aTape, 260.0), 4200.0
  out aOut * 0.78
endin
</CsInstruments>
<CsScore>
{score_line}
e
</CsScore>
</CsoundSynthesizer>
"""

SFX_CSD = r"""<CsoundSynthesizer>
<CsOptions>
-d -m0 -W -f --sample-rate=44100 --ksmps=16 -o {out_wav}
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
{score_line}
e
</CsScore>
</CsoundSynthesizer>
"""


def run_csound(csd_text: str, out_wav: str):
    with tempfile.NamedTemporaryFile("w", suffix=".csd", delete=False) as tf:
        tf.write(csd_text)
        csd_path = tf.name
    try:
        subprocess.run(["csound", "-d", "-m0", csd_path], check=True)
    finally:
        if os.path.exists(csd_path):
            os.remove(csd_path)
    if not os.path.exists(out_wav):
        raise RuntimeError(f"Csound failed to create {out_wav}")


def read_wav_mono(path: str) -> np.ndarray:
    with open(path, "rb") as f:
        raw = f.read()
    pos = 12
    audio_fmt = 1
    bits = 16
    data_bytes = b""
    while pos + 8 <= len(raw):
        cid = raw[pos : pos + 4]
        csz = struct.unpack("<I", raw[pos + 4 : pos + 8])[0]
        cdata = raw[pos + 8 : pos + 8 + csz]
        if cid == b"fmt ":
            audio_fmt, _ch, _sr, _br, _ba, bits = struct.unpack("<HHIIHH", cdata[:16])
        elif cid == b"data":
            data_bytes = cdata
        pos += 8 + csz + (csz & 1)
    if audio_fmt == 3 and bits == 32:
        return np.frombuffer(data_bytes, dtype=np.float32).astype(np.float64)
    return np.frombuffer(data_bytes, dtype=np.int16).astype(np.float64) / 32768.0


def write_wav_mono(path: str, samples: np.ndarray, peak_target: float = 0.86):
    samples = samples - np.mean(samples)
    peak = float(np.max(np.abs(samples)))
    if peak > 1e-6:
        samples = samples * (peak_target / peak)
    pcm = np.clip(np.round(samples * 32767.0), -32768, 32767).astype(np.int16)
    with wave.open(path, "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(SAMPLE_RATE)
        wf.writeframes(pcm.tobytes())


def make_phase_locked_loop(raw_path: str, out_path: str, loop_sec: float, overlap_cam_cycles: int, cam_hz: float):
    data = read_wav_mono(raw_path)
    warmup = int(round(round(0.90 * cam_hz) / cam_hz * SAMPLE_RATE))
    loop_n = int(round(loop_sec * SAMPLE_RATE))
    overlap_sec = overlap_cam_cycles / cam_hz
    ov_n = int(round(overlap_sec * SAMPLE_RATE))

    body = data[warmup : warmup + loop_n].copy()
    tail = data[warmup + loop_n : warmup + loop_n + ov_n].copy()
    if len(tail) == ov_n and len(body) >= ov_n:
        t = np.linspace(0.0, math.pi * 0.5, ov_n, endpoint=False)
        body[:ov_n] = body[:ov_n] * np.sin(t) + tail * np.cos(t)

    write_wav_mono(out_path, body, peak_target=0.84)
    seam_diff = abs(float(body[0] - body[-1]))
    print(f"Loop {os.path.basename(out_path)}: {len(body)} samples ({len(body)/SAMPLE_RATE:.3f}s), seam_delta={seam_diff:.5f}")


def make_crossfaded_loop(raw_path: str, out_path: str, loop_sec: float, xfade_sec: float = 0.25):
    data = read_wav_mono(raw_path)
    warmup = int(round(0.45 * SAMPLE_RATE))
    loop_n = int(round(loop_sec * SAMPLE_RATE))
    xf_n = int(round(xfade_sec * SAMPLE_RATE))

    body = data[warmup : warmup + loop_n].copy()
    tail = data[warmup + loop_n : warmup + loop_n + xf_n].copy()
    t = np.linspace(0.0, math.pi * 0.5, xf_n, endpoint=False)
    body[:xf_n] = body[:xf_n] * np.sin(t) + tail * np.cos(t)
    write_wav_mono(out_path, body, peak_target=0.80)


def main():
    os.makedirs(OUT_DIR, exist_ok=True)
    os.makedirs(SCRIPTS_CSD_DIR, exist_ok=True)

    # 1. Seven Phase-Locked 426 Hemi V8 Dual Stem Pairs (On-Load & Off-Load)
    rpm_specs = [
        # (rpm, lope, dur, cam_cycles, overlap_cycles)
        (840.0,  1.00, 3.60, 14, 2),
        (1400.0, 0.56, 3.40, 21, 3),
        (2100.0, 0.32, 3.20, 28, 4),
        (2900.0, 0.22, 3.30, 58, 5),
        (3700.0, 0.16, 3.30, 74, 6),
        (4500.0, 0.12, 3.00, 60, 7),
        (5400.0, 0.10, 3.00, 72, 8),
    ]
    engine_bands = []
    for rpm, lope, dur, cam_cycles, ov_cycles in rpm_specs:
        cam_hz = rpm / 120.0
        loop_sec = cam_cycles / cam_hz
        rpm_int = int(rpm)
        rpm_norm = (rpm - 840.0) / (5400.0 - 840.0)
        on_load = 0.42 + 0.54 * rpm_norm
        engine_bands.append((f"v8_on_{rpm_int}.wav",  rpm, on_load, lope, 0.0, dur, loop_sec, ov_cycles))
        engine_bands.append((f"v8_off_{rpm_int}.wav", rpm, 0.10,    lope, 1.0, dur, loop_sec, ov_cycles))

    for fname, rpm, load, lope, overrun, dur, loop_sec, ov_cycles in engine_bands:
        raw_wav = os.path.join(OUT_DIR, "_raw_" + fname)
        out_wav = os.path.join(OUT_DIR, fname)
        csd = V8_CSD.format(
            out_wav=raw_wav, dur=dur, rpm=rpm, load=load, lope=lope, overrun=overrun
        )
        with open(os.path.join(SCRIPTS_CSD_DIR, fname.replace(".wav", ".csd")), "w") as f:
            f.write(csd)
        run_csound(csd, raw_wav)
        make_phase_locked_loop(raw_wav, out_wav, loop_sec, ov_cycles, rpm / 120.0)
        os.remove(raw_wav)

    # 2. Tire Chirp + Tire Skid + Road Rolling + Cockpit Wind + Off-Road Gravel/Curb Loops
    env_loops = [
        ("tire_chirp.wav", "i 1 0 3.0", 1.80),
        ("tire_skid.wav", "i 5 0 3.2", 2.00),
        ("road_roll.wav", "i 2 0 3.2", 2.00),
        ("wind_rush.wav", "i 3 0 3.2", 2.00),
        ("gravel_curb.wav", "i 4 0 3.0", 1.80),
    ]
    for fname, score_line, loop_sec in env_loops:
        raw_wav = os.path.join(OUT_DIR, "_raw_" + fname)
        out_wav = os.path.join(OUT_DIR, fname)
        csd = ENV_AND_TIRE_CSD.format(out_wav=raw_wav, score_line=score_line)
        with open(os.path.join(SCRIPTS_CSD_DIR, fname.replace(".wav", ".csd")), "w") as f:
            f.write(csd)
        run_csound(csd, raw_wav)
        make_crossfaded_loop(raw_wav, out_wav, loop_sec=loop_sec, xfade_sec=0.25)
        os.remove(raw_wav)

    # 3. Exhaust Pop Variations + Upshift Bark + Starter + Vehicle/Race SFX
    sfx_jobs = [
        ("exhaust_pop1.wav", "i 2 0 0.40 540.0 0.085", 0.82),
        ("exhaust_pop2.wav", "i 2 0 0.36 690.0 0.060", 0.80),
        ("exhaust_pop3.wav", "i 2 0 0.44 460.0 0.115", 0.84),
        ("upshift_bark.wav", "i 4 0 0.24", 0.82),
        ("gear_shift.wav", "i 5 0 0.18", 0.80),
        ("horn.wav", "i 6 0 0.72", 0.82),
        ("impact_heavy.wav", "i 7 0 0.46", 0.88),
        ("impact_pole.wav", "i 8 0 0.56", 0.86),
        ("impact_stake.wav", "i 9 0 0.24", 0.82),
        ("countdown_beep.wav", "i 10 0 0.22 560.0 0.48", 0.76),
        ("countdown_go.wav", "i 10 0 0.48 880.0 0.35\ni 10 0 0.48 1174.66 0.35", 0.82),
        ("lap_chime.wav", "i 10 0 0.22 587.33 0.38\ni 10 0.09 0.24 880.0 0.38", 0.80),
        ("victory_chime.wav", "i 10 0 0.24 523.25 0.34\ni 10 0.09 0.24 659.25 0.34\ni 10 0.18 0.26 783.99 0.34\ni 10 0.27 0.40 1046.5 0.38", 0.82),
        ("turn_blinker.wav", "i 11 0 0.035", 0.74),
        ("engine_start.wav", "i 12 0 1.12", 0.85),
    ]
    for fname, score_line, norm_peak in sfx_jobs:
        out_wav = os.path.join(OUT_DIR, fname)
        csd = SFX_CSD.format(out_wav=out_wav, score_line=score_line)
        with open(os.path.join(SCRIPTS_CSD_DIR, fname.replace(".wav", ".csd")), "w") as f:
            f.write(csd)
        run_csound(csd, out_wav)
        write_wav_mono(out_wav, read_wav_mono(out_wav), peak_target=norm_peak)

    # Clean up obsolete v8_* filenames if present from earlier pass
    for legacy in ("v8_low.wav", "v8_mid.wav", "v8_high.wav", "exhaust_pop.wav"):
        lp = os.path.join(OUT_DIR, legacy)
        if os.path.exists(lp):
            os.remove(lp)

    print("ALL_CSOUND_AUDIO_GENERATED_SUCCESS")


if __name__ == "__main__":
    main()
