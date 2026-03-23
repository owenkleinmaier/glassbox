const Tracker = (() => {
  const STORAGE_KEY = "gb_history";
  const MAX_RECORDS = 500;
  const PRUNE_COUNT = 100;

  async function record(analysis, site, timestamp = Date.now()) {
    const record = buildRecord(analysis, site, timestamp);

    return new Promise((resolve) => {
      chrome.storage.local.get([STORAGE_KEY], (result) => {
        let history = result[STORAGE_KEY] || [];

        history.push(record);

        if (history.length > MAX_RECORDS) {
          history = history.slice(PRUNE_COUNT);
        }

        chrome.storage.local.set({ [STORAGE_KEY]: history }, () => {
          resolve();
        });
      });
    });
  }

  function buildRecord(analysis, site, timestamp) {
    const isLocal = !analysis.overall_trust;

    if (isLocal) {
      return {
        ts: timestamp,
        site,
        trust: null,
        directness: null,
        helpfulness: null,
        responseType: null,
        flagCount: 0,
        claimCount: 0,
        hedgeCount: analysis.hedges?.length || 0,
        words: analysis.metadata?.wordCount || 0,
        hadRephrase: false,
        mode: "local"
      };
    }

    const trustMap = {
      high: "high",
      moderate: "moderate",
      low: "low",
      not_applicable: "advisory"
    };

    return {
      ts: timestamp,
      site,
      trust: trustMap[analysis.overall_trust] || "moderate",
      directness: analysis.directness_score || 0,
      helpfulness: analysis.helpfulness || null,
      responseType: analysis.response_type || null,
      flagCount: (analysis.flags || []).filter(f => f.severity !== "info").length,
      claimCount: (analysis.claims || []).length,
      hedgeCount: (analysis.flags || []).filter(f => f.type === "hedge").length,
      words: 0,
      hadRephrase: analysis.rephrase_suggestion?.should_rephrase || false,
      mode: "deep"
    };
  }

  function getStats(timeframe = "all") {
    return new Promise((resolve) => {
      chrome.storage.local.get([STORAGE_KEY], (result) => {
        const history = result[STORAGE_KEY] || [];
        const filtered = filterByTimeframe(history, timeframe);

        if (filtered.length === 0) {
          resolve(null);
          return;
        }

        const stats = calculateStats(filtered);
        resolve(stats);
      });
    });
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

  function calculateStats(records) {
    const deepRecords = records.filter(r => r.mode === "deep");

    const totalAnalyses = records.length;

    const avgDirectness = deepRecords.length > 0
      ? Math.round(deepRecords.reduce((sum, r) => sum + (r.directness || 0), 0) / deepRecords.length)
      : 0;

    const avgTrust = {
      high: records.filter(r => r.trust === "high").length,
      moderate: records.filter(r => r.trust === "moderate").length,
      low: records.filter(r => r.trust === "low").length,
      advisory: records.filter(r => r.trust === "advisory").length
    };

    const responseTypes = {
      direct_answer: records.filter(r => r.responseType === "direct_answer").length,
      framework: records.filter(r => r.responseType === "framework").length,
      conditional: records.filter(r => r.responseType === "conditional").length,
      refusal: records.filter(r => r.responseType === "refusal").length,
      redirect: records.filter(r => r.responseType === "redirect").length
    };

    const avgHedgesPerResponse = records.length > 0
      ? Math.round((records.reduce((sum, r) => sum + r.hedgeCount, 0) / records.length) * 10) / 10
      : 0;

    const bySite = {};
    const sites = [...new Set(records.map(r => r.site))];

    for (const site of sites) {
      const siteRecords = records.filter(r => r.site === site);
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
      avgTrust,
      responseTypes,
      avgHedgesPerResponse,
      bySite,
      deepRecords
    });

    return {
      totalAnalyses,
      avgDirectness,
      avgTrust,
      responseTypes,
      avgHedgesPerResponse,
      bySite,
      topInsight
    };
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

    if (stats.avgHedgesPerResponse >= 3) {
      insights.push({
        priority: 1,
        text: `Your responses average ${stats.avgHedgesPerResponse} hedge phrases each — the AI is being cautious`
      });
    }

    if (insights.length === 0) {
      return "Your AI responses show consistent patterns across conversations";
    }

    insights.sort((a, b) => b.priority - a.priority);
    return insights[0].text;
  }

  function clearHistory() {
    return new Promise((resolve) => {
      chrome.storage.local.remove([STORAGE_KEY], () => {
        resolve();
      });
    });
  }

  return {
    record,
    getStats,
    clearHistory
  };
})();

if (typeof module !== "undefined" && module.exports) {
  module.exports = Tracker;
}
