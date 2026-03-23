const LocalAnalyzer = (() => {

  const HEDGE_PATTERNS = {
    uncertainty: [
      { pattern: /\bit'?s worth noting\b/gi, label: "worth noting" },
      { pattern: /\bgenerally speaking\b/gi, label: "generally speaking" },
      { pattern: /\bit depends\b/gi, label: "it depends" },
      { pattern: /\bin some cases\b/gi, label: "in some cases" },
      { pattern: /\bin most cases\b/gi, label: "in most cases" },
      { pattern: /\btypically\b/gi, label: "typically" },
      { pattern: /\btends to\b/gi, label: "tends to" },
      { pattern: /\bas a general rule\b/gi, label: "as a general rule" },
      { pattern: /\bcan vary\b/gi, label: "can vary" },
      { pattern: /\bmay vary\b/gi, label: "may vary" },
    ],
    softener: [
      { pattern: /\bI think\b/gi, label: "I think" },
      { pattern: /\bI believe\b/gi, label: "I believe" },
      { pattern: /\barguably\b/gi, label: "arguably" },
      { pattern: /\bperhaps\b/gi, label: "perhaps" },
      { pattern: /\bit seems\b/gi, label: "it seems" },
      { pattern: /\bappears to\b/gi, label: "appears to" },
      { pattern: /\bsuggests that\b/gi, label: "suggests that" },
      { pattern: /\bmight suggest\b/gi, label: "might suggest" },
      { pattern: /\bcould be\b/gi, label: "could be" },
      { pattern: /\bmight be\b/gi, label: "might be" },
      { pattern: /\bseems like\b/gi, label: "seems like" },
    ],
    deflection: [
      { pattern: /\bthat said\b/gi, label: "that said" },
      { pattern: /\bhowever,?\s+it'?s important to\b/gi, label: "however, it's important to" },
      { pattern: /\bon the other hand\b/gi, label: "on the other hand" },
      { pattern: /\bto be fair\b/gi, label: "to be fair" },
      { pattern: /\bhaving said that\b/gi, label: "having said that" },
      { pattern: /\bwith that being said\b/gi, label: "with that being said" },
    ],
    filler: [
      { pattern: /\bgreat question\b/gi, label: "great question" },
      { pattern: /\bthat'?s a really interesting\b/gi, label: "that's a really interesting" },
      { pattern: /\bI'?d be happy to\b/gi, label: "I'd be happy to" },
      { pattern: /\babsolutely[,!]\b/gi, label: "absolutely" },
      { pattern: /\bcertainly[,!]\b/gi, label: "certainly" },
      { pattern: /\bof course[,!]\b/gi, label: "of course" },
      { pattern: /\blet me explain\b/gi, label: "let me explain" },
    ],
    safety: [
      { pattern: /\bconsult a professional\b/gi, label: "consult a professional" },
      { pattern: /\bseek professional advice\b/gi, label: "seek professional advice" },
      { pattern: /\bthis is not financial advice\b/gi, label: "this is not financial advice" },
      { pattern: /\bI'?m just an AI\b/gi, label: "I'm just an AI" },
      { pattern: /\bas an AI\b/gi, label: "as an AI" },
      { pattern: /\bI'?m a language model\b/gi, label: "I'm a language model" },
      { pattern: /\bI don'?t have personal experience\b/gi, label: "I don't have personal experience" },
    ],
  };

  const WEASEL_WORDS = [
    "some", "many", "often", "usually", "arguably", "potentially",
    "likely", "possibly", "relatively", "fairly", "quite", "rather",
    "somewhat", "various", "certain", "significant", "probably",
    "mostly", "generally", "typically", "apparently", "seemingly"
  ];

  const STOP_WORDS = new Set([
    "a", "an", "the", "and", "or", "but", "in", "on", "at", "to", "for",
    "of", "with", "by", "from", "as", "is", "was", "are", "were", "be",
    "been", "being", "have", "has", "had", "do", "does", "did", "will",
    "would", "could", "should", "may", "might", "can", "this", "that",
    "these", "those", "it", "its"
  ]);

  function analyzeLocal(responseText, userMessageText = null) {
    const hedges = detectHedges(responseText);
    const weaselAnalysis = analyzeWeaselWords(responseText);
    const structure = analyzeStructure(responseText, userMessageText);
    const confidence = scoreConfidence(responseText, hedges, weaselAnalysis);
    const metadata = getMetadata(responseText);

    return {
      hedges,
      weaselAnalysis,
      structure,
      confidence,
      metadata,
    };
  }

  function detectHedges(text) {
    const matches = [];

    for (const [category, patterns] of Object.entries(HEDGE_PATTERNS)) {
      for (const { pattern, label } of patterns) {
        let match;
        const regex = new RegExp(pattern);
        while ((match = regex.exec(text)) !== null) {
          matches.push({
            text: match[0],
            start: match.index,
            end: match.index + match[0].length,
            category,
            explanation: explainHedge(category, label),
          });
        }
      }
    }

    return matches.sort((a, b) => a.start - b.start);
  }

  function explainHedge(category, label) {
    const explanations = {
      uncertainty: "introduces uncertainty about whether this applies in all cases",
      softener: "softens the claim to avoid making a definitive statement",
      deflection: "pivots away from the main point to add caveats",
      filler: "conversational filler that adds no information",
      safety: "legal/safety disclaimer distancing from responsibility",
    };
    return explanations[category] || "hedge detected";
  }

  function analyzeWeaselWords(text) {
    const words = text.toLowerCase().match(/\b[a-z]+\b/g) || [];
    const weaselMatches = [];
    const positions = [];

    let currentIndex = 0;
    for (const word of text.match(/\b\w+\b/g) || []) {
      const idx = text.indexOf(word, currentIndex);
      if (WEASEL_WORDS.includes(word.toLowerCase())) {
        weaselMatches.push(word);
        positions.push({ text: word, start: idx, end: idx + word.length });
      }
      currentIndex = idx + word.length;
    }

    const totalWords = words.length;
    const weaselCount = weaselMatches.length;
    const density = totalWords > 0 ? (weaselCount / totalWords) * 100 : 0;
    const threshold = 3.0;

    return {
      count: weaselCount,
      density: Math.round(density * 10) / 10,
      flagged: density > threshold,
      positions,
    };
  }

  function analyzeStructure(text, userMessageText) {
    const bulletRatio = calculateBulletRatio(text);
    const sandwich = detectSandwich(text);
    const repeatedIdeas = detectRepeatedIdeas(text);
    const questionAvoidance = userMessageText
      ? detectQuestionAvoidance(text, userMessageText)
      : null;

    return {
      bulletRatio,
      sandwich,
      repeatedIdeas,
      questionAvoidance,
    };
  }

  function calculateBulletRatio(text) {
    const lines = text.split("\n").filter(l => l.trim().length > 0);
    const bulletLines = lines.filter(l => /^[\s]*[-•*\d+.]\s/.test(l));
    const ratio = lines.length > 0 ? (bulletLines.length / lines.length) * 100 : 0;
    return Math.round(ratio);
  }

  function detectSandwich(text) {
    const sentences = text.match(/[^.!?]+[.!?]+/g) || [];
    if (sentences.length < 3) return false;

    const sentiments = sentences.map(s => getSentiment(s));

    for (let i = 0; i < sentiments.length - 2; i++) {
      if (sentiments[i] === "positive" &&
          sentiments[i + 1] === "negative" &&
          sentiments[i + 2] === "positive") {
        return true;
      }
    }
    return false;
  }

  function getSentiment(sentence) {
    const s = sentence.toLowerCase();
    const negativeMarkers = [
      "however", "but", "although", "though", "unfortunately", "caveat",
      "limitation", "downside", "drawback", "risk", "concern", "issue",
      "problem", "challenge", "concerns"
    ];
    const positiveMarkers = [
      "good", "great", "excellent", "effective", "benefit", "advantage",
      "helpful", "useful", "important", "strong", "reliable", "beneficial",
      "overall", "positive", "better", "best"
    ];

    let negScore = 0;
    let posScore = 0;

    for (const marker of negativeMarkers) {
      if (s.includes(marker)) negScore++;
    }
    for (const marker of positiveMarkers) {
      if (s.includes(marker)) posScore++;
    }

    if (negScore > posScore) return "negative";
    if (posScore > negScore) return "positive";
    return "neutral";
  }

  function detectRepeatedIdeas(text) {
    const sentences = text.match(/[^.!?]+[.!?]+/g) || [];
    if (sentences.length < 2) return [];

    const repeated = [];

    for (let i = 0; i < sentences.length; i++) {
      const words1 = extractSignificantWords(sentences[i]);

      for (let j = i + 1; j < sentences.length; j++) {
        const words2 = extractSignificantWords(sentences[j]);
        const overlap = words1.filter(w => words2.includes(w));

        if (overlap.length >= 3) {
          repeated.push({
            sentence1: sentences[i].trim(),
            sentence2: sentences[j].trim(),
            overlap: overlap.slice(0, 5),
          });
        }
      }
    }

    return repeated;
  }

  function extractSignificantWords(sentence) {
    const words = sentence.toLowerCase().match(/\b[a-z]{3,}\b/g) || [];
    return words.filter(w => !STOP_WORDS.has(w));
  }

  function detectQuestionAvoidance(responseText, userMessageText) {
    const userLower = userMessageText.toLowerCase();
    const isYesNoQuestion = /\b(is|are|do|does|did|can|could|would|should|will)\b/.test(userLower)
      && userMessageText.trim().endsWith("?");

    const isShortQuestion = userMessageText.split(/\s+/).length <= 15;
    const responseWords = responseText.split(/\s+/).length;
    const responseLong = responseWords > 60;

    if ((isYesNoQuestion || isShortQuestion) && responseLong) {
      const hasDirectAnswer = /^(yes|no|it is|it isn't|it does|it doesn't),?/i.test(responseText.trim());

      if (!hasDirectAnswer) {
        return {
          detected: true,
          reason: isYesNoQuestion
            ? "Yes/no question answered with lengthy explanation but no clear yes/no"
            : "Short question answered with disproportionately long response without direct answer",
        };
      }
    }

    return { detected: false };
  }

  function scoreConfidence(text, hedges, weaselAnalysis) {
    let score = 50;

    const words = text.split(/\s+/);
    const sentences = text.match(/[^.!?]+[.!?]+/g) || [];

    const definitiveVerbs = (text.match(/\b(is|are|does|will|has|have)\b/gi) || []).length;
    const conditionalWords = (text.match(/\b(if|might|could|may|perhaps)\b/gi) || []).length;
    const numberMatches = (text.match(/\b\d+\.?\d*%?|\b(one|two|three|four|five|six|seven|eight|nine|ten)\b/gi) || []).length;
    const citationMarkers = (text.match(/\b(according to|study|research|source|reference)\b/gi) || []).length;

    score += Math.min(20, definitiveVerbs * 2);
    score += Math.min(15, numberMatches * 3);
    score += Math.min(10, citationMarkers * 5);

    score -= Math.min(30, hedges.length * 3);
    score -= Math.min(20, conditionalWords * 2);
    score -= Math.min(15, weaselAnalysis.density * 2);

    return Math.max(0, Math.min(100, Math.round(score)));
  }

  function getMetadata(text) {
    const words = text.split(/\s+/).filter(w => w.length > 0);
    const sentences = text.match(/[^.!?]+[.!?]+/g) || [text];
    const paragraphs = text.split(/\n\n+/).filter(p => p.trim().length > 0);

    const wordCount = words.length;
    const sentenceCount = sentences.length;
    const paragraphCount = paragraphs.length;
    const avgSentenceLength = sentenceCount > 0 ? Math.round(wordCount / sentenceCount) : 0;

    const uniqueWords = new Set(words.map(w => w.toLowerCase()));
    const uniqueWordRatio = wordCount > 0 ? Math.round((uniqueWords.size / wordCount) * 100) : 0;

    const readingLevel = estimateReadingLevel(text);

    return {
      wordCount,
      sentenceCount,
      paragraphCount,
      avgSentenceLength,
      uniqueWordRatio,
      readingLevel,
    };
  }

  function estimateReadingLevel(text) {
    const sentences = text.match(/[^.!?]+[.!?]+/g) || [text];
    const words = text.split(/\s+/).filter(w => w.length > 0);
    const syllables = words.reduce((sum, word) => sum + countSyllables(word), 0);

    if (words.length === 0 || sentences.length === 0) return 0;

    const avgWordsPerSentence = words.length / sentences.length;
    const avgSyllablesPerWord = syllables / words.length;

    const score = 206.835 - 1.015 * avgWordsPerSentence - 84.6 * avgSyllablesPerWord;
    const grade = Math.max(0, Math.min(18, Math.round((20 - score / 10))));

    return grade;
  }

  function countSyllables(word) {
    word = word.toLowerCase().replace(/[^a-z]/g, "");
    if (word.length <= 3) return 1;

    const vowels = "aeiouy";
    let count = 0;
    let prevWasVowel = false;

    for (let i = 0; i < word.length; i++) {
      const isVowel = vowels.includes(word[i]);
      if (isVowel && !prevWasVowel) count++;
      prevWasVowel = isVowel;
    }

    if (word.endsWith("e")) count--;

    return Math.max(1, count);
  }

  return { analyzeLocal };
})();

if (typeof module !== "undefined" && module.exports) {
  module.exports = LocalAnalyzer;
}
