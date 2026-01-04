import { processVietnameseText } from './vietnamese-processor.js';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import { readFileSync } from 'fs';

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
      pauseConfig: {
        commaMs: 80,
        periodMs: 300,
        questionMs: 300,
        exclamationMs: 300,
        newlineMs: 300
      },
      chunkConfig: {
        maxLength: 150,
        minLength: 30
      }
    };
  }
}

const config = loadConfig();

// Cache for the word replacement map
let wordReplacementMapCache = null;

// Cache for the acronym map
let acronymMapCache = null;

/**
 * Load and parse the CSV file containing non-Vietnamese word replacements
 * Returns a Map sorted by length (longest first) for proper matching priority
 */
function loadWordReplacementMap() {
  if (wordReplacementMapCache !== null) {
    return wordReplacementMapCache;
  }

  try {
    const csvPath = join(__dirname, 'non-vietnamese-words.csv');
    const csvText = readFileSync(csvPath, 'utf8');
    const lines = csvText.split('\n');
    const replacementMap = new Map();

    for (let i = 1; i < lines.length; i++) {
      const line = lines[i].trim();
      if (!line) continue;
      const match = line.match(/^([^,]+),(.+)$/);
      if (match) {
        const original = match[1].trim().toLowerCase();
        const transliteration = match[2].trim();
        if (original && transliteration) {
          replacementMap.set(original, transliteration);
        }
      }
    }

    // Sort by length (longest first)
    const sortedEntries = Array.from(replacementMap.entries()).sort((a, b) => b[0].length - a[0].length);
    wordReplacementMapCache = new Map(sortedEntries);
    console.log(`✅ Loaded ${wordReplacementMapCache.size} word replacements from CSV`);
    return wordReplacementMapCache;
  } catch (error) {
    console.error('Error loading word replacement CSV:', error.message);
    wordReplacementMapCache = new Map();
    return wordReplacementMapCache;
  }
}

// Initialize on startup
const wordReplacementMap = loadWordReplacementMap();

/**
 * Load and parse the CSV file containing acronym replacements
 * Returns a Map sorted by length (longest first) for proper matching priority
 */
function loadAcronymMap() {
  if (acronymMapCache !== null) {
    return acronymMapCache;
  }

  try {
    const csvPath = join(__dirname, 'acronyms.csv');
    const csvText = readFileSync(csvPath, 'utf8');
    const lines = csvText.split('\n');
    const replacementMap = new Map();

    for (let i = 1; i < lines.length; i++) {
      const line = lines[i].trim();
      if (!line) continue;
      const match = line.match(/^([^,]+),(.+)$/);
      if (match) {
        const original = match[1].trim().toLowerCase();
        const transliteration = match[2].trim();
        if (original && transliteration) {
          replacementMap.set(original, transliteration);
        }
      }
    }

    // Sort by length (longest first)
    const sortedEntries = Array.from(replacementMap.entries()).sort((a, b) => b[0].length - a[0].length);
    acronymMapCache = new Map(sortedEntries);
    console.log(`✅ Loaded ${acronymMapCache.size} acronym replacements from CSV`);
    return acronymMapCache;
  } catch (error) {
    console.error('Error loading acronym CSV:', error.message);
    acronymMapCache = new Map();
    return acronymMapCache;
  }
}

// Initialize on startup
const acronymMap = loadAcronymMap();

/**
 * Convert acronyms to their Vietnamese transliterations
 * Matches acronyms case-insensitively, handling dots in acronyms (e.g., "tp.hcm")
 */
export async function convertAcronyms(text, acMap) {
  if (!text || typeof text !== 'string' || !acMap || acMap.size === 0) {
    return text;
  }

  let result = text;

  // Process each acronym entry (already sorted by length, longest first)
  for (const [acr, transliteration] of acMap) {
    const escapedAcronym = acr.replace(/[+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(`\\b${escapedAcronym}\\b`, 'gi');
    result = result.replace(regex, (match) => {
      return transliteration;
    });
  }

  return result;
}

/**
 * Replace non-Vietnamese words with their transliterations
 * Matches whole words/phrases only, processing longest matches first
 */
export async function replaceNonVietnameseWords(text, replacementMap) {
  if (!text || typeof text !== 'string' || !replacementMap || replacementMap.size === 0) {
    return text;
  }

  let result = text;

  // Process each replacement entry (already sorted by length, longest first)
  for (const [original, transliteration] of replacementMap) {
    const escapedOriginal = original.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(`\\b${escapedOriginal}\\b`, 'gi');
    result = result.replace(regex, (match) => {
      // Preserve the case of the first letter if it was uppercase
      if (match[0] === match[0].toUpperCase()) {
        return transliteration.charAt(0).toUpperCase() + transliteration.slice(1);
      }
      return transliteration;
    });
  }

  return result;
}

/**
 * Clean text for Vietnamese TTS - COMPLETE PROCESSING
 * Port from C# processTextReplacements() + additional processing
 * 
 * All steps are called within this single function:
 * 1. Remove emojis
 * 2. Replace certain punctuation marks with newline (C# logic)
 * 3. Replace special characters with newline (+ and =)
 * 4. Remove chapter titles (Chương X., Chapter X.)
 * 5. Remove unwanted characters (set to empty)
 * 6. Remove special quotes
 * 7. Replace all newlines with periods
 * 8. Replace all punctuation (except comma) with periods
 * 9. Normalize spacing and line breaks
 * 10. Clean up periods and spacing
 */
export function cleanTextForTTS(text) {
  if (!text || typeof text !== 'string') {
    return '';
  }

  let processed = text;

  // ============================================================
  // STEP 1: Remove emojis using Unicode ranges
  // ============================================================
  const emojiRegex = /[\u{1F600}-\u{1F64F}]|[\u{1F300}-\u{1F5FF}]|[\u{1F680}-\u{1F6FF}]|[\u{1F1E0}-\u{1F1FF}]|[\u{2600}-\u{26FF}]|[\u{2700}-\u{27BF}]|[\u{1F900}-\u{1F9FF}]|[\u{1F018}-\u{1F270}]|[\u{238C}-\u{2454}]|[\u{20D0}-\u{20FF}]|[\u{FE0F}]|[\u{200D}]/gu;
  processed = processed.replace(emojiRegex, '');

  // ============================================================
  // STEP 2: Replace certain punctuation with newline
  // ============================================================
  // Characters that should become newlines (from C# replaceByNewline array)
const charsToNewline = [
    '!',    // Exclamation
    '?',    // Question mark
    '.',    // Period
    '\u2026', // Ellipsis …
    '-',    // Hyphen
    '_',    // Underscore
    '#',    // Hash
    '[',    // Left bracket
    ']',    // Right bracket
    '(',    // Left paren
    ')',    // Right paren
    '~',    // Tilde
    '^',    // Caret
    "'",    // Apostrophe
    '\u2018', // Left single quote
    '\u2014', // Em dash —
    '\u3011', // Right bracket 】
    '\u3010', // Left bracket 【
    '\u300c', // Left corner quote 「
    '\u300d', // Right corner quote 」
    '"',    // Quotation mark
    '\u201c', // Left double quote "
    '\u201d', // Right double quote "
    '\u300e', // Left white corner bracket 『
    '\u300f', // Right white corner bracket 』
    '\u2192', // Right arrow →
    ';',    // Semicolon
    '`',    // Backtick
    '\u2013', // En dash –
    '\u2212', // Minus sign −
    '\u301c'  // Wave dash ～
  ];


  for (const char of charsToNewline) {
    processed = processed.split(char).join('\n');
  }

  // ============================================================
  // STEP 3: Replace special characters with newline (C# logic)
  // ============================================================
  processed = processed.replace(/\+/g, '\n+');
  processed = processed.replace(/=/g, '\n=');

  // ============================================================
  // STEP 4: Remove chapter titles (Chương X., Chapter X., etc.)
  // ============================================================
  processed = processed.replace(/Chương\s+\d+\s*[\.\:\s]*/gi, '');
  processed = processed.replace(/Chapter\s+\d+\s*[\.\:\s]*/gi, '');

  // ============================================================
  // STEP 5: Remove unwanted characters (set to empty - C# logic)
  // ============================================================
  const replaceByEmpty = ['囧', '×', '*', '－', '＊', '|', '→', '←', '\\', '/', '(', ')', '¯'];

  for (const char of replaceByEmpty) {
    processed = processed.split(char).join('');
  }

  // ============================================================
  // STEP 6: Replace remaining special quotes with nothing
  // ============================================================
  processed = processed.replace(/["""""]/g, '');

  // ============================================================
  // STEP 7: Replace all newlines with periods
  // ============================================================
  processed = processed.replace(/\n+/g, '.');

  // ============================================================
  // STEP 8: Replace all punctuation (EXCEPT comma) with periods
  // ============================================================
  // This catches any remaining punctuation: ! ? : ; … - _ ~ ^ etc.
  processed = processed.replace(/[!?:;…]/g, '.');

  // This catches any remaining punctuation: ! ? : ; … - _ ~ ^ etc.
  processed = processed.replace(/[\-_~^`–—]/g, ',');

  // ============================================================
  // STEP 9: Clean up spacing
  // ============================================================
  processed = processed
    .replace(/\s+/g, ' ')       // Multiple spaces → single space
    .replace(/\t+/g, ' ')       // Tabs → single space
    .replace(/\r\n/g, '\n')     // Normalize \r\n → \n
    .replace(/\r/g, '\n')       // Normalize remaining \r → \n
    .trim();

  // ============================================================
  // STEP 10: Clean up periods and spacing
  // ============================================================
  // Remove periods at start of lines
  processed = processed.replace(/^[!?.]+/gm, '');
  
  // Multiple periods → single period
  processed = processed.replace(/\.+/g, '.');
  
  // Remove spaces before periods
  processed = processed.replace(/\s+\./g, '.');

  return processed;
}

/**
 * UPDATED: Returns chunks WITH pause metadata
 * Now supports newlines (\n and \r\n) as sentence breaks
 * 
 * Returns:
 * {
 *   chunks: [{ text: "...", pauseAfter: 300 }, ...],
 *   chunkCount: number
 * }
 */
export function chunkText(text) {
  // Use config values or defaults
  const MAX_CHUNK_LENGTH = config.chunkConfig?.maxLength ?? 150;
  const MIN_CHUNK_LENGTH = config.chunkConfig?.minLength ?? 30;
  const pauseConfig = config.pauseConfig || {
    commaMs: 80,
    periodMs: 300,
    questionMs: 300,
    exclamationMs: 300,
    newlineMs: 300  // ← NEW: Newline pauses same as period
  };

  if (!text || typeof text !== 'string') {
    return { chunks: [], chunkCount: 0 };
  }

  // Split by sentence delimiters while tracking punctuation (including newlines)
  const sentences = [];
  let currentSentence = '';

  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    
    // ← NEW: Check for newline (handles both \n and \r\n)
    if (char === '\n' || char === '\r') {
      // Skip \r in \r\n combo
      if (char === '\r' && text[i + 1] === '\n') {
        i++; // Skip the \n
      }
      
      // End sentence on newline
      const trimmed = currentSentence.trim();
      if (trimmed) {
        // Mark with special newline indicator (NEWLINE marker)
        sentences.push(trimmed + '\nNEWLINE');  // ← Special marker for pause detection
      }
      currentSentence = '';
      continue;
    }
    
    currentSentence += char;

    // Check if this is a punctuation mark (original logic)
    if (char === '。' || char === '.' || char === '!' || char === '?' || 
        char === '，' || char === ',' || char === ':') {
      const trimmed = currentSentence.trim();
      if (trimmed) {
        sentences.push(trimmed);
      }
      currentSentence = '';
    }
  }

  // Add remaining sentence if any
  if (currentSentence.trim()) {
    sentences.push(currentSentence.trim());
  }

  // Now build chunks WITH pause info from config
  const result = [];
  let currentChunk = '';

  for (const sentence of sentences) {
    // ← NEW: Check for newline marker FIRST
    const hasNewlineMarker = sentence.endsWith('\nNEWLINE');
    let cleanedSentenceText = sentence;
    
    if (hasNewlineMarker) {
      cleanedSentenceText = sentence.replace('\nNEWLINE', '');
    }
    
    // Get the last character (punctuation) BEFORE removing it
    const lastChar = cleanedSentenceText.trim().slice(-1);
    
    // Determine pause duration from config (newline → periodMs)
    let pauseAfter = pauseConfig.periodMs || 300;  // Default
    if (hasNewlineMarker) {
      pauseAfter = pauseConfig.newlineMs || pauseConfig.periodMs || 300;  // ← Use newlineMs if available
    } else if (lastChar === ',' || lastChar === '，') {
      pauseAfter = pauseConfig.commaMs || 80;
    } else if (lastChar === '?' || lastChar === ':') {
      pauseAfter = pauseConfig.questionMs || 300;
    } else if (lastChar === '!') {
      pauseAfter = pauseConfig.exclamationMs || 300;
    } else if (lastChar === '.' || lastChar === '。') {
      pauseAfter = pauseConfig.periodMs || 300;
    }

    
    // Remove punctuation for the actual chunk text
    const cleanSentence = cleanedSentenceText.replace(/[.!?،,。:]/g, '').trim();
    console.log(`cleanedSentenceText: ${cleanSentence}, pauseAfter: ${pauseAfter}`)

    if (!cleanSentence) continue;

    // Check if adding this sentence would exceed max length
    const potentialChunk = currentChunk ? (currentChunk + ' ' + cleanSentence) : cleanSentence;

    if (potentialChunk.length > MAX_CHUNK_LENGTH) {
      // Add current chunk if exists
      if (currentChunk) {
        result.push({
          text: currentChunk.trim(),
          pauseAfter: pauseConfig.periodMs || 300  // Default long pause
        });
        currentChunk = '';
      }

      // Split long sentence at word boundaries if needed
      if (cleanSentence.length > MAX_CHUNK_LENGTH) {
        const words = cleanSentence.split(' ');
        let longChunk = '';

        for (const word of words) {
          const potentialLongChunk = longChunk ? (longChunk + ' ' + word) : word;
          
          if (potentialLongChunk.length <= MAX_CHUNK_LENGTH) {
            longChunk = potentialLongChunk;
          } else {
            if (longChunk) {
              result.push({
                text: longChunk.trim(),
                pauseAfter: pauseConfig.periodMs || 300
              });
            }
            longChunk = word;
          }
        }

        if (longChunk) {
          currentChunk = longChunk;
        }
      } else {
        currentChunk = cleanSentence;
      }
    } else {
      // Adding this sentence won't exceed max length
      currentChunk = potentialChunk;
    }

    // If we've reached a sentence boundary (has punctuation or newline), finalize the chunk
    if (hasNewlineMarker || lastChar === '.' || lastChar === '。' || lastChar === '!' || lastChar === '?' || 
        lastChar === ',' || lastChar === '،' || lastChar === ':') {
      if (currentChunk) {
        result.push({
          text: currentChunk.trim(),
          pauseAfter: pauseAfter  // Use punctuation-based pause from config!
        });
        currentChunk = '';
      }
    }
  }

  // Add any remaining chunk
  if (currentChunk) {
    result.push({
      text: currentChunk.trim(),
      pauseAfter: pauseConfig.periodMs || 300
    });
  }

  console.log(`🔊 Created ${result.length} chunk(s) with pause metadata from config`);
  return {
    chunks: result,
    chunkCount: result.length
  };
}

/**
 * Main export function
 */
export async function processTextForTTS(text) {
  if (!text || typeof text !== 'string') {
    return '';
  }

  // 1. Clean text
  let processed = cleanTextForTTS(text);

  // 2. Convert acronyms
  processed = await convertAcronyms(processed, acronymMap);

  // 3. Replace non-Vietnamese words
  processed = await replaceNonVietnameseWords(processed, wordReplacementMap);

  // 4. Process Vietnamese text
  if (processVietnameseText) {
    processed = await processVietnameseText(processed);
  }

  return processed;
}
