import { createServer } from 'node:http';
import {
  createReadStream,
  existsSync,
  readFileSync,
  statSync,
} from 'node:fs';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  brotliCompressSync,
  constants as zlibConstants,
  gzipSync,
} from 'node:zlib';
import { attachMultiplayerWebSocket } from './wsBridge';

const __dirname = fileURLToPath(new URL('.', import.meta.url));
const DIST_DIR = resolve(__dirname, '../dist');
const PORT = Number(process.env.PORT ?? 5173);
const HOST = process.env.HOST ?? '0.0.0.0';

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.wav': 'audio/wav',
  '.m4a': 'audio/mp4',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ico': 'image/x-icon',
};

/** Only compress text-based assets; binary media (.avif/.m4a/.woff2/.png) is already compressed */
const COMPRESSIBLE_EXTS = new Set([
  '.html',
  '.js',
  '.mjs',
  '.css',
  '.json',
  '.svg',
  '.txt',
  '.xml',
]);

const MIN_COMPRESS_BYTES = 512;

interface CompressedCacheEntry {
  mtimeMs: number;
  size: number;
  etag: string;
  raw: Buffer;
  br: Buffer | null;
  gzip: Buffer | null;
}

const compressedCache = new Map<string, CompressedCacheEntry>();

function getCompressedEntry(
  filePath: string,
  mtimeMs: number,
  size: number,
): CompressedCacheEntry {
  const cached = compressedCache.get(filePath);
  if (cached && cached.mtimeMs === mtimeMs && cached.size === size) {
    return cached;
  }

  const raw = readFileSync(filePath);
  const etag = `W/"${size.toString(16)}-${Math.trunc(mtimeMs).toString(16)}"`;

  let br: Buffer | null = null;
  let gzip: Buffer | null = null;
  if (size >= MIN_COMPRESS_BYTES) {
    const brBuf = brotliCompressSync(raw, {
      params: {
        [zlibConstants.BROTLI_PARAM_MODE]: zlibConstants.BROTLI_MODE_TEXT,
        [zlibConstants.BROTLI_PARAM_QUALITY]: 6,
      },
    });
    if (brBuf.length < raw.length) {
      br = brBuf;
    }

    const gzipBuf = gzipSync(raw, { level: 6 });
    if (gzipBuf.length < raw.length) {
      gzip = gzipBuf;
    }
  }

  const entry: CompressedCacheEntry = { mtimeMs, size, etag, raw, br, gzip };
  compressedCache.set(filePath, entry);
  return entry;
}

function acceptsEncoding(
  acceptHeader: string | undefined,
  encoding: 'br' | 'gzip',
): boolean {
  if (!acceptHeader) return false;
  const parts = acceptHeader.toLowerCase().split(',');
  for (const part of parts) {
    const [token, ...params] = part.trim().split(';');
    if (token?.trim() !== encoding) continue;
    const qParam = params.find((p) => p.trim().startsWith('q='));
    if (qParam) {
      const qVal = Number(qParam.split('=')[1]);
      if (!Number.isNaN(qVal) && qVal <= 0) return false;
    }
    return true;
  }
  return false;
}

function resolveStaticPath(urlPath: string): string | null {
  let cleanPath: string;
  try {
    cleanPath = decodeURIComponent(urlPath.split('?')[0] ?? '/');
  } catch {
    return null;
  }

  const rel = cleanPath === '/' ? 'index.html' : cleanPath.replace(/^\/+/, '');
  const safePath = normalize(join(DIST_DIR, rel));
  if (safePath !== DIST_DIR && !safePath.startsWith(`${DIST_DIR}${sep}`)) {
    return null;
  }

  if (existsSync(safePath) && statSync(safePath).isFile()) {
    return safePath;
  }

  // Never serve index.html as a fallback for missing static assets (.js/.css/.woff2/.avif/.m4a)
  if (extname(rel) !== '') {
    return null;
  }

  const fallback = join(DIST_DIR, 'index.html');
  return existsSync(fallback) ? fallback : null;
}

const server = createServer((req, res) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Method not allowed');
    return;
  }

  if (!existsSync(DIST_DIR)) {
    res.writeHead(503, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('dist/ not found. Run `pnpm build` first.');
    return;
  }

  const filePath = resolveStaticPath(req.url ?? '/');
  if (!filePath) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not found');
    return;
  }

  const stat = statSync(filePath);
  const ext = extname(filePath).toLowerCase();
  const contentType = MIME_TYPES[ext] ?? 'application/octet-stream';
  const cacheControl =
    ext === '.html' ? 'no-cache' : 'public, max-age=31536000, immutable';
  const totalSize = stat.size;
  const etag = `W/"${totalSize.toString(16)}-${Math.trunc(stat.mtimeMs).toString(16)}"`;
  const isHead = req.method === 'HEAD';
  const rangeHeader = req.headers.range;

  // Conditional GET / ETag validation (304 Not Modified)
  const ifNoneMatch = req.headers['if-none-match'];
  if (!rangeHeader && ifNoneMatch && ifNoneMatch.includes(etag)) {
    const headers: Record<string, string> = {
      ETag: etag,
      'Cache-Control': cacheControl,
    };
    if (COMPRESSIBLE_EXTS.has(ext)) {
      headers.Vary = 'Accept-Encoding';
    }
    res.writeHead(304, headers);
    res.end();
    return;
  }

  // Byte-range streaming (preserved uncompressed for audio/media scrubbing)
  if (rangeHeader) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(rangeHeader);
    if (match) {
      const start = match[1] ? Number(match[1]) : 0;
      const end = match[2]
        ? Math.min(Number(match[2]), totalSize - 1)
        : totalSize - 1;
      if (start >= 0 && start <= end && end < totalSize) {
        res.writeHead(206, {
          'Content-Type': contentType,
          'Content-Length': String(end - start + 1),
          'Content-Range': `bytes ${start}-${end}/${totalSize}`,
          'Accept-Ranges': 'bytes',
          'Cache-Control': cacheControl,
          ETag: etag,
        });
        if (isHead) {
          res.end();
        } else {
          createReadStream(filePath, { start, end }).pipe(res);
        }
        return;
      }
      res.writeHead(416, { 'Content-Range': `bytes */${totalSize}` });
      res.end();
      return;
    }
  }

  // Pre-compressed in-memory Brotli / Gzip delivery for text assets (JS/CSS/HTML/SVG/JSON)
  if (COMPRESSIBLE_EXTS.has(ext)) {
    const entry = getCompressedEntry(filePath, stat.mtimeMs, totalSize);
    const acceptEncoding =
      typeof req.headers['accept-encoding'] === 'string'
        ? req.headers['accept-encoding']
        : undefined;

    let body = entry.raw;
    let contentEncoding: 'br' | 'gzip' | null = null;
    if (entry.br && acceptsEncoding(acceptEncoding, 'br')) {
      body = entry.br;
      contentEncoding = 'br';
    } else if (entry.gzip && acceptsEncoding(acceptEncoding, 'gzip')) {
      body = entry.gzip;
      contentEncoding = 'gzip';
    }

    const headers: Record<string, string> = {
      'Content-Type': contentType,
      'Content-Length': String(body.length),
      'Cache-Control': cacheControl,
      ETag: entry.etag,
      Vary: 'Accept-Encoding',
    };
    if (contentEncoding) {
      headers['Content-Encoding'] = contentEncoding;
    } else {
      headers['Accept-Ranges'] = 'bytes';
    }

    res.writeHead(200, headers);
    res.end(isHead ? undefined : body);
    return;
  }

  const binaryHeaders: Record<string, string> = {
    'Content-Type': contentType,
    'Content-Length': String(totalSize),
    'Accept-Ranges': 'bytes',
    'Cache-Control': cacheControl,
    ETag: etag,
  };
  if (ext === '.woff2' || ext === '.woff') {
    binaryHeaders['Access-Control-Allow-Origin'] = '*';
  }
  res.writeHead(200, binaryHeaders);
  if (isHead) {
    res.end();
  } else {
    createReadStream(filePath).pipe(res);
  }
});

attachMultiplayerWebSocket(server, '/ws');

server.listen(PORT, HOST, () => {
  console.log(
    `[Splendor] Standalone multiplayer server ready at http://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${PORT} (WS: /ws)`,
  );
});
