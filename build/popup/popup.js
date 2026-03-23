document.addEventListener("DOMContentLoaded", () => {
  const enableToggle = document.getElementById("enableToggle");
  const providerButtons = document.querySelectorAll(".provider-btn");
  const statusDot = document.getElementById("statusDot");
  const statusText = document.getElementById("statusText");
  const timeframeButtons = document.querySelectorAll(".timeframe-btn");

  let selectedProvider = "openai";
  let currentTimeframe = "today";

  chrome.storage.local.get(["gbEnabled", "gbApiKey", "gbApiProvider", "gb_analysis_count", "gb_analysis_date", "gb_daily_limit"], (data) => {
    enableToggle.checked = data.gbEnabled !== false;
    selectedProvider = data.gbApiProvider || "openai";
    updateStatusDisplay(data.gbEnabled !== false);
    setActiveProvider(selectedProvider);

    if (data.gbApiKey) {
      document.getElementById("apiKeyInput").value = "\u2022\u2022\u2022\u2022\u2022\u2022\u2022\u2022\u2022\u2022\u2022\u2022";
      document.getElementById("apiKeyStatus").textContent = "Key saved (" + selectedProvider + ")";
      document.getElementById("apiKeyStatus").className = "api-status saved";
    }

    updateApiUsage(data);
    loadPatterns(currentTimeframe);
  });

  enableToggle.addEventListener("change", () => {
    const enabled = enableToggle.checked;
    chrome.storage.local.set({ gbEnabled: enabled });
    updateStatusDisplay(enabled);
    sendToContentScript({ type: "SET_ENABLED", enabled });
  });

  providerButtons.forEach((btn) => {
    btn.addEventListener("click", () => {
      selectedProvider = btn.dataset.provider;
      setActiveProvider(selectedProvider);
    });
  });

  document.getElementById("apiKeySave").addEventListener("click", () => {
    const input = document.getElementById("apiKeyInput");
    const status = document.getElementById("apiKeyStatus");
    const key = input.value.trim();

    if (key && !key.startsWith("\u2022")) {
      chrome.storage.local.set({ gbApiKey: key, gbApiProvider: selectedProvider });
      sendToContentScript({ type: "SET_API_KEY", apiKey: key, provider: selectedProvider });
      input.value = "\u2022\u2022\u2022\u2022\u2022\u2022\u2022\u2022\u2022\u2022\u2022\u2022";
      status.textContent = "Key saved (" + selectedProvider + ")";
      status.className = "api-status saved";
    } else if (!key) {
      chrome.storage.local.remove(["gbApiKey", "gbApiProvider"]);
      sendToContentScript({ type: "SET_API_KEY", apiKey: null, provider: null });
      input.value = "";
      status.textContent = "Key cleared";
      status.className = "api-status cleared";
    }
  });

  function setActiveProvider(provider) {
    providerButtons.forEach((b) => b.classList.remove("active"));
    document.querySelector(`[data-provider="${provider}"]`)?.classList.add("active");
    document.getElementById("apiKeyInput").placeholder =
      provider === "anthropic" ? "sk-ant-..." : "sk-...";
  }

  function updateStatusDisplay(enabled) {
    statusDot.classList.toggle("inactive", !enabled);
    statusText.textContent = enabled ? "Active" : "Disabled";
  }

  function sendToContentScript(message) {
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      if (tabs[0]?.id) {
        chrome.tabs.sendMessage(tabs[0].id, message);
      }
    });
  }

  function updateApiUsage(data) {
    const usageEl = document.getElementById("apiUsage");
    if (!usageEl) return;

    const today = new Date().toDateString();
    const count = data.gb_analysis_date === today ? (data.gb_analysis_count || 0) : 0;
    const limit = data.gb_daily_limit || 50;

    if (count === 0) {
      usageEl.textContent = "";
      return;
    }

    const warningThreshold = limit * 0.8;
    const isWarning = count >= warningThreshold;

    usageEl.textContent = `~${count} analysis${count !== 1 ? "es" : ""} today${count >= limit ? " (limit reached)" : ""}`;
    usageEl.className = isWarning ? "api-usage warning" : "api-usage";
  }

  timeframeButtons.forEach((btn) => {
    btn.addEventListener("click", () => {
      currentTimeframe = btn.dataset.timeframe;
      timeframeButtons.forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      loadPatterns(currentTimeframe);
    });
  });

  function loadPatterns(timeframe) {
    chrome.storage.local.get(["gb_history"], (result) => {
      const history = result.gb_history || [];

      if (history.length === 0) {
        renderNoPatterns();
        return;
      }

      const stats = calculateStats(history, timeframe);

      if (!stats || stats.totalAnalyses === 0) {
        renderNoPatterns();
        return;
      }

      renderPatterns(stats);
    });
  }

  function calculateStats(records, timeframe) {
    const filtered = filterByTimeframe(records, timeframe);

    if (filtered.length === 0) return null;

    const deepRecords = filtered.filter(r => r.mode === "deep");

    const totalAnalyses = filtered.length;

    const avgDirectness = deepRecords.length > 0
      ? Math.round(deepRecords.reduce((sum, r) => sum + (r.directness || 0), 0) / deepRecords.length)
      : 0;

    const responseTypes = {
      direct_answer: filtered.filter(r => r.responseType === "direct_answer").length,
      framework: filtered.filter(r => r.responseType === "framework").length,
      conditional: filtered.filter(r => r.responseType === "conditional").length,
      refusal: filtered.filter(r => r.responseType === "refusal").length,
      redirect: filtered.filter(r => r.responseType === "redirect").length
    };

    const avgHedges = filtered.length > 0
      ? Math.round((filtered.reduce((sum, r) => sum + r.hedgeCount, 0) / filtered.length) * 10) / 10
      : 0;

    const bySite = {};
    const sites = [...new Set(filtered.map(r => r.site))];

    for (const site of sites) {
      const siteRecords = filtered.filter(r => r.site === site);
      const siteDeepRecords = siteRecords.filter(r => r.mode === "deep");

      bySite[site] = {
        count: siteRecords.length,
        avgDirectness: siteDeepRecords.length > 0
          ? Math.round(siteDeepRecords.reduce((sum, r) => sum + (r.directness || 0), 0) / siteDeepRecords.length)
          : 0,
        avgHedges: siteRecords.length > 0
          ? Math.round((siteRecords.reduce((sum, r) => sum + r.hedgeCount, 0) / siteRecords.length) * 10) / 10
          : 0
      };
    }

    const topInsight = generateInsight({
      totalAnalyses,
      avgDirectness,
      responseTypes,
      avgHedges,
      bySite,
      deepRecords
    });

    return {
      totalAnalyses,
      avgDirectness,
      responseTypes,
      avgHedges,
      bySite,
      topInsight
    };
  }

  function filterByTimeframe(records, timeframe) {
    const now = Date.now();
    const oneDayMs = 24 * 60 * 60 * 1000;
    const oneWeekMs = 7 * oneDayMs;

    if (timeframe === "today") {
      const startOfToday = new Date().setHours(0, 0, 0, 0);
      return records.filter(r => r.ts >= startOfToday);
    }

    if (timeframe === "week") {
      const weekAgo = now - oneWeekMs;
      return records.filter(r => r.ts >= weekAgo);
    }

    return records;
  }

  function generateInsight(stats) {
    const insights = [];

    if (stats.deepRecords.length > 0 && stats.avgDirectness < 50) {
      insights.push({
        priority: 3,
        text: `Your AI responses average ${stats.avgDirectness}% directness — try adding more context to your questions`
      });
    }

    const sites = Object.keys(stats.bySite);
    if (sites.length >= 2) {
      const siteStats = sites.map(s => ({
        name: s,
        directness: stats.bySite[s].avgDirectness,
        count: stats.bySite[s].count
      })).filter(s => s.count >= 3 && s.directness > 0);

      if (siteStats.length >= 2) {
        siteStats.sort((a, b) => b.directness - a.directness);
        const diff = siteStats[0].directness - siteStats[1].directness;

        if (diff >= 15) {
          const name1 = siteStats[0].name.charAt(0).toUpperCase() + siteStats[0].name.slice(1);
          const name2 = siteStats[1].name.charAt(0).toUpperCase() + siteStats[1].name.slice(1);
          insights.push({
            priority: 2,
            text: `${name1} responses are ${diff}% more direct than ${name2} on your questions`
          });
        }
      }
    }

    const totalTyped = Object.values(stats.responseTypes).reduce((sum, v) => sum + v, 0);
    if (totalTyped > 0) {
      const frameworkPct = (stats.responseTypes.framework / totalTyped) * 100;
      if (frameworkPct > 40) {
        insights.push({
          priority: 2,
          text: `Most of your AI responses are frameworks rather than direct answers`
        });
      }
    }

    if (stats.avgHedges >= 3) {
      insights.push({
        priority: 1,
        text: `Your responses average ${stats.avgHedges} hedge phrases each — the AI is being cautious`
      });
    }

    if (insights.length === 0) {
      return "Your AI responses show consistent patterns across conversations";
    }

    insights.sort((a, b) => b.priority - a.priority);
    return insights[0].text;
  }

  function renderNoPatterns() {
    const content = document.getElementById("patternsContent");
    content.innerHTML = '<div class="no-patterns">No analysis data yet</div>';
  }

  function renderPatterns(stats) {
    const content = document.getElementById("patternsContent");

    const mostCommonType = Object.entries(stats.responseTypes)
      .sort((a, b) => b[1] - a[1])[0];

    const typeLabels = {
      direct_answer: "Direct",
      framework: "Framework",
      conditional: "Conditional",
      refusal: "Refusal",
      redirect: "Redirect"
    };

    const mostCommonLabel = mostCommonType && mostCommonType[1] > 0
      ? typeLabels[mostCommonType[0]] || mostCommonType[0]
      : "—";

    let siteComparisonHtml = "";
    const sites = Object.keys(stats.bySite).filter(s => stats.bySite[s].count >= 1 && stats.bySite[s].avgDirectness > 0);

    if (sites.length >= 2) {
      const comparisons = sites.map(s => {
        const name = s.charAt(0).toUpperCase() + s.slice(1);
        return `${name}: ${stats.bySite[s].avgDirectness}% direct`;
      });
      siteComparisonHtml = `<div class="site-comparison">${comparisons.join(" · ")}</div>`;
    }

    content.innerHTML = `
      <div class="stat-cards">
        <div class="stat-card">
          <div class="stat-value">${stats.avgDirectness > 0 ? stats.avgDirectness + "%" : "—"}</div>
          <div class="stat-label">Directness</div>
        </div>
        <div class="stat-card">
          <div class="stat-value">${mostCommonLabel}</div>
          <div class="stat-label">Most common</div>
        </div>
        <div class="stat-card">
          <div class="stat-value">${stats.avgHedges}</div>
          <div class="stat-label">Avg hedges</div>
        </div>
      </div>
      ${siteComparisonHtml}
      <div class="top-insight">${stats.topInsight}</div>
      <div class="clear-history" id="clearHistory">Clear history</div>
    `;

    document.getElementById("clearHistory").addEventListener("click", () => {
      if (confirm("Clear all pattern tracking history?")) {
        chrome.storage.local.remove(["gb_history"], () => {
          loadPatterns(currentTimeframe);
        });
      }
    });
  }
});
