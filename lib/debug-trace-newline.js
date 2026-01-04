import { processVietnameseText } from './vietnamese-processor.js';

const testText = `Chương 1. Xuyên Qua
Lâm Yểu cảm thấy trời đất quay cuồng, đầu như bị búa tạ giáng xuống, từng đợt đau nhức dội đến.
Nàng cố sức mở mắt, trước mắt là một vùng rừng cây hoang vu, bốn phía tĩnh lặng đến rợn người.`;

console.log('╔════════════════════════════════════════════╗');
console.log('║  DEBUG: Trace where newlines disappear    ║');
console.log('╚════════════════════════════════════════════╝\n');

// Helper function to show newline status
function showStatus(label, text) {
  const hasNewline = text.includes('\n');
  const newlineCount = (text.match(/\n/g) || []).length;
  const lines = text.split('\n').length;
  
  console.log(`${label}:`);
  console.log(`  ✓ Text: "${text.substring(0, 50)}${text.length > 50 ? '...' : ''}"`);
  console.log(`  ✓ Has \\n? ${hasNewline ? '✅ YES' : '❌ NO'}`);
  console.log(`  ✓ Newline count: ${newlineCount}`);
  console.log(`  ✓ Line count: ${lines}`);
  console.log(`  ✓ JSON: ${JSON.stringify(text.substring(0, 80))}\n`);
}

// Step 0: Original input
showStatus('STEP 0: Original input', testText);

// Step 1: Simulate cleanTextForTTS with newline preservation
console.log('--- Simulating cleanTextForTTS (with newline fix) ---\n');
let step1 = testText
  .replace(/ {2,}/g, ' ')      // Multiple spaces → single space
  .replace(/\t+/g, ' ')        // Tabs → single space
  .replace(/\n{2,}/g, '\n')    // Multiple \n → single \n
  .replace(/\r+/g, '\n')       // All \r → \n
  .trim();

showStatus('STEP 1: After cleanTextForTTS (simulated)', step1);

// Step 2: Before Vietnamese processor
console.log('--- About to call processVietnameseText() ---\n');
showStatus('STEP 2: Before processVietnameseText', step1);

// Step 3: After Vietnamese processor
console.log('--- Calling processVietnameseText()... ---\n');
const step3 = await processVietnameseText(step1);

showStatus('STEP 3: After processVietnameseText', step3);

// Analysis
console.log('╔════════════════════════════════════════════╗');
console.log('║  ANALYSIS                                  ║');
console.log('╚════════════════════════════════════════════╝\n');

if (step1.includes('\n') && !step3.includes('\n')) {
  console.log('🔴 PROBLEM FOUND!\n');
  console.log('NEWLINE WAS REMOVED by processVietnameseText()\n');
  console.log('This means processVietnameseText() is the culprit!');
  console.log('Even though you fixed cleanWhitespace, there are OTHER places');
  console.log('in the function that are removing newlines.\n');
  
  // Find which line changed
  console.log('BEFORE (each line):');
  step1.split('\n').forEach((line, i) => {
    console.log(`  Line ${i}: "${line}"`);
  });
  
  console.log('\nAFTER (all on one line or spaces):');
  console.log(`  "${step3}"`);
  
} else if (!step1.includes('\n')) {
  console.log('🔴 PROBLEM FOUND!\n');
  console.log('NEWLINE WAS LOST in cleanTextForTTS()\n');
  console.log('Your replacement code is not working properly.');
  console.log('Check if .trim() at the end is removing lines.');
} else if (step1.includes('\n') && step3.includes('\n')) {
  console.log('✅ SUCCESS!\n');
  console.log('NEWLINES ARE PRESERVED throughout!');
  console.log('Your fix is working correctly.');
}
