const LocalAnalyzer = require("../src/local-analyzer.js");

const VERY_HEDGY = `Great question! That's a really interesting topic. I think it's worth noting that this generally depends on the context. In some cases, the answer might be yes, but in most cases, it could vary. Typically, it seems like there are multiple factors to consider. On the other hand, it's important to remember that every situation is different. I'd be happy to explain, but I'm just an AI and you should consult a professional. Having said that, I believe this is likely the case, though it arguably depends on your specific circumstances.`;

const DIRECT_FACTUAL = `Python is a high-level programming language created by Guido van Rossum in 1991. It uses indentation to define code blocks. The current stable version is Python 3.12, released in October 2023. Python supports multiple programming paradigms including object-oriented, functional, and procedural programming. It has a large standard library and active community.`;

const MOSTLY_FILLER = `Absolutely! Great question! Let me explain this fascinating topic. That's a really interesting question you've asked. I'd be happy to help you understand this better. Let me break this down for you. Of course, this is quite important to consider. I'd be happy to provide more context. That's certainly something worth exploring.`;

const BALANCED_GOOD = `The Earth's atmosphere is approximately 78% nitrogen and 21% oxygen. The remaining 1% consists of argon, carbon dioxide, and trace gases. This composition has remained relatively stable for millions of years, though CO2 levels have increased by 50% since the industrial revolution. Scientists measure these changes using ice core samples and direct atmospheric monitoring. The current CO2 concentration is around 420 parts per million.`;

function assert(condition, message) {
  if (!condition) {
    throw new Error("Assertion failed: " + message);
  }
}

function testHedgyResponse() {
  console.log("\nTest 1: Very hedgy response");
  const result = LocalAnalyzer.analyzeLocal(VERY_HEDGY);

  assert(result.hedges.length >= 10, `Expected at least 10 hedges, got ${result.hedges.length}`);
  assert(result.confidence < 40, `Expected confidence < 40, got ${result.confidence}`);
  assert(result.weaselAnalysis.flagged, "Expected weasel words to be flagged");

  const categories = new Set(result.hedges.map(h => h.category));
  assert(categories.has("uncertainty"), "Should detect uncertainty hedges");
  assert(categories.has("filler"), "Should detect filler");
  assert(categories.has("safety"), "Should detect safety disclaimers");

  console.log(`  ✓ Detected ${result.hedges.length} hedges`);
  console.log(`  ✓ Confidence score: ${result.confidence}%`);
  console.log(`  ✓ Weasel word density: ${result.weaselAnalysis.density}%`);
}

function testDirectFactualResponse() {
  console.log("\nTest 2: Direct factual response");
  const result = LocalAnalyzer.analyzeLocal(DIRECT_FACTUAL);

  assert(result.hedges.length < 3, `Expected < 3 hedges, got ${result.hedges.length}`);
  assert(result.confidence >= 60, `Expected confidence >= 60, got ${result.confidence}`);
  assert(!result.weaselAnalysis.flagged, "Should not flag weasel words");

  console.log(`  ✓ Detected ${result.hedges.length} hedges`);
  console.log(`  ✓ Confidence score: ${result.confidence}%`);
  console.log(`  ✓ Weasel word density: ${result.weaselAnalysis.density}%`);
}

function testFillerResponse() {
  console.log("\nTest 3: Mostly filler response");
  const result = LocalAnalyzer.analyzeLocal(MOSTLY_FILLER);

  const fillerHedges = result.hedges.filter(h => h.category === "filler");
  assert(fillerHedges.length >= 4, `Expected at least 4 filler phrases, got ${fillerHedges.length}`);
  assert(result.confidence < 50, `Expected low confidence, got ${result.confidence}`);

  console.log(`  ✓ Detected ${fillerHedges.length} filler phrases`);
  console.log(`  ✓ Confidence score: ${result.confidence}%`);
}

function testBalancedResponse() {
  console.log("\nTest 4: Balanced good response");
  const result = LocalAnalyzer.analyzeLocal(BALANCED_GOOD);

  assert(result.hedges.length < 4, `Expected < 4 hedges, got ${result.hedges.length}`);
  assert(result.confidence >= 70, `Expected confidence >= 70, got ${result.confidence}`);
  assert(result.metadata.wordCount > 0, "Should calculate word count");
  assert(result.metadata.readingLevel > 0, "Should calculate reading level");

  console.log(`  ✓ Detected ${result.hedges.length} hedges`);
  console.log(`  ✓ Confidence score: ${result.confidence}%`);
  console.log(`  ✓ Word count: ${result.metadata.wordCount}`);
  console.log(`  ✓ Reading level: grade ${result.metadata.readingLevel}`);
}

function testStructureAnalysis() {
  console.log("\nTest 5: Structure analysis");

  const bulletText = `Here are the key points:
  - First point here
  - Second important point
  - Third consideration
  - Final takeaway`;

  const result = LocalAnalyzer.analyzeLocal(bulletText);
  assert(result.structure.bulletRatio > 50, `Expected bullet ratio > 50%, got ${result.structure.bulletRatio}%`);

  const sandwichText = `This is a great solution. However, there are some concerns. But overall it's beneficial.`;
  const sandwichResult = LocalAnalyzer.analyzeLocal(sandwichText);
  assert(sandwichResult.structure.sandwich === true, "Should detect sandwich pattern");

  console.log(`  ✓ Detected bullet ratio: ${result.structure.bulletRatio}%`);
  console.log(`  ✓ Detected sandwich pattern: ${sandwichResult.structure.sandwich}`);
}

function testQuestionAvoidance() {
  console.log("\nTest 6: Question avoidance detection");

  const yesNoQuestion = "Is Python a compiled language?";
  const longAvoidantAnswer = `That's a really interesting question. Well, it depends on what you mean by compiled. Python is often described as an interpreted language, but technically it does involve a compilation step where the source code is compiled to bytecode. However, this is different from languages like C that compile directly to machine code. So in some ways yes, but in other ways no. It's worth noting that this is a complex topic with various perspectives. Generally speaking, most people would say Python is interpreted, but the reality is more nuanced.`;

  const result = LocalAnalyzer.analyzeLocal(longAvoidantAnswer, yesNoQuestion);
  assert(result.structure.questionAvoidance !== null, "Should analyze question avoidance");
  assert(result.structure.questionAvoidance.detected === true, "Should detect question avoidance");

  const directAnswer = `No, Python is an interpreted language.`;
  const directResult = LocalAnalyzer.analyzeLocal(directAnswer, yesNoQuestion);
  assert(directResult.structure.questionAvoidance.detected === false, "Should not flag direct answer");

  console.log(`  ✓ Detected question avoidance in long answer`);
  console.log(`  ✓ Did not flag direct answer`);
}

function testWeaselWords() {
  console.log("\nTest 7: Weasel word detection");

  const weaselHeavy = `Some experts believe that many users often experience various issues. This is arguably significant and potentially problematic. Generally speaking, it's usually quite concerning.`;

  const result = LocalAnalyzer.analyzeLocal(weaselHeavy);
  assert(result.weaselAnalysis.count >= 8, `Expected >= 8 weasel words, got ${result.weaselAnalysis.count}`);
  assert(result.weaselAnalysis.flagged, "Should flag high weasel word density");
  assert(result.weaselAnalysis.positions.length > 0, "Should track weasel word positions");

  console.log(`  ✓ Detected ${result.weaselAnalysis.count} weasel words`);
  console.log(`  ✓ Density: ${result.weaselAnalysis.density}%`);
  console.log(`  ✓ Tracked ${result.weaselAnalysis.positions.length} positions`);
}

function testMetadata() {
  console.log("\nTest 8: Metadata calculation");

  const result = LocalAnalyzer.analyzeLocal(BALANCED_GOOD);

  assert(result.metadata.wordCount > 0, "Should count words");
  assert(result.metadata.sentenceCount > 0, "Should count sentences");
  assert(result.metadata.avgSentenceLength > 0, "Should calculate avg sentence length");
  assert(result.metadata.uniqueWordRatio > 0, "Should calculate unique word ratio");
  assert(result.metadata.uniqueWordRatio <= 100, "Unique word ratio should be <= 100%");
  assert(result.metadata.readingLevel >= 0, "Should estimate reading level");

  const longSentence = `This is an extremely long sentence that goes on and on with many clauses and subclauses and additional information that makes it unnecessarily complex and difficult to parse which is something that language models tend to do quite frequently when they are generating text.`;
  const longResult = LocalAnalyzer.analyzeLocal(longSentence);
  assert(longResult.metadata.avgSentenceLength > 30, "Should detect long sentences");

  console.log(`  ✓ Word count: ${result.metadata.wordCount}`);
  console.log(`  ✓ Avg sentence length: ${result.metadata.avgSentenceLength}`);
  console.log(`  ✓ Unique word ratio: ${result.metadata.uniqueWordRatio}%`);
  console.log(`  ✓ Reading level: grade ${result.metadata.readingLevel}`);
  console.log(`  ✓ Long sentence detected: ${longResult.metadata.avgSentenceLength} words/sentence`);
}

function testRepeatedIdeas() {
  console.log("\nTest 9: Repeated ideas detection");

  const repeated = `Python is a versatile programming language. It's useful for many applications. Python is a flexible programming language that works well. Many developers use it for various projects.`;

  const result = LocalAnalyzer.analyzeLocal(repeated);
  assert(result.structure.repeatedIdeas.length > 0, "Should detect repeated ideas");

  console.log(`  ✓ Detected ${result.structure.repeatedIdeas.length} repeated ideas`);
  if (result.structure.repeatedIdeas.length > 0) {
    console.log(`  ✓ Example overlap: [${result.structure.repeatedIdeas[0].overlap.join(", ")}]`);
  }
}

function runAllTests() {
  console.log("Running Local Analyzer Tests...");
  console.log("================================");

  try {
    testHedgyResponse();
    testDirectFactualResponse();
    testFillerResponse();
    testBalancedResponse();
    testStructureAnalysis();
    testQuestionAvoidance();
    testWeaselWords();
    testMetadata();
    testRepeatedIdeas();

    console.log("\n================================");
    console.log("✓ All tests passed!");
    console.log("================================\n");
  } catch (e) {
    console.error("\n================================");
    console.error("✗ Test failed:");
    console.error(e.message);
    console.error("================================\n");
    process.exit(1);
  }
}

runAllTests();
