package audio

import (
	"math"
	"math/cmplx"

	"gonum.org/v1/gonum/dsp/fourier"
)

const fftSize = 2048

type energySample struct{ time, value float64 }

type detector struct {
	history                        []energySample
	onsets                         []float64
	lastOnset, lastTime            float64
	previous, before, previousTime float64
	candidate                      float64
	confirmations                  int
	fft                            *fourier.FFT
	window                         []float64
	previousSpectrum               []float64
}

func newDetector() *detector {
	d := &detector{
		lastOnset: math.Inf(-1), lastTime: math.Inf(-1),
		fft: fourier.NewFFT(fftSize), window: make([]float64, fftSize),
	}
	for i := range d.window {
		d.window[i] = 0.5 - 0.5*math.Cos(2*math.Pi*float64(i)/float64(fftSize))
	}
	return d
}

func (d *detector) spectrum(samples []float64, rate int, focus string) (float64, int) {
	windowed := make([]float64, fftSize)
	power := 0.0
	for i, sample := range samples {
		windowed[i] = sample * d.window[i]
		power += sample * sample
	}
	level := 0
	if power > 0 {
		level = int(math.Round(math.Max(0, math.Min(1, (10*math.Log10(power/fftSize)+60)/48)) * 100))
	}
	bins := d.fft.Coefficients(nil, windowed)
	low, high := 40.0, 5000.0
	if focus == "kick" {
		high = 180
	} else if focus == "snare" {
		low = 700
	}
	from := int(math.Max(1, math.Ceil(low*fftSize/float64(rate))))
	to := int(math.Min(float64(len(bins)-1), math.Floor(high*fftSize/float64(rate))))
	flux := 0.0
	if d.previousSpectrum == nil {
		d.previousSpectrum = make([]float64, len(bins))
	} else {
		for i := from; i <= to; i++ {
			magnitude := math.Log1p(cmplx.Abs(bins[i]) / float64(fftSize) / 0.001)
			flux += math.Max(0, magnitude-d.previousSpectrum[i])
		}
	}
	for i := from; i <= to; i++ {
		d.previousSpectrum[i] = math.Log1p(cmplx.Abs(bins[i]) / float64(fftSize) / 0.001)
	}
	return flux / float64(to-from+1), level
}

func (d *detector) sample(t, energy, reference float64) float64 {
	if math.IsNaN(t) || math.IsInf(t, 0) || math.IsNaN(energy) || math.IsInf(energy, 0) || energy < 0 {
		return 0
	}
	if t <= d.lastTime || t-d.lastTime > 2000 {
		d.history, d.onsets = nil, nil
		d.previous, d.before, d.lastOnset, d.confirmations = 0, 0, math.Inf(-1), 0
	}
	d.lastTime = t
	first := 0
	for first < len(d.history) && t-d.history[first].time >= 1000 {
		first++
	}
	d.history = d.history[first:]
	baseline, deviation := 0.0, 0.0
	for _, s := range d.history {
		baseline += s.value
	}
	baseline /= math.Max(1, float64(len(d.history)))
	for _, s := range d.history {
		deviation += (s.value - baseline) * (s.value - baseline)
	}
	deviation = math.Sqrt(deviation / math.Max(1, float64(len(d.history))))
	onset := len(d.history) >= 10 && d.previous > math.Max(0.003, baseline+deviation*0.8) &&
		d.previous > d.before && d.previous >= energy && d.previousTime-d.lastOnset >= 120
	d.history = append(d.history, energySample{t, energy})
	d.before, d.previous = d.previous, energy
	onsetTime := d.previousTime
	d.previousTime = t
	if t-d.lastOnset > 4000 {
		d.onsets, d.confirmations = nil, 0
	}
	if !onset {
		return 0
	}
	d.lastOnset = onsetTime
	first = 0
	for first < len(d.onsets) && t-d.onsets[first] >= 16000 {
		first++
	}
	d.onsets = append(d.onsets[first:], onsetTime)
	if len(d.onsets) > 48 {
		d.onsets = d.onsets[len(d.onsets)-48:]
	}
	bpm := estimateTempo(d.onsets, reference)
	if bpm == 0 {
		d.confirmations = 0
		return 0
	}
	if math.Abs(bpm-d.candidate) <= 3 {
		d.confirmations++
	} else {
		d.confirmations = 1
	}
	d.candidate = bpm
	if d.confirmations >= 3 {
		return bpm
	}
	return 0
}

func estimateTempo(onsets []float64, reference float64) float64 {
	if len(onsets) < 6 || onsets[len(onsets)-1]-onsets[0] < 2500 {
		return 0
	}
	var pairs []float64
	candidates := make(map[int]float64)
	for i, t := range onsets {
		for _, next := range onsets[i+1:] {
			interval := next - t
			pairs = append(pairs, interval)
			for beats := 1; beats <= 4; beats++ {
				bpm := 60000 * float64(beats) / interval
				if bpm >= 25 && bpm <= 500 {
					candidates[int(math.Round(bpm*2))] = bpm
				}
			}
		}
	}
	if reference <= 0 || math.IsNaN(reference) || math.IsInf(reference, 0) {
		reference = 120
	}
	best, bestScore := 0.0, math.Inf(-1)
	for _, bpm := range candidates {
		period := 60000 / bpm
		x, y := 0.0, 0.0
		for _, t := range onsets {
			phase := (t - onsets[0]) / period * 2 * math.Pi
			x, y = x+math.Cos(phase), y+math.Sin(phase)
		}
		coherence := math.Hypot(x, y) / float64(len(onsets))
		if coherence < 0.75 {
			continue
		}
		supported, matches, distanceSum := 0, 0, 0.0
		for _, t := range onsets {
			neighbours := 0
			for _, other := range onsets {
				beats := math.Abs(other-t) / period
				distance := math.Abs(beats - math.Round(beats))
				if beats >= 0.8 && beats <= 4.2 && distance < 0.1 {
					neighbours++
					distanceSum += distance
				}
			}
			if neighbours >= 2 {
				supported++
			}
			matches += neighbours
		}
		if float64(supported)/float64(len(onsets)) < 0.7 || matches < len(onsets)*2 {
			continue
		}
		score := coherence + float64(supported)/float64(len(onsets)) - distanceSum/float64(matches) -
			0.12*math.Abs(math.Log2(bpm/reference))
		if score > bestScore {
			best, bestScore = bpm, score
		}
	}
	if best == 0 {
		return 0
	}
	totalTime, totalBeats := 0.0, 0.0
	for _, interval := range pairs {
		beats := interval * best / 60000
		rounded := math.Round(beats)
		if rounded >= 1 && rounded <= 4 && math.Abs(beats-rounded) < 0.1 {
			totalTime += interval
			totalBeats += rounded
		}
	}
	bpm := math.Round(60000 * totalBeats / totalTime)
	for bpm < 50 {
		bpm *= 2
	}
	for bpm > 180 {
		bpm /= 2
	}
	return math.Round(bpm)
}
