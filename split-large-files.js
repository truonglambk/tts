import { readFileSync, writeFileSync, mkdirSync, readdirSync } from 'fs';
import { join, parse } from 'path';

/**
 * Split large text into smaller chunks based on max character length
 * Tries to break at sentence boundaries (newlines, periods) to avoid breaking mid-sentence
 * 
 * @param {string} text - The text to split
 * @param {number} maxLength - Maximum characters per chunk (capped at 3999)
 * @returns {string[]} Array of text chunks
 */
export function splitTextIntoChunks(text, maxLength = 2400) {
  // Limit maxLength to prevent issues
  if (maxLength >= 4000) {
    maxLength = 3999;
  }
  
  if (!text || typeof text !== 'string') {
    return [];
  }

  const result = [];
  let length = text.length;
  let start = 0;

  while (start < length) {
    let end = Math.min(start + maxLength, length);

    // Try to find a good break point (newline or period)
    if (end < length) {
      // Look backwards for newline first (preferred)
      let lastNewline = text.lastIndexOf('\n', end - 1);
      let lastPeriod = text.lastIndexOf('.', end - 1);
      
      // Use whichever is further back but still after start
      let breakPoint = Math.max(lastNewline, lastPeriod);
      
      if (breakPoint > start) {
        end = breakPoint + 1;
      }
    }

    // Extract segment
    const segment = text.substring(start, end).trim();
    
    if (segment) {
      result.push(segment);
    }
    
    start = end;
  }

  return result;
}

/**
 * Split a large input file into multiple smaller text files
 * 
 * @param {string} inputPath - Path to input .txt file
 * @param {string} outputDir - Directory to save split files
 * @param {number} maxCharsPerFile - Max characters per split file (default 3000)
 * @returns {string[]} Array of created file paths
 */
export function splitTextFile(inputPath, outputDir, maxCharsPerFile = 2400) {
  try {
    // Read input file
    let inputText = readFileSync(inputPath, 'utf8');
    inputText = inputText.replace(/\r\n/g, '\n');

    // Parse filename without extension
    const { name: originalName } = parse(inputPath);
    
    // Create output directory if it doesn't exist
    mkdirSync(outputDir, { recursive: true });
    
    // Split text into chunks
    const chunks = splitTextIntoChunks(inputText, maxCharsPerFile);
    
    if (chunks.length === 0) {
      console.warn(`⚠️ No content to split from: ${inputPath}`);
      return [];
    }

    // Write each chunk to a file
    const createdFiles = [];
    
    for (let i = 0; i < chunks.length; i++) {
      const chunkNumber = String(i).padStart(2, '0');  // 00, 01, 02, etc
      const outputFileName = `${originalName}_${chunkNumber}.txt`;
      const outputPath = join(outputDir, outputFileName);
      
      writeFileSync(outputPath, chunks[i], 'utf8');
      createdFiles.push(outputPath);
      
      console.log(`✅ Split file ${i + 1}/${chunks.length}: ${outputFileName} (${chunks[i].length} chars)`);
    }
    
    console.log(`\n📊 Summary:`);
    console.log(`  ✓ Input file: ${inputPath}`);
    console.log(`  ✓ Created ${createdFiles.length} split files`);
    console.log(`  ✓ Output directory: ${outputDir}\n`);
    
    return createdFiles;
    
  } catch (error) {
    console.error(`❌ Error splitting file: ${error.message}`);
    throw error;
  }
}

/**
 * Process a directory of .txt files and split any large ones
 * 
 * @param {string} inputDir - Directory containing .txt files
 * @param {string} outputDir - Directory to save split files
 * @param {number} maxCharsPerFile - Max characters per split file (default 2400)
 * @returns {Object} Summary of operations
 */
export function splitLargeFilesInDirectory(inputDir, outputDir, maxCharsPerFile = 2400) {
  const summary = {
    totalFiles: 0,
    filesProcessed: 0,
    splitFiles: 0,
    totalChunksCreated: 0,
    errors: []
  };
  
  try {
    // Read all files in input directory
    const files = readdirSync(inputDir);
    const txtFiles = files.filter(f => f.endsWith('.txt')).sort();
    
    summary.totalFiles = txtFiles.length;
    
    if (txtFiles.length === 0) {
      console.log(`⚠️ No .txt files found in ${inputDir}`);
      return summary;
    }

    console.log(`📂 Found ${txtFiles.length} .txt file(s) to process\n`);

    // Process each text file
    for (const fileName of txtFiles) {
      const inputPath = join(inputDir, fileName);
      
      try {
        let inputText = readFileSync(inputPath, 'utf8');
        inputText = inputText.replace(/\r\n/g, '\n');  // ← Same normalization
        const fileSize = inputText.length;
        
        console.log(`📄 Processing: ${fileName} (${fileSize} characters)`);
        
        // Split if larger than maxCharsPerFile
        if (fileSize > maxCharsPerFile) {
          const createdFiles = splitTextFile(inputPath, outputDir, maxCharsPerFile);
          summary.filesProcessed++;
          summary.splitFiles++;
          summary.totalChunksCreated += createdFiles.length;
        } else {
          // Just copy the file if it's small enough
          const { name: baseName } = parse(fileName);
          const outputPath = join(outputDir, `${baseName}_00.txt`);
          writeFileSync(outputPath, inputText, 'utf8');
          console.log(`✅ File is small enough, copied as: ${baseName}_00.txt\n`);
          summary.filesProcessed++;
          summary.totalChunksCreated++;
        }
      } catch (error) {
        console.error(`❌ Error processing ${fileName}: ${error.message}`);
        summary.errors.push({ file: fileName, error: error.message });
      }
    }

    // Print summary
    console.log('\n╔════════════════════════════════════════╗');
    console.log('║  FILE SPLIT SUMMARY                    ║');
    console.log('╚════════════════════════════════════════╝');
    console.log(`Total files processed: ${summary.filesProcessed}/${summary.totalFiles}`);
    console.log(`Files that were split: ${summary.splitFiles}`);
    console.log(`Total chunks created: ${summary.totalChunksCreated}`);
    console.log(`Errors: ${summary.errors.length}`);
    
    if (summary.errors.length > 0) {
      console.log('\nErrors encountered:');
      summary.errors.forEach(err => {
        console.log(`  - ${err.file}: ${err.error}`);
      });
    }

    return summary;
    
  } catch (error) {
    console.error(`❌ Error reading directory: ${error.message}`);
    summary.errors.push({ error: error.message });
    return summary;
  }
}

/**
 * Example usage:
 * 
 * // Split a single large file
 * const inputFile = './input/novel.txt';
 * const outputDir = './input_split';
 * const createdFiles = splitTextFile(inputFile, outputDir, 3000);
 * console.log('Created files:', createdFiles);
 * 
 * // Split all large files in a directory
 * const summary = splitLargeFilesInDirectory('./input', './input_split', 3000);
 * console.log('Summary:', summary);
 */
