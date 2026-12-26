const entities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const escapeHtml = (text) => text.replace(/[&<>"']/g, (char) => entities[char]);

export function renderPage({ page, article, navigation, root, articlePath }) {
  const title = escapeHtml(page.title);
  const sectionName = escapeHtml(page.section);
  const path = (slug) => `${root}${articlePath(slug)}`;
  const link = (entry) => `<a href="${path(entry.slug)}"${entry.slug === page.slug ? ' aria-current="page"' : ''}>${escapeHtml(entry.title)}</a>`;
  const nav = navigation.map(({ title, articles }) => articles.length === 1
    ? link(articles[0])
    : `<div class="nav-group"><p>${escapeHtml(title)}</p>${articles.map(link).join('')}</div>`
  ).join('\n');
  const contents = page.sections.map(({ id, title, depth }) =>
    `<li class="level-${depth}"><a href="#${escapeHtml(id)}">${escapeHtml(title)}</a></li>`
  ).join('\n');
  const quickLinks = page.slug === 'index' ? `
    <div class="quick-links">
      ${['game-master', 'players', 'recording'].map((slug) => {
        const entry = navigation.flatMap((group) => group.articles).find((article) => article.slug === slug);
        return `<a href="${path(slug)}"><strong>${escapeHtml(entry.title)} <span aria-hidden="true">→</span></strong>
          <span>${escapeHtml(entry.description)}</span></a>`;
      }).join('')}
    </div>` : '';
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="description" content="${escapeHtml(page.description)}">
  <title>${title} | TTRPG.Ninja Guide</title>
  <link rel="stylesheet" href="${root}guide.css">
  <script src="${root}guide.js"></script>
</head>
<body data-guide-root="${root}">
<a class="skip" href="#content">Skip to content</a>
<header class="site-header">
  <a class="brand" href="${root}">TTRPG<span>.Ninja</span> <small>Guide</small></a>
  <div class="header-actions">
    <button type="button" class="search-trigger" data-search-open hidden>Search guide <kbd>Ctrl K</kbd></button>
    <label class="theme" hidden><span class="sr-only">Color theme</span>
      <select aria-label="Color theme" id="theme">
        <option value="system">System</option><option value="light">Light</option><option value="dark">Dark</option>
      </select>
    </label>
    <a class="table-link" href="${root}../">Open table <span aria-hidden="true">↗</span></a>
  </div>
</header>
<div class="layout">
  <nav class="sidebar" aria-label="Guide sections">${nav}</nav>
  <details class="mobile-nav">
    <summary>Guide sections</summary>
    <nav aria-label="Guide sections">${nav}</nav>
  </details>
  <main id="content" tabindex="-1">
    <nav class="breadcrumb" aria-label="Breadcrumb"><a href="${root}">Guide</a> <span aria-hidden="true">/</span> ${sectionName}</nav>
    <article>${article}${quickLinks}</article>
    <footer>
      <a href="${root}${page.slug}.md">Markdown</a>
      <a href="${root}../llms.txt">llms.txt</a>
      <a href="${root}../llms-full.txt">Full guide in Markdown</a>
      <span class="credit">Calls run on the <a href="https://github.com/steveseguin/ninjasdk" rel="noopener noreferrer">VDO.Ninja SDK</a></span>
    </footer>
  </main>
  <nav class="contents" aria-label="On this page">
    <p>On this page</p>
    <ul>${contents}</ul>
  </nav>
</div>
<dialog id="search" aria-labelledby="search-title">
  <div class="search-title">
    <h2 id="search-title">Search guide</h2>
    <form method="dialog"><button type="submit">Close</button></form>
  </div>
  <label for="search-query" class="sr-only">Search query</label>
  <input id="search-query" type="search" placeholder="Search features, controls and fixes" autocomplete="off" autofocus>
  <p id="search-status" role="status">Enter words to find in the guide.</p>
  <ul id="search-results"></ul>
</dialog>
</body>
</html>`;
}
