# Copilot Instructions - koishi-plugin-sensoji-anime

## Project Overview

**koishi-plugin-sensoji-anime** is a Koishi bot plugin that generates anime-style fortune-telling images (Sensoji temple fortunes). It's a TypeScript project that converts fortune text data into rendered images using Puppeteer.

### Architecture

**Single-file plugin model**: The entire plugin logic resides in `src/index.ts`. This pattern is standard for small Koishi plugins.

- **Entry point**: `src/index.ts` exports `apply()` and `Config` schema
- **Build output**: TypeScript compiles to `lib/index.js` and `lib/index.d.ts`
- **Build command**: `npm run build` (runs `tsc`)

### Key Concepts

#### 1. **Koishi Plugin Structure**
- Requires `apply(ctx: Context, config: Config)` function
- Must declare required services via `export const inject = ['puppeteer', 'http']`
- Uses `ctx.command()` to register bot commands (e.g., `sensoji` command)
- Configuration uses Koishi's `Schema` object for structured settings

#### 2. **Service Dependencies**
- **puppeteer**: Used for HTML-to-image rendering. Called via `ctx.puppeteer.render(html, screenshotFunction)`
- **http**: Used for fetching data. Called via `ctx.http.get(url, options)`
- Both are peer dependencies managed by the Koishi host

#### 3. **Core Data Flow**

```
User sends /sensoji command
    ↓
Fetch fortune (from API) → Cache by userId-date
    ↓
Prepare background image (static URL or fetch from API)
    ↓
Convert image to base64 data URI
    ↓
Build HTML template with fortune content
    ↓
Render HTML to JPEG via Puppeteer
    ↓
Return image to user (optionally also send text)
```

#### 4. **Fortune Caching Strategy**
- **Key**: `userId-YYYY-MM-DD` (enforces one fortune per user per day)
- **Storage**: `dailyFortunes` object (in-memory, resets on bot restart)
- **Cleanup**: Old entries removed daily via `Object.keys().forEach()` check
- **Fallback**: `FALLBACK_FORTUNE` returned if API fails

#### 5. **Image Processing Quirks**
- **Critical fix**: Base64 strings must have newlines stripped: `.toString('base64').replace(/[\r\n]/g, '')`
- **MIME detection**: Reads file header bytes (first 4 bytes) to determine type
  - `89504E47` = PNG
  - `47494638` = GIF  
  - `52494646` = WebP
  - Default = JPEG
- **Optimization**: Uses CSS `background-image` with data URI instead of `<img>` tags (avoids broken image icon)
- **Minimum size check**: Skips images < 1024 bytes (likely errors)

#### 6. **HTML Template Patterns**
- Hardcoded dimensions: 450px × 800px (match in `.bg-layer` and body)
- Vertical text: Uses `writing-mode: vertical-rl` for Chinese characters
- Diagnostic color: `background-color: deeppink` on body (reveals rendering failures)
- Inline style injection: `${config.backgroundOpacity}` and `${fortune.type}` substituted at generation time
- Poem rendering: Splits poem string by whitespace, renders each word in separate `.poem-col` with `flex-direction: row-reverse`

### Configuration Schema

```typescript
Config properties:
- backgroundMode: 'static' | 'api' (default: 'api')
- backgroundImage: URL string (fallback when API mode fails)
- backgroundApiUrl: API endpoint (e.g., 'https://t.alcy.cc/mp')
- backgroundJsonPath: JSON path to image URL (e.g., 'data.url'), empty string = treat URL as direct
- backgroundOpacity: 0–1 float, controls bg image darkness
- showText: boolean, whether to also send text version of fortune
```

### External API Contracts

**Fortune API** (hardcoded): `https://v2.xxapi.cn/api/guanyinrandom`
- Expected response shape: `GuanyinApiResponse` (see type definition)
- Critical fields: `code === 200`, `data.fortune`, `data.poem_version_1`, `data.meaning`, `data.name`
- Error handling: Falls back to `FALLBACK_FORTUNE` silently

**Background image API**: User-configured, must return:
- Direct image URL (if `backgroundJsonPath` is empty), OR
- JSON object with nested image URL (extracted via dot-notation path)

## Developer Workflows

### Building
```powershell
npm run build    # Compiles src/index.ts to lib/index.js
```

### Testing Changes
1. Modify `src/index.ts`
2. Run `npm run build`
3. Restart Koishi bot to reload the plugin
4. Test the `/sensoji` command

### Debugging Tips
- **Check Puppeteer rendering**: If output is deeppink background, Puppeteer failed to render HTML (likely missing or malformed HTML)
- **Check API connection**: Monitor `ctx.logger('sensoji')` logs for "开始下载" (download start) and base64 conversion success messages
- **Memory cache issues**: Fortune cache is in-memory; restarts clear old fortunes
- **Background image fetch failures**: Check `User-Agent` header (required for some CDNs) and network errors logged as warnings

## Code Patterns & Conventions

### 1. **Error Handling**
- HTTP errors caught silently, return empty string or fallback value
- Puppeteer errors logged and return text-only response
- No thrown exceptions propagate to user

### 2. **Async/Await Usage**
- All async helpers properly awaited
- 500ms artificial delay before screenshot to ensure render completion
- Important: Never remove the `setTimeout` delay—it prevents image truncation

### 3. **String Interpolation in HTML**
- Config values and computed values injected as template literals
- Example: `opacity: ${config.backgroundOpacity};` (must be valid CSS)
- Danger: Unescaped user input in HTML could cause injection; currently safe because config is structured

### 4. **Logging Patterns**
- Always use `ctx.logger('sensoji')` with appropriate level (`.info()`, `.warn()`, `.error()`)
- Include context in messages (e.g., `"开始下载: ${targetUrl}"`)

### 5. **Image Data Handling**
- Fetch with `responseType: 'arraybuffer'` for binary data
- Convert to Buffer via `require('buffer').Buffer`
- Validate size and detect MIME type before processing

## Common Modifications

### Changing Fortune API
1. Update hardcoded URL in `fetchFortuneFromApi()`
2. Update `GuanyinApiResponse` interface to match new API schema
3. Map new fields to `Fortune` object properties

### Adding New Config Options
1. Add property to `Config` interface
2. Add schema field to `Config` Schema object with `.description()` and `.default()`
3. Reference in HTML generation via `${config.newOption}`

### Modifying HTML Layout
1. Edit CSS inside the template string
2. Keep hardcoded 450×800px dimensions consistent across all elements
3. Test vertical text rendering with varying poem lengths (4–8 lines common)

## File Structure Reference

```
src/index.ts          ← Single source file, all plugin logic
lib/index.js          ← Compiled output (do not edit)
lib/index.d.ts        ← Generated TypeScript definitions (do not edit)
package.json          ← Project metadata, build scripts, Koishi config
tsconfig.json         ← TypeScript compiler settings
README.md             ← User-facing documentation
.github/copilot-instructions.md ← This file
```

## Notes for AI Agents

- **Do not create new files** outside of `.github/`—the plugin is intentionally single-file
- **Type safety**: Koishi `Context` is partially typed via `declare module`; some methods are `any`
- **In-memory storage**: No persistent database; all fortune caches reset on bot restart
- **Locale**: Code comments and logs are in Chinese; maintain consistency
- **Image rendering**: Always test final output visually; CSS-only changes often require tweaking for browser compatibility
