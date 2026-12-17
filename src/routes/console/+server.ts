import { randomBytes } from 'node:crypto';

const overlayHtml = (nonce: string) => `<!doctype html>
<html lang="zh-CN">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>小花杧的点歌台</title>
    <link rel="icon" type="image/png" sizes="128x128" href="/favicon.png?v=2" />
    <link rel="stylesheet" href="/console-overlay.css" />
  </head>
  <body>
    <div class="overlay-root" id="overlay"></div>
    <script src="/console-overlay.js" defer nonce="${nonce}"></script>
  </body>
</html>`;

export const prerender = false;

export const GET = async () => {
  // 小窗页只加载自己的外链脚本（带随机 nonce）和同源状态接口；不加载任何内联脚本。
  // script-src 只允许本次请求的 nonce，因此 Netlify 注入的 /.netlify/scripts/hud 徽标脚本会被浏览器拦截；
  // 同时这也是严格 CSP 的安全加固（不需要 unsafe-inline）。
  const nonce = randomBytes(16).toString('base64');
  const csp = [
    "default-src 'none'",
    `script-src 'nonce-${nonce}'`,
    "style-src 'self'",
    "img-src 'self' data:",
    "connect-src 'self'",
    "font-src 'self'",
    "base-uri 'none'",
    "form-action 'none'",
    'frame-ancestors *'
  ].join('; ');

  return new Response(overlayHtml(nonce), {
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
      'Content-Security-Policy': csp,
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer'
    }
  });
};
