import { readFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

// Load config globally
let globalConfig = null;

function loadConfig() {
  if (globalConfig) return globalConfig;
  
  try {
    const configPath = join(process.cwd(), 'config.json');
    const configText = readFileSync(configPath, 'utf8');
    globalConfig = JSON.parse(configText);
    return globalConfig;
  } catch (error) {
    console.warn(`⚠️ Could not load config.json: ${error.message}`);
    // Return default config
    return {
      audioConfig: {
        normalize: true,
        normalizePeak: 0.9,
        trimSilence: true,
        silenceThreshold: 0.002,
        silenceMinSamples: 480
      }
    };
  }
}

const config = loadConfig();

/**
 * Normalize audio peak to target level
 * Uses config value if available
 */
export function normalizePeak(f32, target = null) {
  // Use config value or provided value or default
  const targetLevel = target ?? config.audioConfig?.normalizePeak ?? 0.9;
  
  if (!f32?.length) return;
  let max = 1e-9;
  for (let i = 0; i < f32.length; i++) {
    max = Math.max(max, Math.abs(f32[i]));
  }

  const g = Math.min(4, targetLevel / max);
  if (g < 1) {
    for (let i = 0; i < f32.length; i++) {
      f32[i] *= g;
    }
  }
}

/**
 * Trim silence from audio
 * Uses config values if available
 */
export function trimSilence(f32, thresh = null, minSamples = null) {
  // Use config values or provided values or defaults
  const threshold = thresh ?? config.audioConfig?.silenceThreshold ?? 0.002;
  const minSamps = minSamples ?? config.audioConfig?.silenceMinSamples ?? 480;
  
  let s = 0, e = f32.length - 1;
  while (s < e && Math.abs(f32[s]) < threshold) s++;
  while (e > s && Math.abs(f32[e]) < threshold) e--;
  s = Math.max(0, s - minSamps);
  e = Math.min(f32.length, e + minSamps);
  return f32.slice(s, e);
}

/**
 * Apply simple EQ to reduce low-frequency rumble
 */
export function simpleLowPassFilter(audioData, cutoffFreq = 50, sampleRate = 22050) {
  if (!audioData || audioData.length < 2) return audioData;
  
  // Simple first-order low-pass filter
  const alpha = 2.0 * Math.PI * cutoffFreq / sampleRate / (1 + 2.0 * Math.PI * cutoffFreq / sampleRate);
  
  const filtered = new Float32Array(audioData.length);
  filtered[0] = audioData[0];
  
  for (let i = 1; i < audioData.length; i++) {
    filtered[i] = alpha * audioData[i] + (1 - alpha) * filtered[i - 1];
  }
  
  return filtered;
}

/**
 * Main post-process function
 * Can be imported and called from CLI
 */
export function postProcessAudio(audioData) {
  if (!audioData || typeof audioData !== 'object') {
    return audioData;
  }

  let processed = new Float32Array(audioData);
  
  // Apply config-based processing
  if (config.audioConfig?.normalize) {
    normalizePeak(processed);
  }
  
  if (config.audioConfig?.trimSilence) {
    processed = trimSilence(processed);
  }

  return processed;
}

// Default export
export default postProcessAudio;
