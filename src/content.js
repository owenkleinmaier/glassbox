const state = {
  enabled: true,
  apiKey: null,
  apiProvider: "openai",
  processedMessages: new WeakSet(),
  analysisQueue: [],
  isProcessingQueue: false,
};

function init() {
  loadSettings();
  observeMessages();
  listenForPopupMessages();
  console.log("[Glassbox] Initialized on", detectSite());
}

function loadSettings() {
  chrome.storage.local.get(["gbEnabled", "gbApiKey", "gbApiProvider"], (data) => {
    state.enabled = data.gbEnabled !== false;
    state.apiKey = data.gbApiKey || null;
    state.apiProvider = data.gbApiProvider || "openai";
  });
}

function detectSite() {
  const host = location.hostname;
  if (host.includes("chatgpt.com") || host.includes("chat.openai.com")) return "chatgpt";
  if (host.includes("claude.ai")) return "claude";
  if (host.includes("gemini.google.com")) return "gemini";
  return "unknown";
}

function getAssistantMessageSelector() {
  const site = detectSite();
  if (site === "chatgpt") {
    return '[data-message-author-role="assistant"], [data-role="assistant"], [data-message-author="assistant"], .agent-turn';
  }
  if (site === "claude") {
    return '.font-claude-response, [data-testid="ai-message"], .font-claude-message, [data-testid="message-assistant"], .assistant-message';
  }
  if (site === "gemini") {
    return '.model-response, [data-test-id="model-response"], .gemini-response';
  }
  return null;
}

function getMessageContentEl(el) {
  return el.querySelector(".standard-markdown")
    || el.querySelector(".progressive-markdown")
    || el.querySelector(".markdown")
    || el.querySelector(".prose")
    || el.querySelector('[class*="markdown"]')
    || el;
}

function getUserMessage(assistantMsgEl) {
  const site = detectSite();
  let userSelector;

  if (site === "chatgpt") {
    userSelector = '[data-message-author-role="user"], [data-role="user"], [data-message-author="user"], .user-turn';
  } else if (site === "claude") {
    userSelector = '[data-testid="human-message"], .font-user-message, [data-testid="message-human"], .user-message';
  } else if (site === "gemini") {
    userSelector = '.user-query, [data-test-id="user-query"], .gemini-user-message';
  } else {
    return null;
  }

  let currentEl = assistantMsgEl.previousElementSibling;

  while (currentEl) {
    if (currentEl.matches(userSelector)) {
      const contentEl = getMessageContentEl(currentEl);
      const text = (contentEl.innerText || contentEl.textContent || "").trim();
      return text || null;
    }
    currentEl = currentEl.previousElementSibling;
  }

  return null;
}

function observeMessages() {
  const selector = getAssistantMessageSelector();
  if (!selector) return;

  let debounceTimer = null;

  function scanAndProcess() {
    if (!state.enabled) return;
    const messages = document.querySelectorAll(selector);
    messages.forEach((msg) => {
      if (state.processedMessages.has(msg)) return;

      const contentEl = getMessageContentEl(msg);
      const text = (contentEl.innerText || contentEl.textContent || "").trim();
      if (text.length < 30) return;

      if (isStillStreaming(msg)) return;

      state.processedMessages.add(msg);
      processMessage(msg, contentEl, text);
    });
  }

  function debouncedScan() {
    if (debounceTimer) clearTimeout(debounceTimer);
    debounceTimer = setTimeout(scanAndProcess, 800);
  }

  const observer = new MutationObserver(debouncedScan);
  observer.observe(document.body, { childList: true, subtree: true, characterData: true });

  setTimeout(scanAndProcess, 2000);
  setTimeout(scanAndProcess, 5000);
}

function isStillStreaming(msg) {
  if (msg.querySelector('[data-is-streaming="true"]')) return true;
  if (msg.querySelector(".result-streaming")) return true;
  const cursor = msg.querySelector(".cursor, .blinking-cursor");
  if (cursor) return true;
  return false;
}

async function processMessage(msgEl, contentEl, text) {
  const stats = GlassboxAnalyzer.quickStats(text);
  const userMessage = getUserMessage(msgEl);

  if (state.apiKey) {
    insertBanner(contentEl, {
      state: "loading",
      stats,
    });

    queueAnalysis({ msgEl, contentEl, text, stats, userMessage });
  } else {
    if (typeof LocalAnalyzer !== "undefined") {
      const localAnalysis = LocalAnalyzer.analyzeLocal(text, userMessage);
      insertLocalBanner(contentEl, localAnalysis, stats);
      applyLocalHighlights(contentEl, localAnalysis.hedges, localAnalysis.weaselAnalysis.positions);

      if (typeof Tracker !== "undefined") {
        Tracker.record(localAnalysis, detectSite());
      }
    } else {
      insertBanner(contentEl, {
        state: "no-key",
        stats,
      });
    }
  }
}

function queueAnalysis(item) {
  state.analysisQueue.push(item);
  if (!state.isProcessingQueue) {
    processQueue();
  }
}

async function processQueue() {
  if (state.analysisQueue.length === 0) {
    state.isProcessingQueue = false;
    return;
  }

  state.isProcessingQueue = true;
  const item = state.analysisQueue.shift();

  const allowed = await checkDailyLimit();
  if (!allowed) {
    updateBannerLimitReached(item.contentEl);
    processQueue();
    return;
  }

  console.log("[Glassbox] Running deep analysis...");
  const analysis = await GlassboxAnalyzer.deepAnalyze(
    item.text,
    state.apiKey,
    state.apiProvider,
    item.userMessage
  );

  if (analysis) {
    console.log("[Glassbox] Analysis complete:", analysis.overall_trust);
    updateBannerWithAnalysis(item.contentEl, analysis, item.stats);
    applySmartHighlights(item.contentEl, analysis.flags || []);

    if (typeof Tracker !== "undefined") {
      Tracker.record(analysis, detectSite());
    }
  } else {
    updateBannerError(item.contentEl);
  }

  if (state.analysisQueue.length > 0) {
    await new Promise(resolve => setTimeout(resolve, 1000));
  }

  processQueue();
}

async function checkDailyLimit() {
  return new Promise(resolve => {
    chrome.storage.local.get(["gb_analysis_count", "gb_analysis_date", "gb_daily_limit"], result => {
      const today = new Date().toDateString();
      const count = result.gb_analysis_date === today ? (result.gb_analysis_count || 0) : 0;
      const limit = result.gb_daily_limit || 50;
      resolve(count < limit);
    });
  });
}

function updateBannerLimitReached(contentEl) {
  const banner = contentEl.querySelector(".gb-banner");
  if (!banner) return;
  banner.innerHTML = `
    <div class="gb-banner-row">
      <div class="gb-brand"><div class="gb-logo"></div><span class="gb-brand-name">Glassbox</span></div>
      <div class="gb-muted-note">Daily analysis limit reached. Limit resets tomorrow.</div>
    </div>
  `;
}

function insertLocalBanner(contentEl, analysis, stats) {
  const existing = contentEl.querySelector(".gb-banner");
  if (existing) existing.remove();

  const banner = document.createElement("div");
  banner.className = "gb-banner";

  const conf = analysis.confidence;
  const confColor = conf >= 70 ? "#22c55e" : conf >= 40 ? "#f59e0b" : "#ef4444";

  banner.innerHTML = `
    <div class="gb-banner-row">
      <div class="gb-brand"><div class="gb-logo"></div><span class="gb-brand-name">Glassbox</span></div>
      <button class="gb-details-btn">Details</button>
    </div>

    <div class="gb-trust-row">
      <div class="gb-local-gauge">
        <div class="gb-gauge-label">${conf}% confident</div>
        <div class="gb-gauge-bar">
          <div class="gb-gauge-fill" style="width: ${conf}%; background: ${confColor}"></div>
        </div>
      </div>
    </div>

    <div class="gb-pills-row">
      ${analysis.hedges.length > 0 ? `<span class="gb-pill-stat gb-pill-warn">${analysis.hedges.length} hedge${analysis.hedges.length !== 1 ? "s" : ""}</span>` : ""}
      ${analysis.weaselAnalysis.flagged ? `<span class="gb-pill-stat gb-pill-warn">${analysis.weaselAnalysis.density}% weasel words</span>` : ""}
      ${analysis.structure.sandwich ? `<span class="gb-pill-stat">sandwich pattern</span>` : ""}
      ${analysis.structure.questionAvoidance?.detected ? `<span class="gb-pill-stat gb-pill-warn">avoids question</span>` : ""}
      <span class="gb-pill-stat">${stats.words} words</span>
    </div>

    <div class="gb-details gb-hidden">
      ${renderLocalHedges(analysis.hedges)}
      ${renderLocalStructure(analysis.structure)}
      ${renderLocalMetadata(analysis.metadata)}
      <div class="gb-section">
        <div class="gb-section-text" style="font-size: 11px; color: #8B5CF6; text-align: center;">
          Add an API key for deep claim analysis
        </div>
      </div>
    </div>
  `;

  const detailsBtn = banner.querySelector(".gb-details-btn");
  const details = banner.querySelector(".gb-details");
  detailsBtn.addEventListener("click", () => {
    details.classList.toggle("gb-hidden");
    detailsBtn.textContent = details.classList.contains("gb-hidden") ? "Details" : "Hide";
  });

  contentEl.insertBefore(banner, contentEl.firstChild);
}

function renderLocalHedges(hedges) {
  if (hedges.length === 0) return "";

  const byCategory = {};
  for (const h of hedges) {
    if (!byCategory[h.category]) byCategory[h.category] = [];
    byCategory[h.category].push(h);
  }

  const rows = Object.entries(byCategory).map(([cat, items]) => {
    return `<div class="gb-local-hedge-row">
      <span class="gb-local-hedge-cat">${cat}</span>
      <span class="gb-local-hedge-count">${items.length}</span>
    </div>`;
  }).join("");

  return `
    <div class="gb-section">
      <div class="gb-section-label">Hedges detected</div>
      <div class="gb-local-hedge-list">${rows}</div>
    </div>
  `;
}

function renderLocalStructure(structure) {
  const items = [];
  if (structure.bulletRatio > 30) items.push(`${structure.bulletRatio}% bullet lists`);
  if (structure.sandwich) items.push("Sandwich pattern (positive-negative-positive)");
  if (structure.repeatedIdeas.length > 0) items.push(`${structure.repeatedIdeas.length} repeated idea${structure.repeatedIdeas.length !== 1 ? "s" : ""}`);
  if (structure.questionAvoidance?.detected) items.push(structure.questionAvoidance.reason);

  if (items.length === 0) return "";

  return `
    <div class="gb-section">
      <div class="gb-section-label">Structure</div>
      ${items.map(i => `<div class="gb-bullet">${i}</div>`).join("")}
    </div>
  `;
}

function renderLocalMetadata(metadata) {
  return `
    <div class="gb-section">
      <div class="gb-section-label">Metrics</div>
      <div class="gb-local-metrics">
        <div class="gb-metric"><span class="gb-metric-label">Avg sentence:</span> ${metadata.avgSentenceLength} words ${metadata.avgSentenceLength > 30 ? "⚠️" : ""}</div>
        <div class="gb-metric"><span class="gb-metric-label">Reading level:</span> Grade ${metadata.readingLevel}</div>
        <div class="gb-metric"><span class="gb-metric-label">Vocabulary:</span> ${metadata.uniqueWordRatio}% unique</div>
      </div>
    </div>
  `;
}

function insertBanner(contentEl, { state: bannerState, stats }) {
  const existing = contentEl.querySelector(".gb-banner");
  if (existing) existing.remove();

  const banner = document.createElement("div");
  banner.className = "gb-banner";

  if (bannerState === "loading") {
    banner.innerHTML = `
      <div class="gb-banner-row">
        <div class="gb-brand"><div class="gb-logo"></div><span class="gb-brand-name">Glassbox</span></div>
        <div class="gb-loading-state">
          <div class="gb-spinner"></div>
          <span class="gb-loading-text">Analyzing response...</span>
        </div>
      </div>
    `;
  } else {
    banner.innerHTML = `
      <div class="gb-banner-row">
        <div class="gb-brand"><div class="gb-logo"></div><span class="gb-brand-name">Glassbox</span></div>
        <div class="gb-muted-note">${stats.words} words &middot; Add an API key in the extension popup for full analysis</div>
      </div>
    `;
  }

  contentEl.insertBefore(banner, contentEl.firstChild);
}

function renderRephraseSuggestion(rephrase) {
  const truncated = rephrase.better_prompt.length > 80
    ? rephrase.better_prompt.slice(0, 80) + "..."
    : rephrase.better_prompt;

  return `
    <div class="gb-rephrase-bar" data-expanded="false">
      <div class="gb-rephrase-preview">
        <span class="gb-rephrase-arrow">→</span>
        <span class="gb-rephrase-label">Try asking:</span>
        <span class="gb-rephrase-truncated">${truncated}</span>
      </div>
      <div class="gb-rephrase-expanded gb-hidden">
        <div class="gb-rephrase-section">
          <div class="gb-section-label">Get a better answer</div>
          <div class="gb-rephrase-issue">${rephrase.original_issue}</div>
        </div>
        <div class="gb-rephrase-prompt-card">
          <div class="gb-rephrase-prompt-text">${rephrase.better_prompt}</div>
          <button class="gb-copy-btn" data-copy-text="${rephrase.better_prompt.replace(/"/g, '&quot;')}">Copy</button>
        </div>
        <div class="gb-rephrase-why">${rephrase.why_better}</div>
      </div>
    </div>
  `;
}

function updateBannerWithAnalysis(contentEl, analysis, stats) {
  const banner = contentEl.querySelector(".gb-banner");
  if (!banner) return;

  const trustColors = {
    high: { bg: "#22c55e", text: "#15803d" },
    moderate: { bg: "#f59e0b", text: "#b45309" },
    low: { bg: "#ef4444", text: "#dc2626" },
    not_applicable: { bg: "#6b7280", text: "#4b5563" },
  };

  const tc = trustColors[analysis.overall_trust] || trustColors.moderate;

  const responseTypeLabels = {
    direct_answer: "Direct answer",
    framework: "Framework",
    conditional: "Conditional",
    refusal: "Refusal",
    redirect: "Redirect"
  };

  const flagCount = (analysis.flags || []).filter(f => f.severity !== "info").length;
  const claimCount = (analysis.claims || []).length;

  const rephraseHtml = analysis.rephrase_suggestion?.should_rephrase ? renderRephraseSuggestion(analysis.rephrase_suggestion) : "";

  banner.innerHTML = `
    <div class="gb-banner-row">
      <div class="gb-brand"><div class="gb-logo"></div><span class="gb-brand-name">Glassbox</span></div>
      <button class="gb-details-btn">Details</button>
    </div>

    <div class="gb-trust-row">
      <div class="gb-trust-badge" style="background: ${tc.bg}15; border-color: ${tc.bg}40; color: ${tc.bg}">
        <span class="gb-trust-dot" style="background: ${tc.bg}"></span>
        ${analysis.overall_trust === "not_applicable" ? "advisory" : analysis.overall_trust + " trust"}
      </div>
      <div class="gb-trust-explanation">${analysis.trust_explanation || ""}</div>
    </div>

    <div class="gb-pills-row">
      ${analysis.response_type ? `<span class="gb-pill-stat">${responseTypeLabels[analysis.response_type] || analysis.response_type}</span>` : ""}
      <span class="gb-pill-stat">${analysis.directness_score || "?"}% direct</span>
      ${analysis.helpfulness !== undefined ? `<span class="gb-pill-stat">${analysis.helpfulness}% helpful</span>` : ""}
      ${analysis.source_quality ? `<span class="gb-pill-stat ${analysis.source_quality === "uncited" ? "gb-pill-warn" : ""}">${analysis.source_quality}</span>` : ""}
      ${flagCount > 0 ? `<span class="gb-pill-stat gb-pill-warn">${flagCount} flag${flagCount !== 1 ? "s" : ""}</span>` : ""}
      ${claimCount > 0 ? `<span class="gb-pill-stat">${claimCount} claim${claimCount !== 1 ? "s" : ""}</span>` : ""}
      <span class="gb-pill-stat">${stats.words} words</span>
    </div>

    ${rephraseHtml}

    <div class="gb-details gb-hidden">
      ${renderBullets(analysis.summary_bullets)}
      ${renderFlags(analysis.flags)}
      ${renderClaims(analysis.claims)}
      ${analysis.directness_note ? `<div class="gb-section"><div class="gb-section-label">Directness</div><div class="gb-section-text">${analysis.directness_note}</div></div>` : ""}
    </div>
  `;

  const detailsBtn = banner.querySelector(".gb-details-btn");
  const details = banner.querySelector(".gb-details");
  detailsBtn.addEventListener("click", () => {
    details.classList.toggle("gb-hidden");
    detailsBtn.textContent = details.classList.contains("gb-hidden") ? "Details" : "Hide";
  });

  const rephraseBar = banner.querySelector(".gb-rephrase-bar");
  if (rephraseBar) {
    const preview = rephraseBar.querySelector(".gb-rephrase-preview");
    const expanded = rephraseBar.querySelector(".gb-rephrase-expanded");

    preview.addEventListener("click", () => {
      const isExpanded = rephraseBar.getAttribute("data-expanded") === "true";
      rephraseBar.setAttribute("data-expanded", !isExpanded);
      expanded.classList.toggle("gb-hidden");
    });

    const copyBtn = banner.querySelector(".gb-copy-btn");
    if (copyBtn) {
      copyBtn.addEventListener("click", async (e) => {
        e.stopPropagation();
        const textToCopy = copyBtn.getAttribute("data-copy-text").replace(/&quot;/g, '"');
        try {
          await navigator.clipboard.writeText(textToCopy);
          const originalText = copyBtn.textContent;
          copyBtn.textContent = "Copied";
          setTimeout(() => {
            copyBtn.textContent = originalText;
          }, 2000);
        } catch (err) {
          console.log("[Glassbox] Copy failed:", err);
        }
      });
    }
  }
}

function renderBullets(bullets) {
  if (!bullets || bullets.length === 0) return "";
  return `
    <div class="gb-section gb-bullets">
      ${bullets.map(b => `<div class="gb-bullet">${b}</div>`).join("")}
    </div>
  `;
}

function renderFlags(flags) {
  if (!flags || flags.length === 0) return "";

  const severityOrder = { concern: 0, warning: 1, info: 2 };
  const sorted = [...flags].sort((a, b) => (severityOrder[a.severity] ?? 2) - (severityOrder[b.severity] ?? 2));

  return `
    <div class="gb-section">
      <div class="gb-section-label">Flags</div>
      <div class="gb-flags-list">
        ${sorted.map(f => {
          const icon = f.severity === "concern" ? "!!" : f.severity === "warning" ? "!" : "i";
          const showAlternative = (f.severity === "warning" || f.severity === "concern") && f.direct_alternative && (f.type === "hedge" || f.type === "vague" || f.type === "deflection");
          return `
            <div class="gb-flag gb-flag-${f.severity}">
              <div class="gb-flag-icon">${icon}</div>
              <div class="gb-flag-body">
                <div class="gb-flag-quote">"${(f.text || "").slice(0, 80)}"</div>
                <div class="gb-flag-explanation">${f.explanation || ""}</div>
                ${showAlternative ? `<div class="gb-flag-alternative">→ ${f.direct_alternative}</div>` : ""}
                <div class="gb-flag-type">${f.type}</div>
              </div>
            </div>
          `;
        }).join("")}
      </div>
    </div>
  `;
}

function buildVerifyURL(claimText, claimConfidence) {
  const scientificTerms = ["study", "research", "disease", "treatment", "cells", "brain", "medical", "health", "clinical", "scientific", "experiment", "analysis", "evidence", "virus", "bacteria", "cancer", "gene", "protein", "hormone", "therapy", "diagnosis"];

  let query = claimText;

  const fillerWords = /\b(basically|essentially|in general|generally|typically|often|usually|sometimes|perhaps|maybe)\b/gi;
  query = query.replace(fillerWords, " ").replace(/\s+/g, " ").trim();

  const isScientific = scientificTerms.some(term => query.toLowerCase().includes(term));

  const numberMatch = query.match(/\b\d+([.,]\d+)?(%|percent|degrees?|years?|times?|mg|ml|km|miles?|pounds?|kg)?\b/);
  if (numberMatch) {
    const start = Math.max(0, numberMatch.index - 30);
    const end = Math.min(query.length, numberMatch.index + numberMatch[0].length + 30);
    const context = query.slice(start, end).trim();
    query = `"${context}"`;
  } else if (isScientific) {
    const coreFactMatch = query.match(/([A-Z][a-z]+(?: [A-Z]?[a-z]+)*)\s+(causes?|prevents?|treats?|affects?|reduces?|increases?)\s+([a-z\s]+)/i);
    if (coreFactMatch) {
      query = `"${coreFactMatch[1]} ${coreFactMatch[2]} ${coreFactMatch[3]}"`;
    }
  }

  if (isScientific && !query.includes("study") && !query.includes("evidence")) {
    query += " study evidence";
  }

  if ((claimConfidence === "dubious" || claimConfidence === "uncertain") && !query.includes("fact check")) {
    query += " fact check";
  }

  query = query.replace(/['"]/g, match => match === '"' ? '"' : "'");

  const encoded = encodeURIComponent(query);
  return `https://google.com/search?q=${encoded}`;
}

function renderClaims(claims) {
  if (!claims || claims.length === 0) return "";

  const confColors = {
    "likely true": "#22c55e",
    "plausible": "#a3e635",
    "uncertain": "#f59e0b",
    "dubious": "#ef4444",
  };

  return `
    <div class="gb-section">
      <div class="gb-section-label">Factual claims</div>
      <div class="gb-claims-list">
        ${claims.map(c => {
          const color = confColors[c.confidence] || "#8B5CF6";
          const verifyUrl = buildVerifyURL(c.text, c.confidence);
          const linkOpacity = c.confidence === "likely true" ? "0.5" : c.confidence === "dubious" || c.confidence === "uncertain" ? "1" : "0.7";
          return `
            <div class="gb-claim">
              <div class="gb-claim-text">${c.text}</div>
              <div class="gb-claim-row">
                <span class="gb-claim-badge" style="background: ${color}18; color: ${color}; border-color: ${color}35">${c.confidence}</span>
                ${c.note ? `<span class="gb-claim-note">${c.note}</span>` : ""}
                <a href="${verifyUrl}" target="_blank" rel="noopener noreferrer" class="gb-verify-link" style="opacity: ${linkOpacity}">verify →</a>
              </div>
            </div>
          `;
        }).join("")}
      </div>
    </div>
  `;
}

function updateBannerError(contentEl) {
  const banner = contentEl.querySelector(".gb-banner");
  if (!banner) return;
  banner.innerHTML = `
    <div class="gb-banner-row">
      <div class="gb-brand"><div class="gb-logo"></div><span class="gb-brand-name">Glassbox</span></div>
      <div class="gb-muted-note">Analysis failed. Check your API key in the popup.</div>
    </div>
  `;
}

function applyLocalHighlights(contentEl, hedges, weaselPositions) {
  const allHighlights = [
    ...hedges.map(h => ({ start: h.start, end: h.end, type: "hedge", category: h.category })),
    ...weaselPositions.map(w => ({ start: w.start, end: w.end, type: "weasel", text: w.text }))
  ].sort((a, b) => a.start - b.start);

  if (allHighlights.length === 0) return;

  const walker = document.createTreeWalker(contentEl, NodeFilter.SHOW_TEXT, null);
  const textNodes = [];
  let node;
  while ((node = walker.nextNode())) {
    if (node.textContent.trim().length > 0 && !node.parentElement?.closest(".gb-banner")) {
      textNodes.push(node);
    }
  }

  let fullText = textNodes.map(n => n.textContent).join("");

  let globalIdx = 0;
  for (const textNode of textNodes) {
    const nodeText = textNode.textContent;
    const nodeStart = globalIdx;
    const nodeEnd = globalIdx + nodeText.length;

    const overlapping = allHighlights.filter(p => p.start < nodeEnd && p.end > nodeStart);
    if (overlapping.length === 0) {
      globalIdx = nodeEnd;
      continue;
    }

    const fragment = document.createDocumentFragment();
    let localOffset = 0;

    for (const pos of overlapping) {
      const relStart = Math.max(0, pos.start - nodeStart);
      const relEnd = Math.min(nodeText.length, pos.end - nodeStart);

      if (relStart > localOffset) {
        fragment.appendChild(document.createTextNode(nodeText.slice(localOffset, relStart)));
      }

      const span = document.createElement("span");
      span.className = pos.type === "hedge" ? "gb-highlight gb-hl-local-hedge" : "gb-highlight gb-hl-local-weasel";
      span.textContent = nodeText.slice(relStart, relEnd);

      fragment.appendChild(span);
      localOffset = relEnd;
    }

    if (localOffset < nodeText.length) {
      fragment.appendChild(document.createTextNode(nodeText.slice(localOffset)));
    }

    textNode.parentNode.replaceChild(fragment, textNode);
    globalIdx = nodeEnd;
  }
}

function applySmartHighlights(contentEl, flags) {
  const validFlags = flags.filter(f => f.text && f.severity !== "info");
  if (validFlags.length === 0) return;

  const walker = document.createTreeWalker(contentEl, NodeFilter.SHOW_TEXT, null);
  const textNodes = [];
  let node;
  while ((node = walker.nextNode())) {
    if (node.textContent.trim().length > 0 && !node.parentElement?.closest(".gb-banner")) {
      textNodes.push(node);
    }
  }

  let fullText = textNodes.map(n => n.textContent).join("");

  const positions = [];
  for (const flag of validFlags) {
    const searchText = flag.text.replace(/^["']|["']$/g, "").trim();
    const idx = fullText.indexOf(searchText);
    if (idx !== -1) {
      positions.push({ start: idx, end: idx + searchText.length, flag });
    }
  }

  positions.sort((a, b) => a.start - b.start);

  let globalIdx = 0;
  for (const textNode of textNodes) {
    const nodeText = textNode.textContent;
    const nodeStart = globalIdx;
    const nodeEnd = globalIdx + nodeText.length;

    const overlapping = positions.filter(p => p.start < nodeEnd && p.end > nodeStart);
    if (overlapping.length === 0) {
      globalIdx = nodeEnd;
      continue;
    }

    const fragment = document.createDocumentFragment();
    let localOffset = 0;

    for (const pos of overlapping) {
      const relStart = Math.max(0, pos.start - nodeStart);
      const relEnd = Math.min(nodeText.length, pos.end - nodeStart);

      if (relStart > localOffset) {
        fragment.appendChild(document.createTextNode(nodeText.slice(localOffset, relStart)));
      }

      const span = document.createElement("span");
      span.className = `gb-highlight gb-hl-${pos.flag.severity}`;
      span.textContent = nodeText.slice(relStart, relEnd);

      const tip = document.createElement("div");
      tip.className = "gb-inline-tip";
      tip.innerHTML = `<strong>${pos.flag.type}</strong>: ${pos.flag.explanation}`;
      span.appendChild(tip);

      span.addEventListener("mouseenter", () => tip.classList.add("gb-tip-visible"));
      span.addEventListener("mouseleave", () => tip.classList.remove("gb-tip-visible"));

      fragment.appendChild(span);
      localOffset = relEnd;
    }

    if (localOffset < nodeText.length) {
      fragment.appendChild(document.createTextNode(nodeText.slice(localOffset)));
    }

    textNode.parentNode.replaceChild(fragment, textNode);
    globalIdx = nodeEnd;
  }
}

function listenForPopupMessages() {
  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (msg.type === "SET_ENABLED") {
      state.enabled = msg.enabled;
      sendResponse({ ok: true });
    }
    if (msg.type === "SET_API_KEY") {
      state.apiKey = msg.apiKey;
      state.apiProvider = msg.provider || "openai";
      sendResponse({ ok: true });
    }
    if (msg.type === "GET_STATE") {
      sendResponse({ enabled: state.enabled, hasApiKey: !!state.apiKey, site: detectSite() });
    }
  });
}

init();
