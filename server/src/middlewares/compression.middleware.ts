import type { NextFunction, Request, RequestHandler, Response } from 'express';
import {
  constants,
  createBrotliCompress,
  createGzip,
  type BrotliCompress,
  type Gzip,
} from 'node:zlib';

const COMPRESSIBLE_TYPE_RE =
  /^(?:text\/|application\/(?:json|javascript|xml|x-www-form-urlencoded|rss|atom|manifest\+json)|image\/svg\+xml)/i;
const MIN_COMPRESS_BYTES = 1024;

function acceptsEncoding(
  header: string | string[] | undefined,
  encoding: string,
): boolean {
  const value = Array.isArray(header) ? header.join(',') : (header ?? '');
  return value
    .toLowerCase()
    .split(',')
    .map((part) => part.trim())
    .some((part) => {
      const [name, ...params] = part.split(';');
      if ((name ?? '').trim() !== encoding) return false;
      const qParam = params.find((param) => param.trim().startsWith('q='));
      if (!qParam) return true;
      const q = Number(qParam.split('=')[1]);
      return Number.isNaN(q) || q > 0;
    });
}

function chooseEncoding(
  header: string | string[] | undefined,
): 'br' | 'gzip' | null {
  if (acceptsEncoding(header, 'br')) return 'br';
  if (acceptsEncoding(header, 'gzip')) return 'gzip';
  return null;
}

/**
 * Lightweight gzip/brotli response compression for on-prem deployments.
 * Skipped on Vercel (the platform handles edge compression) and for
 * non-compressible binary responses such as PDF/XLSX downloads.
 */
export function compressionMiddleware(): RequestHandler {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (req.method === 'HEAD') {
      next();
      return;
    }

    const encoding = chooseEncoding(req.headers['accept-encoding']);
    if (!encoding) {
      next();
      return;
    }

    res.vary('Accept-Encoding');

    const originalWrite = res.write.bind(res);
    const originalEnd = res.end.bind(res);
    let decided = false;
    let stream: Gzip | BrotliCompress | null = null;
    let pendingEndCallback: (() => void) | undefined;
    let endEmitted = false;

    const shouldCompress = (): boolean => {
      const status = res.statusCode;
      if (status < 200 || status === 204 || status === 206 || status === 304) {
        return false;
      }
      if (res.headersSent) {
        return false;
      }
      const contentType = String(res.getHeader('Content-Type') ?? '');
      if (!COMPRESSIBLE_TYPE_RE.test(contentType)) {
        return false;
      }
      if (/no-transform/i.test(String(res.getHeader('Cache-Control') ?? ''))) {
        return false;
      }
      const contentLength = Number(res.getHeader('Content-Length'));
      if (
        Number.isFinite(contentLength) &&
        contentLength > 0 &&
        contentLength < MIN_COMPRESS_BYTES
      ) {
        return false;
      }
      return true;
    };

    const startCompression = (): boolean => {
      if (decided) {
        return stream !== null;
      }
      decided = true;
      if (!shouldCompress()) {
        return false;
      }
      stream =
        encoding === 'br'
          ? createBrotliCompress({
              params: { [constants.BROTLI_PARAM_QUALITY]: 4 },
            })
          : createGzip();
      res.setHeader('Content-Encoding', encoding);
      res.removeHeader('Content-Length');
      stream.on('data', (chunk: Buffer) => {
        if (!originalWrite(chunk)) {
          stream?.pause();
          res.once('drain', () => stream?.resume());
        }
      });
      stream.on('end', () => {
        if (endEmitted) return;
        endEmitted = true;
        const callback = pendingEndCallback;
        pendingEndCallback = undefined;
        originalEnd();
        callback?.();
      });
      stream.on('error', () => {
        if (endEmitted) return;
        endEmitted = true;
        try {
          originalEnd();
        } catch {
          // Response already closed/destroyed; nothing else to do.
        }
      });
      return true;
    };

    res.write = function (
      chunk: unknown,
      encodingOrCallback?: unknown,
      callback?: unknown,
    ): boolean {
      if (!startCompression()) {
        if (typeof encodingOrCallback === 'function') {
          return (originalWrite as (...args: unknown[]) => boolean)(
            chunk,
            encodingOrCallback,
          );
        }
        return (originalWrite as (...args: unknown[]) => boolean)(
          chunk,
          encodingOrCallback,
          callback,
        );
      }
      if (typeof encodingOrCallback === 'function') {
        return stream!.write(chunk, encodingOrCallback as () => void);
      }
      if (typeof encodingOrCallback === 'string') {
        return stream!.write(
          chunk,
          encodingOrCallback as BufferEncoding,
          callback as (() => void) | undefined,
        );
      }
      return stream!.write(chunk, callback as (() => void) | undefined);
    } as Response['write'];

    res.end = function (
      chunk?: unknown,
      encodingOrCallback?: unknown,
      callback?: unknown,
    ): Response {
      if (!startCompression()) {
        if (typeof chunk === 'function') {
          return (originalEnd as (...args: unknown[]) => Response)(chunk);
        }
        if (typeof encodingOrCallback === 'function') {
          return (originalEnd as (...args: unknown[]) => Response)(
            chunk,
            encodingOrCallback,
          );
        }
        return (originalEnd as (...args: unknown[]) => Response)(
          chunk,
          encodingOrCallback,
          callback,
        );
      }

      if (typeof chunk === 'function') {
        pendingEndCallback = chunk as () => void;
        stream!.end();
        return res;
      }
      if (typeof encodingOrCallback === 'function') {
        pendingEndCallback = encodingOrCallback as () => void;
        stream!.end(chunk);
        return res;
      }
      if (typeof callback === 'function') {
        pendingEndCallback = callback as () => void;
      }
      if (chunk !== undefined) {
        if (typeof encodingOrCallback === 'string') {
          stream!.end(chunk, encodingOrCallback as BufferEncoding);
        } else {
          stream!.end(chunk);
        }
      } else {
        stream!.end();
      }
      return res;
    } as Response['end'];

    next();
  };
}
