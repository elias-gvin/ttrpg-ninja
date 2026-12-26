import { readFileSync, readdirSync } from 'node:fs';
import { extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Marked } from 'marked';
import { renderPage, escapeHtml } from './page.mjs';

const directory = new URL('./', import.meta.url);
const directoryPath = fileURLToPath(directory);

// Review each published source here. The project docs, workspace and app data are never read.
const sections = [
  ['Getting Started', [
    ['index', 'Create a game, share invitations and join a first session.'],
  ]],
  ['Game Master', [
    ['game-master', 'Manage the workspace and seats, start or end play and set appearance.'],
  ]],
  ['Players', [
    ['players', 'Join from a phone or desktop, watch as a spectator and switch devices.'],
  ]],
  ['Features', [
    ['calls', 'Test audio, apply camera effects and configure media quality.'],
    ['chat', 'Send messages and attachments, roll dice and reveal blind results.'],
    ['board', 'Publish an Excalidraw scene, follow the GM and recover a draft.'],
    ['files', 'Save notes and handouts, send copies and restore files from the GM.'],
    ['music', 'Share audio from a Chromium tab or VLC, with optional title and cover.'],
  ]],
  ['Recording & OBS', [
    ['recording', 'Build an OBS scene, check the mix, export logs and record local clips.'],
  ]],
  ['Troubleshooting', [
    ['troubleshooting', 'Resolve audio, connection, board, storage and recording problems.'],
  ]],
  ['Privacy & Security', [
    ['privacy', 'Understand invitations, media permissions, chat audiences and storage.'],
  ]],
];

const publicLinks = new Set([
  'https://develop.ttrpg-ninja.pages.dev/linux/music-helper.py',
  'https://develop.ttrpg-ninja.pages.dev/extensions/music.crx',
  'https://github.com/elias-gvin/ttrpg-ninja/tree/develop',
  'https://github.com/elias-gvin/ttrpg-ninja/tree/develop/web/chromium-music',
  'https://github.com/elias-gvin/ttrpg-ninja/tree/develop/web/linux-music',
]);
const images = new Map([['music-menu.png', { width: 560, height: 366 }]]);
const assets = ['guide.css', 'guide.js', ...images.keys()];
const mime = {
  '.css': 'text/css',
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.json': 'application/json',
  '.md': 'text/markdown',
  '.png': 'image/png',
  '.txt': 'text/plain',
};
const read = (file) => readFileSync(new URL(file, directory), 'utf8');
const markdown = new Marked();
const slugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const anchor = (text) => text.toLowerCase().replace(/[^\p{L}\p{N}\s-]/gu, '').replace(/\s/g, '-');
const articlePath = (slug) => slug === 'index' ? '' : `${slug}/`;

function parseArticle(section, slug, description) {
  const source = read(`pages/${slug}.md`).trim() + '\n';
  if (/(?:\.\.\/)+docs\/|\bweb\/docs\b|\b(?:localhost|127\.0\.0\.1)(?=[:/])[\S]*[?#]|(?:[#?&](?:room|pass|k|key|token|pin|secret|gm|watch|guest|rec)=)|\b(?:BEGIN [A-Z ]*PRIVATE KEY|github_pat_[a-z\d_]+|gh[pousr]_[a-z\d]+)\b/i.test(source)) {
    throw new Error(`Guide ${slug}: remove private references or credentials`);
  }
  const tokens = markdown.lexer(source);
  const title = tokens[0];
  if (title?.type !== 'heading' || title.depth !== 1) {
    throw new Error(`Guide ${slug}: start with one level-one heading`);
  }
  const sections = [];
  const anchors = new Map();
  markdown.walkTokens(tokens, (token) => {
    if (token.type === 'html' || (token.type === 'image' && !images.has(token.href))) {
      throw new Error(`Guide ${slug}: raw HTML and unreviewed images are not public sources`);
    }
    if (token.type !== 'heading') return;
    if (token.depth < 1 || token.depth > 3 || (token.depth === 1 && token !== title)) {
      throw new Error(`Guide ${slug}: use one level-one heading and level-two or level-three subsections`);
    }
    const id = anchor(token.text);
    if (!id || anchors.has(id)) throw new Error(`Guide ${slug}: duplicate or empty heading slug "${id}"`);
    anchors.set(id, token.text);
    if (token.depth >= 2) sections.push({ id, title: token.text, depth: token.depth });
  });
  return { section, slug, title: title.text, description, source, tokens, anchors, sections };
}

function collectPages() {
  const entries = sections.flatMap(([section, articles]) => articles.map(([slug, desc]) => ({ section, slug, desc })));
  const slugs = new Set();
  for (const { slug } of entries) {
    if (!slugPattern.test(slug) || slugs.has(slug)) throw new Error(`Guide: invalid or duplicate page slug "${slug}"`);
    slugs.add(slug);
  }
  const files = readdirSync(new URL('./pages/', directory), { withFileTypes: true });
  const expected = new Set([...slugs].map((slug) => `${slug}.md`));
  for (const file of files) {
    if (!file.isFile() || !expected.delete(file.name)) throw new Error(`Guide: unlisted source "${file.name}"`);
  }
  if (expected.size) throw new Error(`Guide: missing sources ${[...expected].join(', ')}`);
  return new Map(entries.map(({ section, slug, desc }) => [slug, parseArticle(section, slug, desc)]));
}

function internalLink(href, from, pages) {
  if (publicLinks.has(href)) return null;
  const match = /^(?:([a-z0-9-]+)\.md)?(?:#([\p{L}\p{N}-]+))?$/u.exec(href);
  const page = match && pages.get(match[1] ?? from.slug);
  if (!href || !page || (match[2] && !page.anchors.has(match[2]))) {
    throw new Error(`Guide ${from.slug}: unapproved, broken or unsupported link "${href}"`);
  }
  return { slug: page.slug, fragment: match[2] ? `#${match[2]}` : '' };
}

function renderArticle(page, pages, root) {
  // Check tokens before rendering so unsupported URLs can't silently lose their link.
  markdown.walkTokens(page.tokens, (token) => {
    if (token.type === 'link') internalLink(token.href, page, pages);
  });
  const parser = new Marked({
    renderer: {
      heading(token) {
        const { depth, text } = token;
        return `<h${depth} id="${escapeHtml(anchor(text))}">${this.parser.parseInline(token.tokens)}</h${depth}>\n`;
      },
      image(token) {
        const { width, height } = images.get(token.href);
        return `<img src="${root}${escapeHtml(token.href)}" width="${width}" height="${height}" alt="${escapeHtml(token.text)}" loading="lazy">`;
      },
      link(token) {
        const target = internalLink(token.href, page, pages);
        const href = !target ? token.href : token.href.startsWith('#') ? target.fragment
          : `${root}${articlePath(target.slug)}${target.fragment}` || './';
        return `<a href="${escapeHtml(href)}">${this.parser.parseInline(token.tokens)}</a>`;
      },
    },
  });
  return parser.parser(page.tokens);
}

function searchSections(page) {
  const intro = { page: page.title, heading: page.title, path: articlePath(page.slug), text: page.description };
  const entries = [intro];
  for (const token of page.tokens.slice(1)) {
    if (token.type === 'heading') {
      entries.push({ page: page.title, heading: token.text, path: `${articlePath(page.slug)}#${anchor(token.text)}`, text: '' });
    } else {
      const plain = token.raw.replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
        .replace(/[`*]/g, '').replace(/\s+/g, ' ').trim();
      if (plain) entries.at(-1).text += ` ${plain}`;
    }
  }
  return entries;
}

function exportFull(page, pages) {
  // Rewrite validated inline links from article-relative to archive-relative.
  return page.source.replace(/\]\(([^\s)]+)\)/g, (original, href) => {
    if (images.has(href)) return `](guide/${href})`;
    const link = internalLink(href, page, pages);
    return link ? `](guide/${link.slug}.md${link.fragment})` : original;
  });
}

function guideFiles() {
  const files = new Map();
  const pages = collectPages();
  const navigation = sections.map(([title, entries]) => ({ title, articles: entries.map(([slug]) => pages.get(slug)) }));
  const index = ['# TTRPG.Ninja', '', '> Public guide to the TTRPG.Ninja browser table.', ''];
  const full = ['# TTRPG.Ninja public guide', ''];
  const search = [];
  for (const page of pages.values()) {
    const path = articlePath(page.slug);
    const root = path ? '../' : './';
    files.set(`guide/${path}index.html`, renderPage({
      page, navigation, root, articlePath, article: renderArticle(page, pages, root),
    }));
    files.set(`guide/${page.slug}.md`, page.source);
    index.push(`- [${page.title}](guide/${page.slug}.md): ${page.description}`);
    full.push(exportFull(page, pages), '---', '');
    search.push(...searchSections(page));
  }
  files.set('guide/search.json', JSON.stringify(search));
  for (const asset of assets) files.set(`guide/${asset}`, readFileSync(new URL(asset, directory)));
  files.set('llms.txt', index.join('\n') + '\n');
  files.set('llms-full.txt', full.slice(0, -2).join('\n'));
  return files;
}

export function publicGuide() {
  return {
    name: 'public-guide',
    configureServer(server) {
      let files = guideFiles();
      server.watcher.on('all', (_, path) => {
        if (path.startsWith(directoryPath)) files = null;
      });
      server.middlewares.use((request, response, next) => {
        const [path, query] = (request.url ?? '').split('?');
        if (path !== '/guide' && !path.startsWith('/guide/') && path !== '/llms.txt' && path !== '/llms-full.txt') return next();
        files ??= guideFiles();
        if (!path.endsWith('/') && files.has(`${path.slice(1)}/index.html`)) {
          response.writeHead(308, { Location: `${path}/${query ? `?${query}` : ''}` });
          return response.end();
        }
        const file = path.endsWith('/') ? `${path.slice(1)}index.html` : path.slice(1);
        const body = files.get(file);
        if (body === undefined) {
          response.statusCode = 404;
          return response.end('Guide page not found.');
        }
        const type = mime[extname(file)];
        response.setHeader('Content-Type', type.startsWith('image/') ? type : `${type}; charset=utf-8`);
        response.setHeader('Cache-Control', 'no-cache');
        response.end(body);
      });
    },
    generateBundle() {
      for (const [fileName, source] of guideFiles()) this.emitFile({ type: 'asset', fileName, source });
    },
  };
}
