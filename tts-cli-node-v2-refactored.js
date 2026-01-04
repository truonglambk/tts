#!/usr/bin/env node

/**
 * Vietnamese TTS CLI Tool - V2 with Custom Input Directory Support
 *
 * CAN BE USED IN 2 WAYS:
 * 
 * 1. STANDALONE (CLI):
 *    node tts-cli-node-v2.js [inputDir] [outputDir]
 * 
 * 2. IMPORTED (as module):
 *    import { convertTTSFiles } from './tts-cli-node-v2.js'
 *    await convertTTSFiles('./input_split', './output')
 */

import fs from 'fs';
import path from 'path';
import { promisify } from 'util';
import ort from 'onnxruntime-node';

const readdir = promisify(fs.readdir);
const readFile = promisify(fs.readFile);
const writeFile = promisify(fs.writeFile);
const mkdir = promisify(fs.mkdir);

// ============================================================
// LOAD CONFIG
// ============================================================

const CONFIG_PATH = path.join(process.cwd(), 'config.json');

function loadConfig() {
  try {
    if (!fs.existsSync(CONFIG_PATH)) {
      console.warn(`⚠️ config.json not found at ${CONFIG_PATH}`);
      console.log(`📝 Using default config...\n`);

      return {
        voice: 'vi_VN-vais1000-low',
        speed: 1.0,
        pauseConfig: {
          commaMs: 80,
          periodMs: 300,
          questionMs: 300,
          exclamationMs: 300
        },
        chunkConfig: {
          maxLength: 150,
          minLength: 30
        },
        audioConfig: {
          normalize: true,
          normalizePeak: 0.9,
          trimSilence: true,
          silenceThreshold: 0.002,
          silenceMinSamples: 480
        }
      };
    }

    const configText = fs.readFileSync(CONFIG_PATH, 'utf8');
    const config = JSON.parse(configText);
    console.log(`✅ Loaded config from: ${CONFIG_PATH}\n`);
    return config;
  } catch (error) {
    console.error(`❌ Error loading config: ${error.message}`);
    process.exit(1);
  }
}

const appConfig = loadConfig();

// ============================================================
// PATHS & CONFIG
// ============================================================

// Support custom input/output directories via command line arguments
const INPUT_DIR = process.argv[2] || path.join(process.cwd(), 'input');
const OUTPUT_DIR = process.argv[3] || path.join(process.cwd(), 'output');
const MODELS_DIR = path.join(process.cwd(), 'models');

// Parse CLI args (override config.json if provided)
const args = process.argv.slice(4);
let voice = appConfig.voice;
let speed = appConfig.speed;

for (let i = 0; i < args.length; i++) {
  if (args[i] === '--voice' && args[i + 1]) voice = args[i + 1];
  if (args[i] === '--speed' && args[i + 1]) speed = parseFloat(args[i + 1]);
  if (args[i] === '--config' && args[i + 1]) {
    try {
      const customConfig = JSON.parse(fs.readFileSync(args[i + 1], 'utf8'));
      Object.assign(appConfig, customConfig);
      voice = customConfig.voice || voice;
      speed = customConfig.speed || speed;
      console.log(`✅ Loaded custom config from: ${args[i + 1]}\n`);
    } catch (err) {
      console.error(`❌ Error loading custom config: ${err.message}`);
    }
  }
}

// ============================================================
// IMPORT WEB-BASED MODULES
// ============================================================

let TextSplitterStream = null;
let RawAudio = null;
let PiperTTS = null;
let espeakModule = null;
let processTextForTTS = null;
let chunkText = null;
let processVietnameseText = null;
let postAudioProcess = null;

async function loadWebBasedModules() {
  console.log('📦 Loading web-based modules...\n');

  try {
    if (fs.existsSync(path.join(process.cwd(), 'lib', 'piper-tts.js'))) {
      const piperModule = await import('./lib/piper-tts.js');
      TextSplitterStream = piperModule.TextSplitterStream;
      RawAudio = piperModule.RawAudio;
      PiperTTS = piperModule.PiperTTS;
      console.log('✅ Loaded: piper-tts.js');
    } else {
      throw new Error('piper-tts.js not found in lib/');
    }

    if (fs.existsSync(path.join(process.cwd(), 'lib', 'phonemizer-espeak-ng.js'))) {
      try {
        espeakModule = await import('./lib/phonemizer-espeak-ng.js');
        console.log('✅ Loaded: phonemizer-espeak-ng.js');
      } catch (err) {
        console.warn('⚠️ Warning: Could not load espeak-ng:', err.message);
        espeakModule = null;
      }
    }

    if (fs.existsSync(path.join(process.cwd(), 'lib', 'text-cleaner.js'))) {
      const textCleanerModule = await import('./lib/text-cleaner.js');
      processTextForTTS = textCleanerModule.processTextForTTS;
      chunkText = textCleanerModule.chunkText;
      console.log('✅ Loaded: text-cleaner.js');
    } else {
      throw new Error('text-cleaner.js not found in lib/');
    }

    if (fs.existsSync(path.join(process.cwd(), 'lib', 'vietnamese-processor.js'))) {
      const vietnameseModule = await import('./lib/vietnamese-processor.js');
      processVietnameseText = vietnameseModule.default || vietnameseModule.processVietnameseText;
      console.log('✅ Loaded: vietnamese-processor.js');
    } else {
      throw new Error('vietnamese-processor.js not found in lib/');
    }

    if (fs.existsSync(path.join(process.cwd(), 'lib', 'postAudioProcess.js'))) {
      const postAudioProcessModule = await import('./lib/postAudioProcess.js');
      postAudioProcess = postAudioProcessModule.default || postAudioProcessModule.postProcessAudio;
      console.log('✅ Loaded: postAudioProcess.js');
    } else {
      throw new Error('postAudioProcess.js not found in lib/');
    }

    console.log('');
  } catch (error) {
    console.error(`\n❌ Fatal: ${error.message}`);
    process.exit(1);
  }
}

// ============================================================
// LOAD MODEL CONFIG
// ============================================================

let voiceConfig = null;
let useEspeak = false;

async function loadModelConfig(voiceName) {
  const configPath = path.join(MODELS_DIR, `${voiceName}.onnx.json`);
  if (!fs.existsSync(configPath)) {
    throw new Error(`Model config not found: ${configPath}`);
  }

  const configText = await readFile(configPath, 'utf8');
  const config = JSON.parse(configText);

  console.log(`📖 Model phoneme type: ${config.phoneme_type}`);
  if (config.phoneme_type === 'espeak') {
    useEspeak = true;
    console.log(`🔤 Espeak mode: Enabled`);
  } else {
    useEspeak = false;
    console.log(`🔤 Text mode: Character-by-character`);
  }

  return config;
}

// ============================================================
// LOAD ONNX MODEL
// ============================================================

async function loadOnnxModel(voiceName) {
  const modelPath = path.join(MODELS_DIR, `${voiceName}.onnx`);
  if (!fs.existsSync(modelPath)) {
    throw new Error(`Model not found: ${modelPath}`);
  }

  console.log(`📦 Loading ONNX model: ${voiceName}`);
  const session = await ort.InferenceSession.create(modelPath, {
    executionProviders: ['cpu'],
    enableProfiling: false
  });

  return session;
}

// ============================================================
// TEXT PROCESSING
// ============================================================

async function processText(text) {
  if (processTextForTTS) {
    return await processTextForTTS(text);
  }
  return text;
}

// ============================================================
// PHONEMIZATION
// ============================================================

async function textToPhonemes(text, config) {
  if (useEspeak && espeakModule) {
    try {
      const voice = config.espeak?.voice || 'vi';
      let phonemes;

      if (typeof espeakModule.phonemize === 'function') {
        phonemes = await espeakModule.phonemize(text, voice);
      } else if (espeakModule.default && typeof espeakModule.default.phonemize === 'function') {
        phonemes = await espeakModule.default.phonemize(text, voice);
      } else {
        phonemes = await espeakModule(text, voice);
      }

      if (phonemes) {
        if (typeof phonemes === 'string') {
          return Array.from(phonemes.normalize('NFD'));
        } else if (Array.isArray(phonemes)) {
          return phonemes.map(p => Array.from(String(p).normalize('NFD'))).flat();
        }
      }
    } catch (error) {
      console.warn(` ⚠️ espeak failed: ${error.message}`);
      useEspeak = false;
    }
  }

  const normalized = text.normalize('NFD');
  return Array.from(normalized);
}

// ============================================================
// PHONEME TO IDS
// ============================================================

function phonemesToIds(phonemes, config) {
  const map = config.phoneme_id_map;
  if (!map) {
    throw new Error('Phoneme ID map not found in config');
  }

  const hasSpecialTokens = '^' in map && '_' in map && '$' in map;

  if (!hasSpecialTokens) {
    const ids = [];
    for (const char of phonemes) {
      if (char in map) {
        const charIds = map[char];
        if (Array.isArray(charIds)) {
          ids.push(...charIds);
        } else {
          ids.push(charIds);
        }
      }
    }
    return ids;
  }

  const ids = [];
  const startToken = '^';
  const separator = '_';
  const endToken = '$';

  const startIds = map[startToken];
  if (Array.isArray(startIds)) {
    ids.push(...startIds);
  } else {
    ids.push(startIds);
  }

  const sepIds = map[separator];
  if (Array.isArray(sepIds)) {
    ids.push(...sepIds);
  } else {
    ids.push(sepIds);
  }

  for (const char of phonemes) {
    if (char in map) {
      const charIds = map[char];
      if (Array.isArray(charIds)) {
        ids.push(...charIds);
      } else {
        ids.push(charIds);
      }
    }

    if (Array.isArray(sepIds)) {
      ids.push(...sepIds);
    } else {
      ids.push(sepIds);
    }
  }

  const endIds = map[endToken];
  if (Array.isArray(endIds)) {
    ids.push(...endIds);
  } else {
    ids.push(endIds);
  }

  return ids;
}

// ============================================================
// GENERATE AUDIO FOR CHUNK
// ============================================================

async function generateAudioChunk(text, session, config, speakerId = 0, lengthScale = 1.0) {
  try {
    const phonemes = await textToPhonemes(text, config);
    const ids = phonemesToIds(phonemes, config);
    const inputIds = new ort.Tensor('int64', BigInt64Array.from(ids.map(id => BigInt(id))), [1, ids.length]);
    const inputLengths = new ort.Tensor('int64', BigInt64Array.from([BigInt(ids.length)]), [1]);
    const scales = new ort.Tensor('float32', Float32Array.from([0.667, lengthScale, 0.8]), [3]);

    const feeds = {
      input: inputIds,
      input_lengths: inputLengths,
      scales: scales
    };

    if (config.num_speakers > 1) {
      feeds.sid = new ort.Tensor('int64', BigInt64Array.from([BigInt(speakerId)]), [1]);
    }

    const output = await session.run(feeds);
    const audioData = output.output.data;
    const sampleRate = config.audio.sample_rate;

    return {
      audio: new Float32Array(audioData),
      sampleRate: sampleRate
    };
  } catch (error) {
    console.error(` ❌ Error generating audio: ${error.message}`);
    throw error;
  }
}

// ============================================================
// ENCODE WAV
// ============================================================

function encodeWAV(audioData, sampleRate) {
  const numChannels = 1;
  const bitsPerSample = 16;
  const byteRate = sampleRate * numChannels * (bitsPerSample / 8);
  const blockAlign = numChannels * (bitsPerSample / 8);
  const headerSize = 44;
  const dataSize = audioData.length * 2;
  const fileSize = headerSize + dataSize;

  const buffer = new ArrayBuffer(fileSize);
  const view = new DataView(buffer);

  view.setUint8(0, 'R'.charCodeAt(0));
  view.setUint8(1, 'I'.charCodeAt(0));
  view.setUint8(2, 'F'.charCodeAt(0));
  view.setUint8(3, 'F'.charCodeAt(0));
  view.setUint32(4, fileSize - 8, true);
  view.setUint8(8, 'W'.charCodeAt(0));
  view.setUint8(9, 'A'.charCodeAt(0));
  view.setUint8(10, 'V'.charCodeAt(0));
  view.setUint8(11, 'E'.charCodeAt(0));
  view.setUint8(12, 'f'.charCodeAt(0));
  view.setUint8(13, 'm'.charCodeAt(0));
  view.setUint8(14, 't'.charCodeAt(0));
  view.setUint8(15, ' '.charCodeAt(0));
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitsPerSample, true);
  view.setUint8(36, 'd'.charCodeAt(0));
  view.setUint8(37, 'a'.charCodeAt(0));
  view.setUint8(38, 't'.charCodeAt(0));
  view.setUint8(39, 'a'.charCodeAt(0));
  view.setUint32(40, dataSize, true);

  let offset = 44;
  for (let i = 0; i < audioData.length; i++) {
    const sample = Math.max(-1, Math.min(1, audioData[i]));
    const pcmValue = sample < 0 ? sample * 32768 : sample * 32767;
    view.setInt16(offset, pcmValue, true);
    offset += 2;
  }

  return Buffer.from(buffer);
}

// ============================================================
// AUDIO POST-PROCESSING
// ============================================================

function normalizePeak(f32, target = 0.9) {
  if (!f32?.length) return;
  let max = 1e-9;
  for (let i = 0; i < f32.length; i++) {
    max = Math.max(max, Math.abs(f32[i]));
  }

  const g = Math.min(4, target / max);
  if (g < 1) {
    for (let i = 0; i < f32.length; i++) {
      f32[i] *= g;
    }
  }
}

function trimSilence(f32, thresh = 0.002, minSamples = 480) {
  let s = 0, e = f32.length - 1;
  while (s < e && Math.abs(f32[s]) < thresh) s++;
  while (e > s && Math.abs(f32[e]) < thresh) e--;
  s = Math.max(0, s - minSamples);
  e = Math.min(f32.length, e + minSamples);
  return f32.slice(s, e);
}

// ============================================================
// PROCESS SINGLE FILE
// ============================================================

async function processFileWithOutput(inputPath, outputPath, session, config, lengthScale) {
  const fileName = path.basename(inputPath, '.txt');

  try {
    console.log(`\n📄 Processing: ${fileName}.txt`);
    let text = await readFile(inputPath, 'utf8');
    text = text.trim();

    if (!text) {
      console.log(` ⚠️ File is empty, skipping`);
      return;
    }

    text = await processText(text);
    console.log(` Text length: ${text.length} characters`);

    const chunkInfo = chunkText(text);
    const chunks = chunkInfo.chunks;
    const chunkTexts = chunks.map(c => c.text);
    const pauseMetadata = chunks.map(c => c.pauseAfter);

    const audioChunks = [];
    const sampleRate = config.audio.sample_rate;
    let chunkCount = 0;

    for (const chunkTextItem of chunkTexts) {
      if (!chunkTextItem.trim()) continue;
      chunkCount++;

      try {
        const result = await generateAudioChunk(chunkTextItem, session, config, 0, lengthScale);
        let audio = new Float32Array(result.audio);
        audio = trimSilence(audio, appConfig.audioConfig.silenceThreshold, appConfig.audioConfig.silenceMinSamples);
        audioChunks.push({
          audio: audio,
          sampleRate: result.sampleRate
        });
      } catch (error) {
        console.warn(` ⚠️ Error processing chunk ${chunkCount}: ${error.message}`);
      }
    }

    if (audioChunks.length === 0) {
      console.log(` ⚠️ No audio generated`);
      return;
    }

    console.log(` 📦 Generated ${audioChunks.length} chunk(s)`);

    const pauseSamplesList = pauseMetadata.map((pauseMs) => {
      return Math.floor((pauseMs / 1000) * sampleRate);
    });

    const totalLengthWithPauses = audioChunks.reduce((sum, chunk, idx) => {
      return sum + chunk.audio.length + (idx < audioChunks.length - 1 ? pauseSamplesList[idx] : 0);
    }, 0);

    let mergedAudio = new Float32Array(totalLengthWithPauses);
    let offset = 0;

    for (let i = 0; i < audioChunks.length; i++) {
      const { audio } = audioChunks[i];
      mergedAudio.set(audio, offset);
      offset += audio.length;

      if (i < audioChunks.length - 1) {
        const pauseSamples = pauseSamplesList[i];
        if (pauseSamples > 50) {
          offset += pauseSamples;
        }
      }
    }

    normalizePeak(mergedAudio, appConfig.audioConfig.normalizePeak || 0.9);
    mergedAudio = trimSilence(mergedAudio, appConfig.audioConfig.silenceThreshold || 0.002, Math.floor(sampleRate * 0.02));
    
    if (postAudioProcess) {
      mergedAudio = postAudioProcess(mergedAudio);
    }

    const wavBuffer = encodeWAV(mergedAudio, sampleRate);
    await writeFile(outputPath, wavBuffer);

    console.log(` 💾 Saved: ${outputPath}`);
    console.log(` 📊 Duration: ${(mergedAudio.length / sampleRate).toFixed(2)}s`);
  } catch (error) {
    console.error(` ❌ Error processing file: ${error.message}`);
    throw error;
  }
}

// ============================================================
// MAIN FUNCTION (EXPORTABLE)
// ============================================================

export async function convertTTSFiles(customInputDir = null, customOutputDir = null) {
  try {
    const inputDir = customInputDir || INPUT_DIR;
    const outputDir = customOutputDir || OUTPUT_DIR;

    console.log('🎙️ Vietnamese TTS CLI Tool (v2 - ES Module with Custom Input)');
    console.log('═══════════════════════════════');
    console.log(`Input: ${inputDir}`);
    console.log(`Output: ${outputDir}`);
    console.log(`Voice: ${voice}`);
    console.log(`Speed: ${speed}x`);
    console.log('═══════════════════════════════\n');

    await loadWebBasedModules();

    if (!fs.existsSync(outputDir)) {
      await mkdir(outputDir, { recursive: true });
      console.log(`📁 Created output directory: ${outputDir}\n`);
    }

    if (!fs.existsSync(inputDir)) {
      throw new Error(`Input directory not found: ${inputDir}`);
    }

    voiceConfig = await loadModelConfig(voice);
    console.log(`✅ Model config loaded\n`);

    const session = await loadOnnxModel(voice);
    console.log(`✅ ONNX model loaded\n`);

    const files = await readdir(inputDir);
    const txtFiles = files.filter(f => f.endsWith('.txt')).sort();

    if (txtFiles.length === 0) {
      console.log(`⚠️ No .txt files found in ${inputDir}`);
      return { success: true, filesProcessed: 0, totalFiles: 0 };
    }

    console.log(`📂 Found ${txtFiles.length} file(s) to process\n`);

    const lengthScale = 1.0 / speed;
    let processedCount = 0;

    for (const file of txtFiles) {
      const inputPath = path.join(inputDir, file);
      const outputPath = path.join(outputDir, `${path.basename(inputPath, '.txt')}.wav`);
      
      try {
        await processFileWithOutput(inputPath, outputPath, session, voiceConfig, lengthScale);
        processedCount++;
      } catch (error) {
        console.warn(`⚠️ Failed to process ${file}: ${error.message}`);
      }
    }

    console.log(`\n✅ Processed ${processedCount}/${txtFiles.length} files successfully!`);
    
    return {
      success: true,
      filesProcessed: processedCount,
      totalFiles: txtFiles.length
    };

  } catch (error) {
    console.error(`\n❌ Fatal error: ${error.message}`);
    console.error(error.stack);
    throw error;
  }
}

// ============================================================
// CLI USAGE (when run as standalone)
// ============================================================

if (import.meta.url === `file://${process.argv[1]}`) {
  convertTTSFiles()
    .then(result => {
      console.log('\n✨ TTS conversion complete!');
      process.exit(0);
    })
    .catch(error => {
      console.error(`\n❌ Fatal error: ${error.message}`);
      process.exit(1);
    });
}
