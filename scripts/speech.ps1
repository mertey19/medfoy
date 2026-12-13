$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Speech
$folder = Join-Path (Get-Location).Path 'tmp\pdfs'
$voice = New-Object System.Speech.Synthesis.SpeechSynthesizer
$voice.Rate = -1
$sentences = @('The blue mountain is covered with snow.', 'The summer garden is full of flowers.', 'The blue mountain is covered with snow.')
try {
  for ($i=0; $i -lt 3; $i++) {
    $voice.SetOutputToWaveFile((Join-Path $folder ("voice-" + $i + ".wav")))
    $voice.Speak($sentences[$i])
    $voice.SetOutputToNull()
  }
} finally { $voice.Dispose() }
python scripts/voice.py
