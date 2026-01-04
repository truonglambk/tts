#!/usr/bin/env node

/**
 * MAIN ORCHESTRATOR SCRIPT
 * 
 * USAGE: node process-final-refactored.js [options]
 * 
 * This script does:
 * 1. Delete input_split folder if exists
 * 2. Create new input_split folder
 * 3. Split large .txt files from input/ to input_split/
 * 4. Copy all split .txt files from input_split/ to output/
 * 5. Run convertTTSFiles() to convert input_split/ → output/
 * 6. Delete input_split folder
 * 
 * DIRECTORY STRUCTURE:
 * 
 * input/                    (ORIGINAL - NEVER TOUCHED)
 *   ├── chapter_1.txt
 *   ├── chapter_2.txt
 *   └── ...
 * 
 * input_split/              (TEMPORARY - CREATED & DELETED)
 *   ├── chapter_1_00.txt
 *   ├── chapter_1_01.txt
 *   ├── chapter_2_00.txt
 *   └── ...
 * 
 * output/                   (FINAL RESULT)
 *   ├── chapter_1_00.txt
 *   ├── chapter_1_00.wav
 *   ├── chapter_1_01.txt
 *   ├── chapter_1_01.wav
 *   └── ...
 * 
 * OPTIONS:
 *   --max-chars <number>  : Max characters per split file (default: 3000)
 *   --split-only          : Only split files, don't convert to WAV
 */

import { readdir, mkdir, copyFile, unlink, readFile } from 'fs/promises';
import { existsSync, rmSync } from 'fs';
import { join } from 'path';
import { splitLargeFilesInDirectory } from './split-large-files.js';
import { convertTTSFiles } from './tts-cli-node-v2-refactored.js';

// ============================================================
// CONFIGURATION
// ============================================================

const INPUT_DIR = join(process.cwd(), 'input');
const INPUT_SPLIT_DIR = join(process.cwd(), 'input_split');
const OUTPUT_DIR = join(process.cwd(), 'output');
const CONFIG_PATH = join(process.cwd(), 'config.json');

// Load config
let config = {
  splitConfig: {
    maxCharsPerFile: 3000
  }
};

async function loadConfig() {
  try {
    if (existsSync(CONFIG_PATH)) {
      const configText = await readFile(CONFIG_PATH, 'utf8');
      const loadedConfig = JSON.parse(configText);
      config = { ...config, ...loadedConfig };
      console.log(`✅ Loaded config from: ${CONFIG_PATH}\n`);
    } else {
      console.log(`⚠️ config.json not found, using default settings\n`);
    }
  } catch (error) {
    console.warn(`⚠️ Could not load config.json: ${error.message}`);
    console.warn(`   Using default settings\n`);
  }
}

// Parse CLI arguments
const args = process.argv.slice(2);
let maxCharsPerFile = null;
let splitOnly = false;

for (let i = 0; i < args.length; i++) {
  if (args[i] === '--max-chars' && args[i + 1]) {
    maxCharsPerFile = parseInt(args[i + 1], 10);
  }
  if (args[i] === '--split-only') {
    splitOnly = true;
  }
}

console.log('╔══════════════════════════════════════════════════╗');
console.log('║  TTS Processing Pipeline (Direct Function Call)  ║');
console.log('║  Step: Split → Copy → Convert → Cleanup        ║');
console.log('╚══════════════════════════════════════════════════╝\n');

// ============================================================
// STEP 1: Setup & Cleanup
// ============================================================

async function cleanupInputSplit() {
  console.log('🧹 Step 1: Cleaning up old input_split folder...');
  
  if (existsSync(INPUT_SPLIT_DIR)) {
    try {
      rmSync(INPUT_SPLIT_DIR, { recursive: true, force: true });
      console.log('  ✓ Removed old input_split folder');
    } catch (error) {
      console.warn(`⚠️  Could not remove input_split: ${error.message}`);
    }
  }
  console.log('');
}

// ============================================================
// STEP 2: Split files
// ============================================================

async function splitFiles() {
  console.log('📂 Step 2: Splitting large files...\n');
  
  if (!existsSync(INPUT_DIR)) {
    console.error(`❌ Input directory not found: ${INPUT_DIR}`);
    process.exit(1);
  }

  const maxChars = maxCharsPerFile ?? (config.splitConfig?.maxCharsPerFile ?? 3000);
  console.log(`   Split config: max ${maxChars} characters per file\n`);
  
  const summary = splitLargeFilesInDirectory(
    INPUT_DIR,
    INPUT_SPLIT_DIR,
    maxChars
  );

  if (summary.errors.length > 0) {
    console.error(`\n❌ Errors occurred during splitting:`);
    summary.errors.forEach(err => {
      console.error(`  - ${err.file || 'Unknown'}: ${err.error}`);
    });
  }

  return summary;
}

// ============================================================
// STEP 3: Copy split .txt files to output
// ============================================================

async function copyToOutput() {
  console.log('📋 Step 3: Copying split .txt files to output...\n');
  
  try {
    const files = await readdir(INPUT_SPLIT_DIR);
    const txtFiles = files.filter(f => f.endsWith('.txt')).sort();

    if (txtFiles.length === 0) {
      console.log('⚠️  No .txt files found in input_split');
      return;
    }

    await mkdir(OUTPUT_DIR, { recursive: true });

    for (const txtFile of txtFiles) {
      const sourcePath = join(INPUT_SPLIT_DIR, txtFile);
      const destPath = join(OUTPUT_DIR, txtFile);
      await copyFile(sourcePath, destPath);
      console.log(`  ✓ Copied: ${txtFile}`);
    }
    console.log('');
  } catch (error) {
    console.error(`❌ Error copying files: ${error.message}\n`);
    throw error;
  }
}

// ============================================================
// STEP 4: Convert to WAV (Direct Function Call)
// ============================================================

async function convertToWav() {
  if (splitOnly) {
    console.log('⏭️  Step 4: Skipping WAV conversion (--split-only mode)\n');
    return { success: true, filesProcessed: 0, totalFiles: 0 };
  }

  console.log('🎙️  Step 4: Converting to WAV using convertTTSFiles()...\n');

  try {
    // Call convertTTSFiles directly instead of spawning subprocess
    const result = await convertTTSFiles(INPUT_SPLIT_DIR, OUTPUT_DIR);
    
    console.log('✅ WAV conversion complete\n');
    
    return result;
  } catch (error) {
    console.error(`\n❌ Error running convertTTSFiles():\n`);
    console.error(`${error.message}\n`);
    throw error;
  }
}

// ============================================================
// STEP 5: Cleanup
// ============================================================

async function cleanup() {
  console.log('🧹 Step 5: Cleaning up input_split folder...');
  
  if (existsSync(INPUT_SPLIT_DIR)) {
    try {
      rmSync(INPUT_SPLIT_DIR, { recursive: true, force: true });
      console.log('  ✓ Removed input_split folder\n');
    } catch (error) {
      console.warn(`⚠️  Could not remove input_split: ${error.message}\n`);
    }
  }
}

// ============================================================
// MAIN FLOW
// ============================================================

async function main() {
  try {
    // Load config
    await loadConfig();

    // Cleanup
    await cleanupInputSplit();

    // Step 2: Split
    const splitSummary = await splitFiles();

    // Step 3: Copy to output
    await copyToOutput();

    // Step 4: Convert (Direct function call, not subprocess)
    const convertResult = await convertToWav();

    // Step 5: Cleanup
    await cleanup();

    // Summary
    console.log('╔══════════════════════════════════════════════════╗');
    console.log('║  PROCESSING COMPLETE ✨                         ║');
    console.log('╚══════════════════════════════════════════════════╝\n');

    if (splitSummary) {
      console.log(`📊 Split Statistics:`);
      console.log(`  ✓ Files split: ${splitSummary.filesProcessed}`);
      console.log(`  ✓ Total chunks created: ${splitSummary.totalChunksCreated}`);
    }

    if (convertResult && !splitOnly) {
      console.log(`\n📊 Conversion Statistics:`);
      console.log(`  ✓ Files processed: ${convertResult.filesProcessed}`);
      console.log(`  ✓ Total files: ${convertResult.totalFiles}`);
    }

    // List output
    try {
      const outputFiles = await readdir(OUTPUT_DIR);
      const txtCount = outputFiles.filter(f => f.endsWith('.txt')).length;
      const wavCount = outputFiles.filter(f => f.endsWith('.wav')).length;
      
      console.log(`\n📁 Output directory: ${OUTPUT_DIR}`);
      console.log(`  ✓ Text files (.txt): ${txtCount}`);
      console.log(`  ✓ Audio files (.wav): ${wavCount}`);
      console.log(`  ✓ Total files: ${outputFiles.length}\n`);
    } catch (error) {
      console.log(`\n📁 Output directory: ${OUTPUT_DIR}\n`);
    }

    console.log(`✨ All done!\n`);

  } catch (error) {
    console.error(`\n❌ Fatal error: ${error.message}`);
    
    // Try cleanup on error
    try {
      if (existsSync(INPUT_SPLIT_DIR)) {
        rmSync(INPUT_SPLIT_DIR, { recursive: true, force: true });
      }
    } catch (e) {
      // Ignore cleanup errors
    }
    
    process.exit(1);
  }
}

main().catch(error => {
  console.error(`Unexpected error: ${error.message}`);
  process.exit(1);
});
