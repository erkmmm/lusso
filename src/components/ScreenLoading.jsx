import { Loader2 } from 'lucide-react';

export default function ScreenLoading({ fullPage = false }) {
  return <div role="status" className={`${fullPage ? 'min-h-screen' : 'min-h-48'} flex items-center justify-center gap-2 px-4 text-sm text-slate-500`}>
    <Loader2 size={17} aria-hidden="true" className="motion-safe:animate-spin" />Loading page…
  </div>;
}
