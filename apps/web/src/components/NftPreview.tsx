import { useEffect, useState } from 'react';
import { File, Music } from 'lucide-react';

function getProxiedUrl(uri: string): string | null {
  const trimmed = uri.trim();
  if (trimmed.startsWith('ipfs://')) {
    const cid = trimmed.slice('ipfs://'.length).replace(/^ipfs\//, '').trim();
    return cid ? `/api/media?url=${encodeURIComponent(`ipfs://${cid}`)}` : null;
  }
  try {
    const u = new URL(trimmed);
    if (u.protocol === 'https:' || u.protocol === 'http:') {
      return `/api/media?url=${encodeURIComponent(u.toString())}`;
    }
    return null;
  } catch {
    return null;
  }
}

function getExtKind(uri: string): 'image' | 'audio' | 'file' {
  const clean = uri.split('?')[0]?.split('#')[0]?.toLowerCase() ?? '';
  if (/\.(png|jpe?g|gif|webp|bmp)$/.test(clean)) return 'image';
  if (/\.(mp3|wav|ogg|m4a|flac)$/.test(clean)) return 'audio';
  return 'file';
}

const KIND_CACHE = new Map<string, 'image' | 'audio' | 'file'>();

export function NftPreview({ uri, alt, className = '' }: { uri: string; alt: string; className?: string }) {
  const [failed, setFailed] = useState(false);
  const proxiedUrl = getProxiedUrl(uri);
  const extKind = getExtKind(uri);
  const [probedKind, setProbedKind] = useState<'image' | 'audio' | 'file' | null>(() =>
    proxiedUrl && extKind === 'file' ? (KIND_CACHE.get(proxiedUrl) ?? null) : null,
  );

  useEffect(() => {
    setFailed(false);
    if (!proxiedUrl || extKind !== 'file') {
      setProbedKind(null);
      return;
    }
    const cached = KIND_CACHE.get(proxiedUrl);
    if (cached) {
      setProbedKind(cached);
      return;
    }
    setProbedKind(null);
    let active = true;
    void fetch(proxiedUrl, { method: 'HEAD' })
      .then((res) => {
        if (!active) return;
        const ct = res.ok ? (res.headers.get('content-type')?.toLowerCase() ?? '') : '';
        const resolved = ct.startsWith('image/') ? 'image' : ct.startsWith('audio/') ? 'audio' : 'file';
        if (res.ok) KIND_CACHE.set(proxiedUrl, resolved);
        setProbedKind(resolved);
      })
      .catch(() => {
        if (active) setProbedKind('file');
      });
    return () => {
      active = false;
    };
  }, [proxiedUrl, extKind]);

  if (proxiedUrl && extKind === 'file' && probedKind === null && !failed) {
    return (
      <div className={`aspect-square w-full animate-pulse rounded-lg bg-slate-200 dark:bg-slate-800 ${className}`} />
    );
  }

  const kind = extKind !== 'file' ? extKind : (probedKind ?? 'file');

  if (!proxiedUrl || kind === 'file' || failed) {
    return (
      <div
        className={`flex aspect-square w-full items-center justify-center rounded-lg bg-slate-100 text-slate-400 dark:bg-slate-800 dark:text-slate-500 ${className}`}
      >
        <File className="h-10 w-10" />
      </div>
    );
  }

  if (kind === 'audio') {
    return (
      <div
        className={`flex aspect-square w-full flex-col items-center justify-center gap-2 rounded-lg bg-slate-100 p-3 dark:bg-slate-800 ${className}`}
      >
        <Music className="h-9 w-9 text-amber-500" />
        <audio controls preload="none" src={proxiedUrl} onError={() => setFailed(true)} className="w-full" />
      </div>
    );
  }

  return (
    <div className={`relative aspect-square w-full overflow-hidden rounded-lg bg-slate-100 dark:bg-slate-800 ${className}`}>
      <img src={proxiedUrl} alt={alt} loading="lazy" onError={() => setFailed(true)} className="h-full w-full object-cover" />
    </div>
  );
}
