import { Component, type ErrorInfo, type ReactNode } from 'react';

const CHUNK_RELOAD_KEY = 'qms-chunk-reload-at';
const CHUNK_RELOAD_GUARD_MS = 60_000;

export function isChunkLoadError(error: unknown): boolean {
  const message =
    error instanceof Error ? `${error.name} ${error.message}` : String(error);
  return /chunk|dynamically imported module|loading css chunk|failed to fetch/i.test(
    message,
  );
}

/**
 * After a new deploy, an already-open tab may request a JS chunk that no
 * longer exists. One automatic reload fixes it; the timestamp guard
 * prevents a reload loop if the failure persists.
 */
export function maybeReloadForChunkError(
  error: unknown,
  reload: () => void = () => window.location.reload(),
  now: number = Date.now(),
): boolean {
  if (!isChunkLoadError(error)) return false;
  try {
    const last = Number(sessionStorage.getItem(CHUNK_RELOAD_KEY) ?? 0);
    if (now - last < CHUNK_RELOAD_GUARD_MS) return false;
    sessionStorage.setItem(CHUNK_RELOAD_KEY, String(now));
  } catch {
    // sessionStorage unavailable: still reload once via the caller path.
  }
  reload();
  return true;
}

interface ErrorBoundaryProps {
  children: ReactNode;
  onReload?: () => void;
}

interface ErrorBoundaryState {
  error: Error | null;
}

/** Arabic fallback for any render/chunk failure — never a white screen. */
export class ErrorBoundary extends Component<
  ErrorBoundaryProps,
  ErrorBoundaryState
> {
  state: ErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error };
  }

  componentDidCatch(error: Error, _info: ErrorInfo): void {
    maybeReloadForChunkError(error, this.props.onReload);
  }

  render(): ReactNode {
    if (!this.state.error) return this.props.children;
    const reload =
      this.props.onReload ?? (() => window.location.reload());
    return (
      <div
        role="alert"
        className="mx-auto flex min-h-[50vh] max-w-xl flex-col items-center justify-center p-6 text-center"
      >
        <div className="w-full rounded-[18px] border border-[#f3b8c6] bg-[#fff1f2] p-6">
          <p className="text-lg font-black text-[#be123c]">
            حصلت مشكلة في عرض الصفحة
          </p>
          <p className="mt-2 font-semibold text-[#475569]">
            ممكن تكون نسخة جديدة من الموقع نزلت وانت فاتح. حدّث الصفحة
            وهتكمل من مكانك، ولو المشكلة فضلت موجودة كلم مسؤول النظام.
          </p>
          <button
            type="button"
            onClick={reload}
            className="mt-4 min-h-[44px] rounded-[11px] bg-navy px-6 py-2.5 font-extrabold text-white hover:bg-navy-light"
          >
            تحديث الصفحة
          </button>
        </div>
      </div>
    );
  }
}
