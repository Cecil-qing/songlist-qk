const overlayHtml = `<!doctype html>
<html lang="zh-CN">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>小花杧的点歌台</title>
    <link rel="icon" href="/favicon.png" />
    <link rel="stylesheet" href="/console-overlay.css" />
  </head>
  <body>
    <div class="overlay-root" id="overlay"></div>
    <script src="/console-overlay.js" defer></script>
  </body>
</html>`;

export const prerender = false;

// 小窗页只加载自己的 CSS/JS 和同源状态接口；不加载任何内联脚本。
// 严格 CSP 同时也是安全加固；按 Netlify 文档，CSP 不含 'unsafe-inline' 时其徽标脚本无法注入。
const overlayCsp = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' data:",
  "connect-src 'self'",
  "font-src 'self'",
  "base-uri 'none'",
  "form-action 'none'",
  'frame-ancestors *'
].join('; ');

export const GET = async () =>
  new Response(overlayHtml, {
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
      'Content-Security-Policy': overlayCsp,
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer'
    }
  });
