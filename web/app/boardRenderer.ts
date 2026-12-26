import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { normalizePath, type Plugin } from 'vite';

// Excalidraw 0.18.1 filters the entire canvas with CSS. Its inverse filter on
// cached images clips saturated colors. Use its dark export technique on the
// static canvas instead: filter the drawing, skip bitmaps within save/restore.
// Leave the interactive canvas and browsers without 2D filters alone.
function renderer(file: string, changes: [string, string][]): [string, string] {
  const path = join(__dirname, 'node_modules/@excalidraw/excalidraw/dist', file);
  let code = readFileSync(path, 'utf8');
  for (const [before, after] of changes) {
    if (!code.includes(before) || code.indexOf(before) !== code.lastIndexOf(before)) {
      throw new Error(`Excalidraw renderer changed in ${file}. Recheck dark board colors.`);
    }
    code = code.replace(before, after);
  }
  return [path, code];
}

export function boardRenderer(): Plugin {
  const [dev, development] = renderer('dev/chunk-4FTI6OG3.js', [
    ['if (isExporting && theme === THEME.DARK) {\n    context.filter = THEME_FILTER;\n  }',
      `if (theme && "filter" in CanvasRenderingContext2D.prototype) {
        if (!isExporting) canvas.style.filter = "none";
        context.filter = theme === THEME.DARK ? THEME_FILTER : "none";
      }`],
    ['if (shouldResetImageFilter(element, renderConfig, appState)) {\n    context.filter = IMAGE_INVERT_FILTER;\n  }', ''],
    ['if ("scale" in elementWithCanvas.element',
      'if (shouldResetImageFilter(element, renderConfig, appState)) context.filter = "none";\n    if ("scale" in elementWithCanvas.element'],
  ]);
  // The published production bundle contains the same three sites, minified.
  const [prod, production] = renderer('prod/chunk-K2UTITRG.js', [
    ['i&&o===ke.DARK&&(s.filter=Io)', 'o&&"filter"in CanvasRenderingContext2D.prototype&&(i||(e.style.filter="none"),s.filter=o===ke.DARK?Io:"none")'],
    ['A1(e,r,o)&&(a.filter=Ia),', ''],
    ['t.rotate(i.angle),"scale"in e.element', 't.rotate(i.angle),A1(i,n,r)&&(t.filter="none"),"scale"in e.element'],
  ]);
  const id = normalizePath(prod);
  return {
    name: 'board-renderer',
    load(path) { if (path === id) return production; },
    config() {
      return { optimizeDeps: { esbuildOptions: { plugins: [{
        name: 'board-renderer',
        setup(build) {
          build.onLoad({ filter: /chunk-4FTI6OG3\.js$/ }, ({ path }) => path === dev ? { contents: development } : undefined);
        },
      }] } } };
    },
  };
}
