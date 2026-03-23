# DOM Selectors by Site

This document tracks the CSS selectors used to identify user and assistant messages on each supported site. When a site updates their UI and Glassbox breaks, check these selectors first.

---

## ChatGPT (chatgpt.com, chat.openai.com)

**Last verified:** 2026-03-20

### Assistant messages
Priority order (first match wins):
1. `[data-message-author-role="assistant"]` - Primary selector, most stable
2. `[data-role="assistant"]` - Fallback for older UI
3. `[data-message-author="assistant"]` - Alternative attribute name
4. `.agent-turn` - Class-based fallback

### User messages
Priority order:
1. `[data-message-author-role="user"]`
2. `[data-role="user"]`
3. `[data-message-author="user"]`
4. `.user-turn`

### Message content element
Try in order:
1. `.markdown` - Rendered markdown content
2. `.prose` - Alternative prose container
3. `[class*="markdown"]` - Any class containing "markdown"
4. Use message element itself if above fail

### What to look for if selectors break
- Inspect a message in DevTools
- Look for `data-*` attributes on the message container
- Check for role/author indicators in attributes or classes
- Message containers are usually sibling elements in a conversation thread

---

## Claude.ai (claude.ai)

**Last verified:** 2026-03-20

### Assistant messages
Priority order:
1. `.font-claude-response` - **Current primary selector as of March 2026**
2. `[data-testid="ai-message"]` - Fallback for older UI
3. `.font-claude-message` - Font-based class selector
4. `[data-testid="message-assistant"]` - Alternative testid
5. `.assistant-message` - Generic fallback

### User messages
Priority order:
1. `[data-testid="human-message"]`
2. `.font-user-message`
3. `[data-testid="message-human"]`
4. `.user-message`

### Message content element
Priority order:
1. `.standard-markdown` - Current markdown container (March 2026)
2. `.progressive-markdown` - Alternative markdown container (March 2026)
3. `.markdown` - Older markdown selector
4. `.prose` - Alternative prose container
5. `[class*="markdown"]` - Any class containing "markdown"
6. Use message element itself if above fail

### What to look for if selectors break
- Claude frequently uses `data-testid` attributes
- Check for font-specific classes (they namespace some styles by role)
- Message structure is similar to ChatGPT (sibling containers)

---

## Gemini (gemini.google.com)

**Last verified:** 2026-03-20 (not live-tested, best-effort selectors)

### Assistant messages
Priority order:
1. `.model-response` - Likely primary class
2. `[data-test-id="model-response"]` - Google often uses data-test-id
3. `.gemini-response` - Branded class fallback

### User messages
Priority order:
1. `.user-query`
2. `[data-test-id="user-query"]`
3. `.gemini-user-message`

### Message content element
Same as ChatGPT/Claude

### What to look for if selectors break
- Google products tend to use `data-test-id` for testability
- May also use more semantic class names like `.model-response`
- Check Material Design structure patterns
- Gemini UI may differ significantly from ChatGPT/Claude

---

## General Debugging Steps

1. Open DevTools on the conversation page
2. Right-click a message and "Inspect"
3. Look for the outer container (usually has role/author info)
4. Check all `data-*` attributes
5. Check all classes
6. Walk up the DOM tree to find the conversation container
7. Walk down to find the content container
8. Update selectors in `content.js` -> `getAssistantMessageSelector()` and `getUserMessage()`

## Selector Health Check

On init, Glassbox logs which site it detected. Check the browser console for:
```
[Glassbox] Initialized on chatgpt
```

If messages aren't being detected, the selector is likely broken. Update this file and the code.
