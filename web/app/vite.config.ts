import { createReadStream, existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { publicGuide } from './guide/build.mjs';
import { boardRenderer } from './boardRenderer';

/**
 * Excalidraw's fonts (the board, N10), served from this site under excalidraw-assets/
 * instead of Excalidraw's CDN, so a page at the table loads nothing from third parties.
 * The Chinese, Japanese and Korean font (Xiaolai, 13 MB) is left out: Excalidraw falls
 * back to its CDN for it, only when such characters are drawn.
 */
function excalidrawFonts(): Plugin {
  const root = join(__dirname, 'node_modules/@excalidraw/excalidraw/dist/prod');
  const files = () => {
    const out: string[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const p = join(dir, name);
        if (statSync(p).isDirectory()) {
          if (name !== 'Xiaolai') walk(p);
        } else if (name.endsWith('.woff2')) out.push(relative(root, p).split(sep).join('/'));
      }
    };
    if (existsSync(join(root, 'fonts'))) walk(join(root, 'fonts'));
    return out;
  };
  return {
    name: 'excalidraw-fonts',
    configureServer(server) {
      server.middlewares.use('/excalidraw-assets/', (req, res, next) => {
        const path = decodeURIComponent((req.url ?? '').split('?')[0]).replace(/^\/+/, '');
        if (!files().includes(path)) return next();
        res.setHeader('Content-Type', 'font/woff2');
        createReadStream(join(root, path)).pipe(res);
      });
    },
    generateBundle() {
      for (const f of files()) this.emitFile({ type: 'asset', fileName: `excalidraw-assets/${f}`, source: readFileSync(join(root, f)) });
    },
  };
}

/** Self-host the WebAssembly runtime for the lazy camera segmentation worker. */
function cameraSegmentation(): Plugin {
  const root = join(__dirname, 'node_modules/@mediapipe/tasks-vision/wasm');
  const files = ['vision_wasm_module_internal.js', 'vision_wasm_module_internal.wasm'];
  return {
    name: 'camera-segmentation-assets',
    configureServer(server) {
      server.middlewares.use('/camera-segmentation/', (req, res, next) => {
        const name = (req.url ?? '').split('?')[0].replace(/^\/+/, '');
        if (!files.includes(name)) return next();
        res.setHeader('Content-Type', name.endsWith('.js') ? 'text/javascript' :
          name.endsWith('.wasm') ? 'application/wasm' : 'application/octet-stream');
        createReadStream(join(root, name)).pipe(res);
      });
    },
    generateBundle() {
      for (const name of files) {
        this.emitFile({ type: 'asset', fileName: `camera-segmentation/${name}`, source: readFileSync(join(root, name)) });
      }
    },
  };
}

export default defineConfig({
  plugins: [react(), boardRenderer(), excalidrawFonts(), publicGuide(), cameraSegmentation()],
  optimizeDeps: { include: ['@mediapipe/tasks-vision'] },
  // Relative paths, so the built site works from any folder of a static host.
  base: './',
  test: { environment: 'node', include: ['src/**/*.test.ts'] },
} as Parameters<typeof defineConfig>[0]);
