<CsoundSynthesizer>
<CsOptions>
-d -m0 -W -f --sample-rate=44100 --ksmps=16 -o /app/applet/public/audio/_raw_tire_screech.wav
</CsOptions>
<CsInstruments>
sr = 44100
ksmps = 16
nchnls = 1
0dbfs = 1.0

instr 1 ; Modal Stick-Slip Rubber Tire Screech Loop
  aPink pinkish 1.0, 0, 20
  aGrit dust2 0.45, 440.0
  aExc  butterhp (aPink * 0.65 + aGrit * 0.35), 340.0

  kWob1 lfo 22.0, 14.5, 0
  kWob2 jitter 34.0, 7.5, 25.0
  kMod  = 1.0 + (kWob1 + kWob2) * 0.0014

  aM1 mode aExc, 790.0 * kMod, 26.0
  aM2 mode aExc, 1150.0 * kMod, 32.0
  aM3 mode aExc, 1590.0 * kMod, 36.0
  aM4 mode aExc, 2240.0 * kMod, 28.0
  aScrub butterbp aExc, 620.0, 360.0

  aSqueal = (aM1 * 0.90 + aM2 * 1.35 + aM3 * 1.05 + aM4 * 0.55) + aScrub * 0.28
  aSqueal = tanh(aSqueal * 1.75) * 0.72
  aOut    butterhp aSqueal, 290.0
  out aOut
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
</CsInstruments>
<CsScore>
i 1 0 3.0
e
</CsScore>
</CsoundSynthesizer>
