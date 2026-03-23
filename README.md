# Glassbox

**The opposite of a black box.**

A Chrome extension that reveals what's happening behind LLM responses. Intercepts ChatGPT's streaming API responses to extract token-level log probabilities and visualizes model confidence inline.

## What it does

- **Intercepts** ChatGPT's network requests (no API key needed)
- **Extracts** token-level logprob data from streaming responses
- **Visualizes** model confidence as an inline heatmap (color-coded tokens)
- **Shows** alternative tokens the model considered via hover tooltips
- **Provides** aggregate stats in an optional sidebar view

## Confidence color scale

| Color  | Confidence | Meaning                                    |
|--------|------------|--------------------------------------------|
| Green  | 95%+       | Model was very sure about this token        |
| Light green | 80-95% | High confidence                            |
| Yellow | 50-80%     | Moderate, model was choosing between options |
| Orange | 20-50%     | Low confidence, notable uncertainty         |
| Red    | <20%       | Very low, model was guessing               |

## Architecture

```
ChatGPT page
    |
    +-- injected.js (page context)
    |   Wraps fetch() to intercept /backend-api/conversation
    |   Reads SSE stream, extracts token + logprob data
    |   Posts to content script via window.postMessage
    |
    +-- content.js (extension context)
    |   Receives token data
    |   Maps tokens to DOM text nodes
    |   Applies inline heatmap coloring
    |   Renders hover tooltips
    |   Updates sidebar panel
    |
    +-- popup/ (extension popup)
        Toggle overlay on/off
        Switch between inline and sidebar modes
```

## Setup

1. Open `chrome://extensions/` in Chrome
2. Enable "Developer mode" (top right toggle)
3. Click "Load unpacked" and select the `glassbox` folder
4. Navigate to chatgpt.com and start a conversation
5. Hover over tokens in the response to see confidence data

## Important caveats

**Logprob availability:** ChatGPT does not always include logprob data in its
streaming responses. This depends on the model, the account type, and OpenAI's
current API behavior. The extension handles missing data gracefully. If no
logprobs are present, tokens simply won't be highlighted.

**DOM structure dependency:** The extension finds assistant messages by looking
for `[data-message-author-role="assistant"] .markdown`. If OpenAI changes their
DOM structure, the selector in content.js will need updating.

**Response matching:** The extension captures tokens as they stream in and maps
them to the final rendered text. For complex formatting (code blocks, tables,
LaTeX), the token-to-text mapping may not be perfect.

## Roadmap

- [ ] Handle code blocks and LaTeX rendering correctly
- [ ] Persist analysis data across page navigations
- [ ] Response structure analysis (hedging detection, claim identification)
- [ ] Fact-check overlay using secondary search/verification
- [ ] Claude support (when/if logprobs become available via API)
- [ ] Export analysis data as JSON

## Tech stack

- Vanilla JS (no build step, loads directly as extension)
- Chrome Extension Manifest V3
- JetBrains Mono typography
- CSS for overlay styling

## Brand

- **Primary:** #8B5CF6 (soft violet)
- **Dark:** #6D28D9
- **Background:** #13111C / #1E1B2E
- **Light surface:** #F3F0FF
- **Font:** JetBrains Mono
