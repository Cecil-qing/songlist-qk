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

export const GET = async () =>
  new Response(overlayHtml, {
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store'
    }
  });
