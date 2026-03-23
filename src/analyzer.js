const GlassboxAnalyzer = (() => {

  function quickStats(text) {
    const words = text.split(/\s+/).length;
    const sentences = (text.match(/[^.!?]+[.!?]+/g) || [text]).length;
    return { words, sentences };
  }

  function simpleHash(str) {
    let hash = 0;
    for (let i = 0; i < str.length; i++) {
      const char = str.charCodeAt(i);
      hash = ((hash << 5) - hash) + char;
      hash = hash & hash;
    }
    return Math.abs(hash).toString(36);
  }

  async function deepAnalyze(text, apiKey, provider, userMessage = null) {
    if (!apiKey) return null;

    const contentHash = simpleHash(text.slice(0, 500));
    const cacheKey = `gb_cache_${contentHash}`;

    if (typeof chrome !== "undefined" && chrome.storage) {
      try {
        const cached = await new Promise(resolve => {
          chrome.storage.local.get([cacheKey], result => resolve(result[cacheKey]));
        });

        if (cached && cached.timestamp) {
          const age = Date.now() - cached.timestamp;
          const maxAge = 24 * 60 * 60 * 1000;

          if (age < maxAge) {
            console.log("[Glassbox] Using cached analysis");
            return cached.data;
          }
        }
      } catch (e) {
        console.log("[Glassbox] Cache check failed:", e.message);
      }
    }

    const userQuestionSection = userMessage ? `
USER'S ORIGINAL QUESTION:
"""
${userMessage}
"""
` : "";

    const prompt = `You are Glassbox, an AI transparency tool. Analyze this LLM-generated response and return a JSON object. Be specific to THIS response, not generic.
${userQuestionSection}
RESPONSE TO ANALYZE:
"""
${text.slice(0, 4000)}
"""

Return ONLY valid JSON with this exact structure:
{
  "response_type": "direct_answer" | "framework" | "conditional" | "refusal" | "redirect",
  "overall_trust": "high" | "moderate" | "low" | "not_applicable",
  "trust_explanation": "1-2 sentence plain-language summary. Mention source quality if relevant. If trust is 'not_applicable', explain that this is advisory/opinion rather than factual",
  "source_quality": "well-cited" | "partially-cited" | "uncited",
  "helpfulness": 0-100,
  "directness_score": 0-100,
  "directness_note": "brief note on whether it actually answers the question or dances around it",
  "flags": [
    {
      "text": "exact quote from the response (keep short, under 15 words)",
      "type": "hedge" | "unsupported_claim" | "vague" | "deflection" | "filler" | "confident_claim",
      "severity": "info" | "warning" | "concern",
      "explanation": "1 sentence explaining what's happening here in plain language, specific to this quote",
      "direct_alternative": "how this could be stated more directly and specifically (only for hedge, vague, and deflection flags, leave null for info/confident_claim flags)"
    }
  ],
  "claims": [
    {
      "text": "the factual claim made",
      "checkable": true | false,
      "confidence": "likely true" | "plausible" | "uncertain" | "dubious",
      "note": "brief note on why you rated it this way"
    }
  ],
  "summary_bullets": [
    "2-4 short bullet points a normal person would want to know about this response"
  ],
  "rephrase_suggestion": {
    "should_rephrase": true | false,
    "original_issue": "brief explanation of why the question got a vague response",
    "better_prompt": "a rephrased version of the user's question that would likely get a more direct, specific answer",
    "why_better": "one sentence on what the rephrase changes"
  }
}

Response Type Definitions:
- "direct_answer": Actually answers the question asked with a clear position or answer
- "framework": Gives a way to think about it but doesn't answer. Example: numbered lists of "considerations" for a decision question
- "conditional": Says "it depends" and gives scenarios without committing to an answer
- "refusal": Declines to answer
- "redirect": Answers a different question than what was asked

Directness Scoring Rules (CRITICAL):
- If user asked yes/no question and response never says yes, no, or clear synonyms (absolutely, definitely not, etc.), directness score CAPS AT 40% regardless of thoroughness
- If response ends with "tell me more" or "it depends on your situation" language, that's a deflection — add flag and reduce directness
- A numbered list of considerations is NOT a direct answer to a decision question. It's a framework. Label response_type accordingly and score directness ≤ 50%
- Direct answers can still be hedged or qualified, but they must commit to a position

Source Quality Definitions:
- "well-cited": Response references specific named sources (e.g., "Purdue University study", "ResearchGate", named institutions), includes links, or cites specific publications
- "partially-cited": Some claims have sources, others don't, or sources are vague (e.g., "studies show")
- "uncited": No specific sources named, purely claims without attribution

Trust vs Helpfulness:
- Trust = "can I rely on the specific claims made" (factual accuracy + source quality)
- Helpfulness = "is this response useful/actionable" (utility)
- Response with no checkable claims should get trust: "not_applicable" with explanation that it's advisory/opinion
- High helpfulness + low directness is valid (e.g. thoughtful framework for complex question)
- A conditional/nuanced response that is well-cited should be eligible for "high trust"
- Only uncited conditional responses should cap at "moderate" trust
- Don't give "high trust" just because response is long or thoughtful
- The trust_explanation should mention source quality when it's a factor

Rephrase Suggestion Rules:
Include rephrase_suggestion when:
- The response_type is 'framework' or 'conditional'
- OR directness_score is below 50
- OR the response never gives a clear answer to a yes/no question

The better_prompt should:
- Add specificity (age, situation, constraints) if the original was too open-ended
- Reframe opinion questions as 'given X situation, what would you recommend' questions
- Turn 'should I' questions into 'what are the concrete pros and cons for someone who [specific situation]' questions
- Ask for evidence or sources explicitly if the original didn't
- Be something the user could actually copy-paste into a new chat

Set should_rephrase to false if the response was already direct (directness > 70 and response_type is direct_answer). Don't suggest rephrasing when the response was good.

General Rules:
- flags should cover the most notable 3-8 moments in the response, not every sentence
- Mark genuinely confident, well-supported statements as "confident_claim" with severity "info" so users see what IS trustworthy too
- claims should only include things that are factually checkable, not opinions or advice
- summary_bullets should be conversational and useful, like a smart friend pointing things out
- Be brutally honest about directness — users need to know when they're getting a real answer vs a framework
- For hedge, vague, and deflection flags, include a direct_alternative that shows how a well-informed, specific source would state the same information. Replace "some studies suggest" with a plausible specific citation format. Replace "it depends" with the key factor it actually depends on. Replace "many experts believe" with what the mainstream scientific consensus actually is. The direct_alternative should be what you'd expect from a domain expert, not an AI chatbot.
- CRITICAL: Before flagging a statement as "unsupported_claim", check if there is a citation nearby (within 1-2 sentences before or after). If the statement is followed by a specific source citation (named institution, study, publication, or link), DO NOT flag it as unsupported. Only flag truly uncited claims.
- Only JSON, no markdown fences, no preamble`;

    try {
      let content;

      if (provider === "anthropic") {
        const response = await fetch("https://api.anthropic.com/v1/messages", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-api-key": apiKey,
            "anthropic-version": "2023-06-01",
            "anthropic-dangerous-direct-browser-access": "true",
          },
          body: JSON.stringify({
            model: "claude-sonnet-4-20250514",
            max_tokens: 2048,
            messages: [{ role: "user", content: prompt }],
          }),
        });
        if (!response.ok) {
          console.log("[Glassbox] Anthropic error:", response.status);
          return null;
        }
        const data = await response.json();
        content = data.content?.[0]?.text || "";

      } else {
        const response = await fetch("https://api.openai.com/v1/chat/completions", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "Authorization": `Bearer ${apiKey}`,
          },
          body: JSON.stringify({
            model: "gpt-4o-mini",
            messages: [{ role: "user", content: prompt }],
            temperature: 0.2,
            max_tokens: 2048,
          }),
        });
        if (!response.ok) {
          console.log("[Glassbox] OpenAI error:", response.status);
          return null;
        }
        const data = await response.json();
        content = data.choices?.[0]?.message?.content || "";
      }

      const parsed = parseJSON(content);

      if (parsed && typeof chrome !== "undefined" && chrome.storage) {
        try {
          await new Promise(resolve => {
            chrome.storage.local.set({
              [cacheKey]: {
                data: parsed,
                timestamp: Date.now()
              }
            }, resolve);
          });

          await new Promise(resolve => {
            chrome.storage.local.get(["gb_analysis_count", "gb_analysis_date"], result => {
              const today = new Date().toDateString();
              const count = result.gb_analysis_date === today ? (result.gb_analysis_count || 0) + 1 : 1;
              chrome.storage.local.set({
                gb_analysis_count: count,
                gb_analysis_date: today
              }, resolve);
            });
          });

          console.log("[Glassbox] Analysis cached");
        } catch (e) {
          console.log("[Glassbox] Cache save failed:", e.message);
        }
      }

      return parsed;

    } catch (e) {
      console.log("[Glassbox] Analysis error:", e.message);
      return null;
    }
  }

  function parseJSON(text) {
    try {
      const cleaned = text.replace(/```json\s*/g, "").replace(/```\s*/g, "").trim();
      return JSON.parse(cleaned);
    } catch (e) {
      const match = text.match(/\{[\s\S]*\}/);
      if (match) {
        try { return JSON.parse(match[0]); }
        catch (e2) { return null; }
      }
      return null;
    }
  }

  return { quickStats, deepAnalyze };
})();
