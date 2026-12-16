import React from 'react';

/** Last resort: a readable page instead of a blank one. Saved work is untouched. */
export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { error: Error | null }
> {
  state = { error: null as Error | null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    return (
      <main className="mx-auto flex min-h-dvh max-w-xl flex-col justify-center gap-5 p-6 text-slate-900 dark:text-slate-100">
        <h1 className="text-2xl font-bold">Ứng dụng cần mở lại</h1>
        <p className="text-lg">Báo cáo của bạn đã được lưu trên máy này.</p>
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="min-h-14 rounded-xl bg-emerald-700 px-6 text-lg font-semibold text-white hover:bg-emerald-800"
        >
          Mở lại
        </button>
        <details className="text-sm">
          <summary className="cursor-pointer">Chi tiết kỹ thuật</summary>
          <pre className="mt-2 overflow-auto rounded-lg bg-slate-100 p-3 text-xs whitespace-pre-wrap dark:bg-slate-900">
            {error.stack ?? error.message}
          </pre>
        </details>
      </main>
    );
  }
}
