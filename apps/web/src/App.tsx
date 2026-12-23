import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  Activity,
  AtSign,
  Blocks,
  Check,
  Copy,
  ExternalLink,
  FolderOpen,
  History,
  Image as ImageIcon,
  Layers,
  Moon,
  Network,
  Search,
  Sun,
  Trophy,
} from 'lucide-react';
import type {
  AddressDetail,
  BlockDetail,
  BlockSummary,
  ChartPoint,
  CollectionDetail,
  CollectionsResponse,
  HandlesResponse,
  MempoolResponse,
  NftDetail,
  NftPublic,
  NftsResponse,
  PeersResponse,
  RichListResponse,
  SearchResponse,
  SearchResultItem,
  SearchResultKind,
  StatsResponse,
  TxDetail,
} from '@pudimcoin-explorer/shared';
import { explorerApi } from './api/client';
import { LineChart } from './components/LineChart';
import { NftPreview } from './components/NftPreview';
import { Pagination } from './components/Pagination';
import {
  formatBytes,
  formatDateTime,
  formatDifficulty,
  formatHashrate,
  formatPudim,
  formatTimeAgo,
  shorten,
} from './lib/format';

type Route =
  | { name: 'home' }
  | { name: 'blocks' }
  | { name: 'block'; id: string }
  | { name: 'tx'; txid: string }
  | { name: 'address'; query: string }
  | { name: 'richlist' }
  | { name: 'search'; query: string }
  | { name: 'nfts' }
  | { name: 'nft'; id: string }
  | { name: 'collections' }
  | { name: 'collection'; id: string }
  | { name: 'handles' }
  | { name: 'mempool' }
  | { name: 'peers' };

function parseHash(): Route {
  const raw = window.location.hash.replace(/^#\/?/, '').trim();
  if (!raw) return { name: 'home' };
  const parts = raw.split('/').filter(Boolean);
  const head = parts[0]?.toLowerCase() ?? '';
  const arg = decodeURIComponent(parts.slice(1).join('/'));
  if (head === 'blocks') return { name: 'blocks' };
  if (head === 'block' && arg) return { name: 'block', id: arg };
  if (head === 'tx' && arg) return { name: 'tx', txid: arg };
  if (head === 'address' && arg) return { name: 'address', query: arg };
  if (head === 'richlist') return { name: 'richlist' };
  if (head === 'search' && arg) return { name: 'search', query: arg };
  if (head === 'nfts') return { name: 'nfts' };
  if (head === 'nft' && arg) return { name: 'nft', id: arg };
  if (head === 'collections') return { name: 'collections' };
  if (head === 'collection' && arg) return { name: 'collection', id: arg };
  if (head === 'handles') return { name: 'handles' };
  if (head === 'mempool') return { name: 'mempool' };
  if (head === 'peers') return { name: 'peers' };
  return { name: 'home' };
}

function go(path: string): void {
  window.location.hash = `#${path}`;
}

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      onClick={() => {
        void navigator.clipboard.writeText(text).catch(() => undefined);
        setCopied(true);
        setTimeout(() => setCopied(false), 1400);
      }}
      className="inline-flex cursor-pointer items-center gap-1 rounded border border-slate-300 px-1.5 py-0.5 text-[11px] text-slate-600 transition hover:border-amber-500 hover:text-amber-500 dark:border-slate-700 dark:text-slate-400"
      title="Copiar"
    >
      {copied ? <Check className="h-3 w-3 text-emerald-500" /> : <Copy className="h-3 w-3" />}
    </button>
  );
}

function searchItemHref(item: SearchResultItem): string {
  if (item.kind === 'block') return `#/block/${encodeURIComponent(item.id)}`;
  if (item.kind === 'tx') return `#/tx/${encodeURIComponent(item.id)}`;
  if (item.kind === 'address' || item.kind === 'handle') return `#/address/${encodeURIComponent(item.id)}`;
  if (item.kind === 'nft') return `#/nft/${encodeURIComponent(item.id)}`;
  return `#/collection/${encodeURIComponent(item.id)}`;
}

const SEARCH_KIND_META: Record<SearchResultKind, { label: string; className: string }> = {
  nft: { label: 'NFT', className: 'bg-amber-500/15 text-amber-700 dark:text-amber-300' },
  collection: { label: 'Coleção', className: 'bg-purple-500/15 text-purple-700 dark:text-purple-300' },
  handle: { label: 'Handle', className: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300' },
  address: { label: 'Endereço', className: 'bg-sky-500/15 text-sky-700 dark:text-sky-300' },
  block: { label: 'Bloco', className: 'bg-slate-500/15 text-slate-700 dark:text-slate-300' },
  tx: { label: 'Transação', className: 'bg-cyan-500/15 text-cyan-700 dark:text-cyan-300' },
};

function safeExternalUri(uri: string): string | null {
  const trimmed = uri.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('ipfs://')) {
    const cid = trimmed.slice('ipfs://'.length).replace(/^ipfs\//, '').trim();
    return cid ? `https://ipfs.filebase.io/ipfs/${cid}` : null;
  }
  try {
    const u = new URL(trimmed);
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.toString() : null;
  } catch {
    return null;
  }
}

function NftCard({ n }: { n: NftPublic }) {
  return (
    <div className="group rounded-xl border border-slate-200 bg-white p-2.5 transition hover:border-amber-500/60 dark:border-slate-800 dark:bg-[#161b22]">
      <a href={`#/nft/${n.nftId}`} className="block">
        <NftPreview uri={n.uri} alt={n.name} />
        <p className="mt-2 truncate text-sm font-semibold group-hover:text-amber-600 dark:group-hover:text-amber-400">
          {n.name}
        </p>
      </a>
      {n.collectionId && n.collectionName && (
        <a
          href={`#/collection/${n.collectionId}`}
          className="block truncate text-[11px] text-amber-600/90 hover:underline dark:text-amber-400/90"
        >
          {n.collectionName}
        </a>
      )}
      <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
        Dono:{' '}
        <a
          href={`#/address/${encodeURIComponent(n.ownerHandle ?? n.ownerAddress)}`}
          className="text-sky-600 hover:underline dark:text-sky-400"
        >
          {n.ownerHandle ?? shorten(n.ownerAddress, 6, 4)}
        </a>
      </p>
      <div className="mt-1 flex items-center justify-between gap-2 text-[11px]">
        {n.listed && n.listPriceSats ? (
          <span className="font-bold text-amber-600 dark:text-amber-400">
            {formatPudim(n.listPriceSats, 2)} PUDIM
          </span>
        ) : (
          <span className="font-mono text-slate-400">{shorten(n.nftId, 6, 4)}</span>
        )}
        {n.restricted && (
          <span className="rounded bg-purple-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-purple-600 dark:text-purple-300">
            Restrito
          </span>
        )}
      </div>
    </div>
  );
}

function StatCard({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-center dark:border-slate-800 dark:bg-[#161b22]">
      <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
        {label}
      </p>
      <p className="mt-1 font-mono text-base font-bold text-slate-900 dark:text-slate-100">{value}</p>
      {sub && <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">{sub}</p>}
    </div>
  );
}

const BLOCKS_PAGE_SIZE = 25;
const BLOCK_TXS_PAGE_SIZE = 25;
const HISTORY_PAGE_SIZE = 25;
const ADDRESS_NFTS_PAGE_SIZE = 12;
const RICHLIST_PAGE_SIZE = 25;
const HANDLES_PAGE_SIZE = 25;
const NFTS_PAGE_SIZE = 24;
const COLLECTIONS_PAGE_SIZE = 18;
const MEMPOOL_PAGE_SIZE = 25;
const PEERS_PAGE_SIZE = 25;
const SEARCH_PAGE_SIZE = 20;

export function App() {
  const [route, setRoute] = useState<Route>(() => parseHash());
  const [dark, setDark] = useState(() => document.documentElement.classList.contains('dark'));
  const [searchInput, setSearchInput] = useState('');
  const [searchPreview, setSearchPreview] = useState<SearchResponse | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchResponse, setSearchResponse] = useState<SearchResponse | null>(null);
  const [searchFilter, setSearchFilter] = useState<'all' | SearchResultKind>('all');
  const [searchMinHeight, setSearchMinHeight] = useState('');
  const [searchMaxHeight, setSearchMaxHeight] = useState('');
  const [searchSort, setSearchSort] = useState<'relevance' | 'height_desc' | 'height_asc'>('relevance');
  const searchBoxRef = useRef<HTMLFormElement | null>(null);

  const [stats, setStats] = useState<StatsResponse | null>(null);
  const [charts, setCharts] = useState<ChartPoint[]>([]);
  const [latestBlocks, setLatestBlocks] = useState<BlockSummary[]>([]);
  const [blocksTotal, setBlocksTotal] = useState(0);
  const [blocksPage, setBlocksPage] = useState(1);
  const [blockTxPage, setBlockTxPage] = useState(1);
  const [addressHistoryPage, setAddressHistoryPage] = useState(1);
  const [addressNftsPage, setAddressNftsPage] = useState(1);
  const [richListPage, setRichListPage] = useState(1);
  const [handlesPage, setHandlesPage] = useState(1);
  const [nftsPage, setNftsPage] = useState(1);
  const [nftHistoryPage, setNftHistoryPage] = useState(1);
  const [collectionsPage, setCollectionsPage] = useState(1);
  const [collectionNftsPage, setCollectionNftsPage] = useState(1);
  const [mempoolPage, setMempoolPage] = useState(1);
  const [peersPage, setPeersPage] = useState(1);
  const [searchPage, setSearchPage] = useState(1);
  const routeRef = useRef<Route>(route);
  const blocksPageRef = useRef<number>(blocksPage);
  const richListPageRef = useRef<number>(richListPage);
  const mempoolPageRef = useRef<number>(mempoolPage);
  useEffect(() => {
    routeRef.current = route;
  }, [route]);
  useEffect(() => {
    blocksPageRef.current = blocksPage;
  }, [blocksPage]);
  useEffect(() => {
    richListPageRef.current = richListPage;
  }, [richListPage]);
  useEffect(() => {
    mempoolPageRef.current = mempoolPage;
  }, [mempoolPage]);
  const [blockDetail, setBlockDetail] = useState<BlockDetail | null>(null);
  const [txDetail, setTxDetail] = useState<TxDetail | null>(null);
  const [addressDetail, setAddressDetail] = useState<AddressDetail | null>(null);
  const [richList, setRichList] = useState<RichListResponse | null>(null);
  const [handles, setHandles] = useState<HandlesResponse | null>(null);
  const [nfts, setNfts] = useState<NftsResponse | null>(null);
  const [nftDetail, setNftDetail] = useState<NftDetail | null>(null);
  const [collections, setCollections] = useState<CollectionsResponse | null>(null);
  const [collectionDetail, setCollectionDetail] = useState<CollectionDetail | null>(null);
  const [onlyListedNfts, setOnlyListedNfts] = useState(false);
  const [mempool, setMempool] = useState<MempoolResponse | null>(null);
  const [peers, setPeers] = useState<PeersResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [pageError, setPageError] = useState<string | null>(null);

  useEffect(() => {
    const onHash = () => {
      const next = parseHash();
      setRoute(next);
      setSearchOpen(false);
      if (next.name === 'block') setBlockTxPage(1);
      if (next.name === 'address') {
        setAddressHistoryPage(1);
        setAddressNftsPage(1);
      }
      if (next.name === 'nft') setNftHistoryPage(1);
      if (next.name === 'collection') setCollectionNftsPage(1);
      if (next.name === 'search') setSearchPage(1);
      window.scrollTo({ top: 0 });
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  useEffect(() => {
    const onClickOutside = (e: MouseEvent) => {
      if (searchBoxRef.current && !searchBoxRef.current.contains(e.target as Node)) {
        setSearchOpen(false);
      }
    };
    document.addEventListener('mousedown', onClickOutside);
    return () => document.removeEventListener('mousedown', onClickOutside);
  }, []);

  useEffect(() => {
    const q = searchInput.trim();
    if (q.length < 2) {
      setSearchPreview(null);
      return;
    }
    let active = true;
    const timer = setTimeout(() => {
      void explorerApi
        .search(q)
        .then((res) => {
          if (active) setSearchPreview(res);
        })
        .catch(() => {
          if (active) setSearchPreview(null);
        });
    }, 220);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [searchInput]);

  const toggleTheme = () => {
    setDark((prev) => {
      const next = !prev;
      document.documentElement.classList.toggle('dark', next);
      localStorage.setItem('pudim-explorer-theme', next ? 'dark' : 'light');
      return next;
    });
  };

  const loadHome = useCallback(async () => {
    try {
      const [s, c, b] = await Promise.all([
        explorerApi.getStats(),
        explorerApi.getCharts(120),
        explorerApi.getBlocks(10, 0),
      ]);
      setStats(s);
      setCharts(c.points);
      setLatestBlocks(b.blocks);
      setPageError(null);
    } catch (err) {
      setPageError(err instanceof Error ? err.message : 'Falha ao carregar dados da rede.');
    }
  }, []);

  useEffect(() => {
    void loadHome();
    const es = new EventSource('/api/events');
    es.onmessage = (ev) => {
      try {
        const msg = JSON.parse(ev.data as string) as { type?: string };
        const cur = routeRef.current;
        if (msg.type === 'block') {
          void loadHome();
          if (cur.name === 'blocks') {
            void explorerApi
              .getBlocks(BLOCKS_PAGE_SIZE, (blocksPageRef.current - 1) * BLOCKS_PAGE_SIZE)
              .then((b) => {
                setLatestBlocks(b.blocks);
                setBlocksTotal(b.total);
              })
              .catch(() => {});
          } else if (cur.name === 'mempool') {
            void explorerApi
              .getMempool(MEMPOOL_PAGE_SIZE, (mempoolPageRef.current - 1) * MEMPOOL_PAGE_SIZE)
              .then(setMempool)
              .catch(() => {});
          } else if (cur.name === 'richlist') {
            void explorerApi
              .getRichList(RICHLIST_PAGE_SIZE, (richListPageRef.current - 1) * RICHLIST_PAGE_SIZE)
              .then(setRichList)
              .catch(() => {});
          }
        } else if (msg.type === 'mempool') {
          void explorerApi.getStats().then(setStats).catch(() => {});
          if (cur.name === 'mempool') {
            void explorerApi
              .getMempool(MEMPOOL_PAGE_SIZE, (mempoolPageRef.current - 1) * MEMPOOL_PAGE_SIZE)
              .then(setMempool)
              .catch(() => {});
          }
        }
      } catch {
        // Ignore malformed SSE event.
      }
    };
    return () => es.close();
  }, [loadHome]);

  useEffect(() => {
    let active = true;
    setPageError(null);
    setLoading(true);
    const run = async () => {
      try {
        if (route.name === 'home') {
          await loadHome();
        } else if (route.name === 'blocks') {
          const b = await explorerApi.getBlocks(BLOCKS_PAGE_SIZE, (blocksPage - 1) * BLOCKS_PAGE_SIZE);
          if (active) {
            setLatestBlocks(b.blocks);
            setBlocksTotal(b.total);
          }
        } else if (route.name === 'block') {
          const b = await explorerApi.getBlock(route.id);
          if (active) setBlockDetail(b);
        } else if (route.name === 'tx') {
          const t = await explorerApi.getTx(route.txid);
          if (active) setTxDetail(t);
        } else if (route.name === 'address') {
          const a = await explorerApi.getAddress(
            route.query,
            HISTORY_PAGE_SIZE,
            (addressHistoryPage - 1) * HISTORY_PAGE_SIZE,
          );
          if (active) setAddressDetail(a);
        } else if (route.name === 'richlist') {
          const r = await explorerApi.getRichList(RICHLIST_PAGE_SIZE, (richListPage - 1) * RICHLIST_PAGE_SIZE);
          if (active) setRichList(r);
        } else if (route.name === 'search') {
          setSearchInput(route.query);
          setSearchFilter('all');
          setSearchMinHeight('');
          setSearchMaxHeight('');
          setSearchSort('relevance');
          setSearchPage(1);
          const res = await explorerApi.search(route.query);
          if (active) setSearchResponse(res);
        } else if (route.name === 'handles') {
          const h = await explorerApi.getHandles(HANDLES_PAGE_SIZE, (handlesPage - 1) * HANDLES_PAGE_SIZE);
          if (active) setHandles(h);
        } else if (route.name === 'nfts') {
          const n = await explorerApi.getNfts(onlyListedNfts, NFTS_PAGE_SIZE, (nftsPage - 1) * NFTS_PAGE_SIZE);
          if (active) setNfts(n);
        } else if (route.name === 'nft') {
          const n = await explorerApi.getNft(
            route.id,
            HISTORY_PAGE_SIZE,
            (nftHistoryPage - 1) * HISTORY_PAGE_SIZE,
          );
          if (active) setNftDetail(n);
        } else if (route.name === 'collections') {
          const c = await explorerApi.getCollections(
            COLLECTIONS_PAGE_SIZE,
            (collectionsPage - 1) * COLLECTIONS_PAGE_SIZE,
          );
          if (active) setCollections(c);
        } else if (route.name === 'collection') {
          const c = await explorerApi.getCollection(
            route.id,
            NFTS_PAGE_SIZE,
            (collectionNftsPage - 1) * NFTS_PAGE_SIZE,
          );
          if (active) setCollectionDetail(c);
        } else if (route.name === 'mempool') {
          const m = await explorerApi.getMempool(MEMPOOL_PAGE_SIZE, (mempoolPage - 1) * MEMPOOL_PAGE_SIZE);
          if (active) setMempool(m);
        } else if (route.name === 'peers') {
          const p = await explorerApi.getPeers();
          if (active) setPeers(p);
        }
      } catch (err) {
        if (active) setPageError(err instanceof Error ? err.message : 'Erro ao carregar página.');
      } finally {
        if (active) setLoading(false);
      }
    };
    void run();
    return () => {
      active = false;
    };
  }, [
    route,
    blocksPage,
    addressHistoryPage,
    richListPage,
    handlesPage,
    nftsPage,
    onlyListedNfts,
    nftHistoryPage,
    collectionsPage,
    collectionNftsPage,
    mempoolPage,
    loadHome,
  ]);

  function handleSearch(e: FormEvent) {
    e.preventDefault();
    const q = searchInput.trim();
    if (!q) return;
    setSearchOpen(false);
    go(`/search/${encodeURIComponent(q)}`);
  }

  const filteredSearchResults = useMemo(() => {
    const base = searchResponse?.results ?? [];
    const minH = searchMinHeight.trim() !== '' ? Number.parseInt(searchMinHeight, 10) : null;
    const maxH = searchMaxHeight.trim() !== '' ? Number.parseInt(searchMaxHeight, 10) : null;
    const filtered = base.filter((item) => {
      if (searchFilter !== 'all' && item.kind !== searchFilter) return false;
      if (minH !== null && Number.isFinite(minH)) {
        if (item.height === null || item.height < minH) return false;
      }
      if (maxH !== null && Number.isFinite(maxH)) {
        if (item.height === null || item.height > maxH) return false;
      }
      return true;
    });
    if (searchSort === 'height_desc') {
      return [...filtered].sort((a, b) => (b.height ?? -1) - (a.height ?? -1) || b.score - a.score);
    }
    if (searchSort === 'height_asc') {
      return [...filtered].sort((a, b) => {
        const ah = a.height ?? Number.MAX_SAFE_INTEGER;
        const bh = b.height ?? Number.MAX_SAFE_INTEGER;
        return ah - bh || b.score - a.score;
      });
    }
    return filtered;
  }, [searchResponse, searchFilter, searchMinHeight, searchMaxHeight, searchSort]);

  const supplyPct =
    stats && BigInt(stats.maxSupplySats) > 0n
      ? ((Number((BigInt(stats.supplySats) * 10000n) / BigInt(stats.maxSupplySats)) / 100).toFixed(2))
      : '0.00';

  const navItems = [
    { path: '/', label: 'Início', active: route.name === 'home' },
    { path: '/blocks', label: 'Blocos', active: route.name === 'blocks' || route.name === 'block' },
    { path: '/richlist', label: 'Rich List', active: route.name === 'richlist' },
    { path: '/nfts', label: 'NFTs', active: route.name === 'nfts' || route.name === 'nft' },
    {
      path: '/collections',
      label: 'Coleções',
      active: route.name === 'collections' || route.name === 'collection',
    },
    { path: '/handles', label: 'Handles', active: route.name === 'handles' },
    { path: '/mempool', label: 'Mempool', active: route.name === 'mempool' },
    { path: '/peers', label: 'Peers', active: route.name === 'peers' },
  ];

  return (
    <div className="min-h-dvh bg-slate-50 text-slate-900 dark:bg-[#0d1117] dark:text-slate-100">
      <header className="sticky top-0 z-20 border-b border-slate-200 bg-white/95 backdrop-blur dark:border-slate-800 dark:bg-[#161b22]/95">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-3 px-4 py-3">
          <a href="#/" className="flex items-center gap-2 font-bold tracking-tight text-slate-900 dark:text-white">
            <img src="/pudim-icon.png" alt="Pudimcoin" className="h-7 w-7 rounded-full object-contain" />
            <span>Pudimcoin Explorer</span>
          </a>

          <nav className="flex flex-1 flex-wrap items-center gap-1 text-xs font-medium">
            {navItems.map((item) => (
              <a
                key={item.path}
                href={`#${item.path}`}
                className={`rounded-lg px-2.5 py-1.5 transition ${
                  item.active
                    ? 'bg-amber-500/15 text-amber-700 dark:text-amber-400'
                    : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
                }`}
              >
                {item.label}
              </a>
            ))}
          </nav>

          <form ref={searchBoxRef} onSubmit={handleSearch} className="relative flex w-full gap-1.5 sm:w-auto">
            <div className="relative flex-1 sm:w-72">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                value={searchInput}
                onFocus={() => setSearchOpen(true)}
                onChange={(e) => {
                  setSearchInput(e.target.value);
                  setSearchOpen(true);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') setSearchOpen(false);
                }}
                placeholder="NFT, descrição, coleção, @handle, bloco..."
                className="w-full rounded-lg border border-slate-300 bg-slate-50 py-1.5 pr-3 pl-8 text-xs outline-none focus:border-amber-500 dark:border-slate-700 dark:bg-[#0d1117] dark:text-slate-100"
              />
              {searchOpen && searchInput.trim().length >= 2 && searchPreview && (
                <div className="absolute top-full right-0 left-0 z-30 mt-1.5 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl dark:border-slate-700 dark:bg-[#161b22]">
                  {searchPreview.results.length === 0 ? (
                    <p className="px-3 py-3 text-xs text-slate-500">Nenhum resultado próximo.</p>
                  ) : (
                    <>
                      <ul className="divide-y divide-slate-100 dark:divide-slate-800">
                        {searchPreview.results.slice(0, 6).map((item) => {
                          const meta = SEARCH_KIND_META[item.kind];
                          return (
                            <li key={`${item.kind}-${item.id}`}>
                              <a
                                href={searchItemHref(item)}
                                onClick={() => setSearchOpen(false)}
                                className="flex items-center gap-2.5 px-3 py-2 text-xs hover:bg-slate-50 dark:hover:bg-slate-800/70"
                              >
                                <span className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold ${meta.className}`}>
                                  {meta.label}
                                </span>
                                <div className="min-w-0 flex-1">
                                  <p className="truncate font-semibold text-slate-900 dark:text-slate-100">{item.title}</p>
                                  <p className="truncate text-[10px] text-slate-500 dark:text-slate-400">{item.subtitle}</p>
                                </div>
                                {item.height !== null && (
                                  <span className="shrink-0 font-mono text-[10px] text-slate-400">#{item.height}</span>
                                )}
                              </a>
                            </li>
                          );
                        })}
                      </ul>
                      <a
                        href={`#/search/${encodeURIComponent(searchInput.trim())}`}
                        onClick={() => setSearchOpen(false)}
                        className="block border-t border-slate-200 bg-slate-50 px-3 py-2 text-center text-[11px] font-semibold text-amber-600 hover:bg-slate-100 dark:border-slate-800 dark:bg-[#0d1117] dark:text-amber-400 dark:hover:bg-slate-800"
                      >
                        Ver todos os {searchPreview.counts.all} resultado(s) com filtros »
                      </a>
                    </>
                  )}
                </div>
              )}
            </div>
            <button
              type="submit"
              className="cursor-pointer rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-amber-400"
            >
              Buscar
            </button>
            <button
              type="button"
              onClick={toggleTheme}
              className="cursor-pointer rounded-lg border border-slate-300 p-1.5 text-slate-600 hover:border-amber-500 dark:border-slate-700 dark:text-slate-300"
              aria-label="Alternar tema"
            >
              {dark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
          </form>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-6 px-4 py-6">
        {pageError && (
          <div className="rounded-xl border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300">
            {pageError}
          </div>
        )}

        {route.name === 'home' && (
          <>
            <section className="space-y-2">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-slate-700 dark:text-slate-300">Resumo da Rede</h2>
                {stats && (
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">
                    Rede: <strong className="uppercase">{stats.network}</strong> · Indexado: {stats.indexedHeight}/{stats.nodeHeight}
                  </span>
                )}
              </div>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <StatCard label="Hashrate da Rede" value={formatHashrate(stats?.networkHashrate ?? 0)} />
                <StatCard label="Dificuldade" value={formatDifficulty(stats?.difficulty ?? 0)} />
                <StatCard
                  label="Supply Emitido"
                  value={stats ? `${formatPudim(stats.supplySats, 2)}` : '—'}
                  sub={`${supplyPct}% de 11,51M PUDIM`}
                />
                <StatCard
                  label="Mempool"
                  value={`${stats?.mempoolTxCount ?? 0} tx`}
                  sub={formatBytes(stats?.mempoolBytes ?? 0)}
                />
                <StatCard label="Altura Atual" value={String(stats?.nodeHeight ?? 0)} />
                <StatCard label="Peers Conectados" value={String(stats?.peerCount ?? 0)} />
                <StatCard label="@handles Ativos" value={String(stats?.handleCount ?? 0)} />
                <StatCard
                  label="NFTs / Anúncios"
                  value={`${stats?.nftCount ?? 0} / ${stats?.listingCount ?? 0}`}
                  sub={`${stats?.assetTxCount ?? 0} ações on-chain`}
                />
              </div>
            </section>

            <section className="grid gap-4 lg:grid-cols-2">
              <LineChart
                title="Network Hashrate"
                points={charts.map((c) => ({ label: `#${c.height}`, value: c.hashrate }))}
                stroke="#38bdf8"
                fill="rgba(56, 189, 248, 0.14)"
                formatValue={formatHashrate}
              />
              <LineChart
                title="Network Difficulty"
                points={charts.map((c) => ({ label: `#${c.height}`, value: c.difficulty }))}
                stroke="#f59e0b"
                fill="rgba(245, 158, 11, 0.14)"
                formatValue={formatDifficulty}
              />
            </section>

            <section className="rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-[#161b22]">
              <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3 dark:border-slate-800">
                <h2 className="text-sm font-semibold">Últimos Blocos</h2>
                <a href="#/blocks" className="text-xs font-medium text-amber-600 hover:underline dark:text-amber-400">
                  Ver todos »
                </a>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 text-[11px] uppercase text-slate-500 dark:border-slate-800 dark:text-slate-400">
                    <tr>
                      <th className="px-4 py-2.5">Altura</th>
                      <th className="px-4 py-2.5">Idade</th>
                      <th className="px-4 py-2.5">Minerador</th>
                      <th className="px-4 py-2.5 text-right">TXs</th>
                      <th className="px-4 py-2.5 text-right">Volume</th>
                      <th className="px-4 py-2.5 text-right">Taxas</th>
                      <th className="px-4 py-2.5 text-right">Tamanho</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                    {latestBlocks.map((b) => (
                      <tr key={b.hash} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                        <td className="px-4 py-2.5 font-mono font-semibold">
                          <a href={`#/block/${b.height}`} className="text-sky-600 hover:underline dark:text-sky-400">
                            {b.height}
                          </a>
                        </td>
                        <td className="px-4 py-2.5 text-slate-500 dark:text-slate-400">{formatTimeAgo(b.time)}</td>
                        <td className="px-4 py-2.5 font-mono">
                          {b.minerAddress ? (
                            <a href={`#/address/${encodeURIComponent(b.minerAddress)}`} className="hover:text-amber-500">
                              {shorten(b.minerAddress, 8, 6)}
                            </a>
                          ) : (
                            '—'
                          )}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono">{b.txCount}</td>
                        <td className="px-4 py-2.5 text-right font-mono">{formatPudim(b.totalVolumeSats, 2)} PUDIM</td>
                        <td className="px-4 py-2.5 text-right font-mono">{formatPudim(b.totalFeesSats, 4)}</td>
                        <td className="px-4 py-2.5 text-right font-mono text-slate-500 dark:text-slate-400">
                          {formatBytes(b.size)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          </>
        )}

        {route.name === 'blocks' && (
          <section className="rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-[#161b22]">
            <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3 dark:border-slate-800">
              <h1 className="flex items-center gap-2 text-base font-bold">
                <Blocks className="h-4 w-4 text-amber-500" />
                Blocos ({blocksTotal})
              </h1>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 text-[11px] uppercase text-slate-500 dark:border-slate-800 dark:text-slate-400">
                  <tr>
                    <th className="px-4 py-2.5">Altura</th>
                    <th className="px-4 py-2.5">Data</th>
                    <th className="px-4 py-2.5">Hash</th>
                    <th className="px-4 py-2.5 text-right">TXs</th>
                    <th className="px-4 py-2.5 text-right">Dificuldade</th>
                    <th className="px-4 py-2.5 text-right">Tamanho</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                  {latestBlocks.map((b) => (
                    <tr key={b.hash} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="px-4 py-2.5 font-mono font-semibold">
                        <a href={`#/block/${b.height}`} className="text-sky-600 hover:underline dark:text-sky-400">
                          {b.height}
                        </a>
                      </td>
                      <td className="px-4 py-2.5 text-slate-500 dark:text-slate-400">{formatDateTime(b.time)}</td>
                      <td className="px-4 py-2.5 font-mono">{shorten(b.hash, 12, 10)}</td>
                      <td className="px-4 py-2.5 text-right font-mono">{b.txCount}</td>
                      <td className="px-4 py-2.5 text-right font-mono">{formatDifficulty(b.difficulty)}</td>
                      <td className="px-4 py-2.5 text-right font-mono">{formatBytes(b.size)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pagination
              page={blocksPage}
              pageSize={BLOCKS_PAGE_SIZE}
              total={blocksTotal}
              onPageChange={(p) => {
                setBlocksPage(p);
                window.scrollTo({ top: 0 });
              }}
            />
          </section>
        )}

        {route.name === 'block' && blockDetail && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h1 className="text-2xl font-bold">Bloco #{blockDetail.height}</h1>
                <p className="mt-0.5 flex items-center gap-2 break-all font-mono text-xs text-slate-500 dark:text-slate-400">
                  {blockDetail.hash}
                  <CopyButton text={blockDetail.hash} />
                </p>
              </div>
              <div className="flex gap-2 text-xs">
                {blockDetail.prevHash && (
                  <a
                    href={`#/block/${blockDetail.height - 1}`}
                    className="rounded-lg border border-slate-300 px-3 py-1.5 hover:border-amber-500 dark:border-slate-700"
                  >
                    « Bloco {blockDetail.height - 1}
                  </a>
                )}
                {blockDetail.nextHash && (
                  <a
                    href={`#/block/${blockDetail.height + 1}`}
                    className="rounded-lg border border-slate-300 px-3 py-1.5 hover:border-amber-500 dark:border-slate-700"
                  >
                    Bloco {blockDetail.height + 1} »
                  </a>
                )}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <StatCard label="Confirmações" value={String(blockDetail.confirmations)} />
              <StatCard label="Data" value={formatDateTime(blockDetail.time)} />
              <StatCard label="Transações" value={String(blockDetail.txCount)} />
              <StatCard label="Dificuldade" value={formatDifficulty(blockDetail.difficulty)} />
              <StatCard label="Volume" value={`${formatPudim(blockDetail.totalVolumeSats, 2)} PUDIM`} />
              <StatCard label="Taxas" value={`${formatPudim(blockDetail.totalFeesSats, 6)} PUDIM`} />
              <StatCard label="Tamanho" value={formatBytes(blockDetail.size)} />
              <StatCard label="Nonce / Bits" value={`${blockDetail.nonce} / ${blockDetail.bits}`} />
            </div>

            <div className="rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-[#161b22]">
              <h2 className="border-b border-slate-200 px-4 py-3 text-sm font-semibold dark:border-slate-800">
                Transações ({blockDetail.txs.length})
              </h2>
              <ul className="divide-y divide-slate-100 dark:divide-slate-800/70">
                {blockDetail.txs
                  .slice((blockTxPage - 1) * BLOCK_TXS_PAGE_SIZE, blockTxPage * BLOCK_TXS_PAGE_SIZE)
                  .map((tx) => (
                    <li key={tx.txid} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-xs">
                      <div className="flex min-w-0 items-center gap-2">
                        <a href={`#/tx/${tx.txid}`} className="truncate font-mono text-sky-600 hover:underline dark:text-sky-400">
                          {shorten(tx.txid, 14, 12)}
                        </a>
                        {tx.isCoinbase && (
                          <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700 dark:text-emerald-400">
                            COINBASE
                          </span>
                        )}
                        {tx.assetLabel && (
                          <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-amber-700 dark:text-amber-400">
                            {tx.assetLabel}
                          </span>
                        )}
                      </div>
                      <span className="font-mono font-semibold">{formatPudim(tx.totalOutputSats, 4)} PUDIM</span>
                    </li>
                  ))}
              </ul>
              <Pagination
                page={blockTxPage}
                pageSize={BLOCK_TXS_PAGE_SIZE}
                total={blockDetail.txs.length}
                onPageChange={setBlockTxPage}
              />
            </div>
          </div>
        )}

        {route.name === 'tx' && txDetail && (
          <div className="space-y-4">
            <div>
              <h1 className="text-2xl font-bold">Transação</h1>
              <p className="mt-0.5 flex items-center gap-2 break-all font-mono text-xs text-slate-500 dark:text-slate-400">
                {txDetail.txid}
                <CopyButton text={txDetail.txid} />
              </p>
            </div>

            {txDetail.asset && (
              <div className="rounded-xl border border-amber-400/50 bg-amber-500/10 p-4 text-xs">
                <p className="text-sm font-bold text-amber-700 dark:text-amber-400">{txDetail.asset.label}</p>
                <div className="mt-2 space-y-1">
                  {txDetail.asset.handle && (
                    <p>
                      Handle:{' '}
                      <a
                        href={`#/address/${encodeURIComponent(txDetail.asset.handle)}`}
                        className="font-mono font-semibold underline"
                      >
                        {txDetail.asset.handle}
                      </a>
                    </p>
                  )}
                  {txDetail.asset.collectionName && (
                    <p>
                      Coleção:{' '}
                      {txDetail.asset.collectionId ? (
                        <a
                          href={`#/collection/${txDetail.asset.collectionId}`}
                          className="font-semibold text-amber-700 underline dark:text-amber-300"
                        >
                          {txDetail.asset.collectionName}
                        </a>
                      ) : (
                        <strong>{txDetail.asset.collectionName}</strong>
                      )}
                    </p>
                  )}
                  {!txDetail.asset.collectionName && txDetail.asset.collectionId && (
                    <p>
                      Coleção:{' '}
                      <a
                        href={`#/collection/${txDetail.asset.collectionId}`}
                        className="font-mono font-semibold text-amber-700 underline dark:text-amber-300"
                      >
                        {shorten(txDetail.asset.collectionId, 12, 10)}
                      </a>
                    </p>
                  )}
                  {txDetail.asset.bio !== null && (
                    <p>Bio: <strong>{txDetail.asset.bio || '(removida)'}</strong></p>
                  )}
                  {txDetail.asset.priceSats !== null && (
                    <p>
                      Preço anunciado: <strong>{formatPudim(txDetail.asset.priceSats)} PUDIM</strong>
                      {txDetail.asset.restricted ? ' (restrito)' : ''}
                    </p>
                  )}
                  {txDetail.asset.uri && <p className="break-all font-mono">URI: {txDetail.asset.uri}</p>}
                  {txDetail.asset.nfts.length > 0 && (
                    <div className="mt-2 grid gap-2 sm:grid-cols-2">
                      {txDetail.asset.nfts.map((n) => (
                        <div key={n.nftId} className="rounded-lg border border-amber-500/30 bg-white/80 p-2 dark:bg-[#0d1117]/80">
                          <a href={`#/nft/${n.nftId}`} className="font-semibold text-amber-700 hover:underline dark:text-amber-300">
                            {n.name}
                          </a>
                          <p className="font-mono text-[11px] text-slate-500">
                            ID:{' '}
                            <a href={`#/nft/${n.nftId}`} className="hover:underline">
                              {shorten(n.nftId, 10, 8)}
                            </a>
                          </p>
                          {n.toAddress && (
                            <p className="font-mono text-[11px]">
                              Destino:{' '}
                              <a href={`#/address/${encodeURIComponent(n.toAddress)}`} className="text-sky-500 hover:underline">
                                {shorten(n.toAddress, 8, 6)}
                              </a>
                            </p>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <StatCard
                label="Bloco"
                value={txDetail.blockHeight !== null ? `#${txDetail.blockHeight}` : 'Mempool'}
                sub={`${txDetail.confirmations} confirmação(ões)`}
              />
              <StatCard label="Data" value={formatDateTime(txDetail.timestamp)} />
              <StatCard label="Tamanho / Peso" value={`${txDetail.vsize} vB`} sub={`${txDetail.weight} wu`} />
              <StatCard
                label="Taxa"
                value={txDetail.feeSats !== null ? `${formatPudim(txDetail.feeSats, 8)} PUDIM` : txDetail.isCoinbase ? 'Coinbase' : '—'}
              />
            </div>

            <div className="grid gap-4 rounded-xl border border-slate-200 bg-white p-4 md:grid-cols-2 dark:border-slate-800 dark:bg-[#161b22]">
              <div className="space-y-2">
                <h2 className="text-xs font-semibold uppercase text-slate-500">Entradas ({txDetail.inputs.length})</h2>
                {txDetail.inputs.map((inp) => (
                  <div
                    key={inp.index}
                    className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-slate-800 dark:bg-[#0d1117]"
                  >
                    <div className="min-w-0">
                      {inp.coinbase ? (
                        <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700 dark:text-emerald-400">
                          COINBASE (Novas moedas)
                        </span>
                      ) : inp.address ? (
                        <a
                          href={`#/address/${encodeURIComponent(inp.handle ?? inp.address)}`}
                          className="block truncate font-mono text-sky-600 hover:underline dark:text-sky-400"
                        >
                          {inp.handle ?? shorten(inp.address, 10, 8)}
                        </a>
                      ) : (
                        <span className="font-mono text-slate-500">Desconhecido</span>
                      )}
                    </div>
                    {!inp.coinbase && (
                      <span className="shrink-0 font-mono font-semibold">{formatPudim(inp.valueSats, 4)}</span>
                    )}
                  </div>
                ))}
                <p className="text-right font-mono text-xs font-bold text-slate-500">
                  Total: {formatPudim(txDetail.totalInputSats, 4)} PUDIM
                </p>
              </div>

              <div className="space-y-2">
                <h2 className="text-xs font-semibold uppercase text-slate-500">Saídas ({txDetail.outputs.length})</h2>
                {txDetail.outputs.map((out) => (
                  <div
                    key={out.index}
                    className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-slate-800 dark:bg-[#0d1117]"
                  >
                    <div className="min-w-0">
                      {out.isOpReturn ? (
                        <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-amber-700 dark:text-amber-400">
                          OP_RETURN ({out.scriptType})
                        </span>
                      ) : out.address ? (
                        <a
                          href={`#/address/${encodeURIComponent(out.handle ?? out.address)}`}
                          className="block truncate font-mono text-sky-600 hover:underline dark:text-sky-400"
                        >
                          {out.handle ?? shorten(out.address, 10, 8)}
                        </a>
                      ) : (
                        <span className="font-mono text-slate-500">{out.scriptType}</span>
                      )}
                    </div>
                    <span className="shrink-0 font-mono font-semibold">{formatPudim(out.valueSats, 4)}</span>
                  </div>
                ))}
                <p className="text-right font-mono text-xs font-bold text-slate-500">
                  Total: {formatPudim(txDetail.totalOutputSats, 4)} PUDIM
                </p>
              </div>
            </div>
          </div>
        )}

        {route.name === 'address' && addressDetail && (
          <div className="space-y-4">
            <div>
              <h1 className="text-2xl font-bold">{addressDetail.handle ?? 'Endereço Pudimcoin'}</h1>
              <p className="mt-0.5 flex items-center gap-2 break-all font-mono text-xs text-slate-500 dark:text-slate-400">
                {addressDetail.address}
                <CopyButton text={addressDetail.address} />
              </p>
              {addressDetail.bio && (
                <p className="mt-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm dark:border-slate-800 dark:bg-[#161b22]">
                  {addressDetail.bio}
                </p>
              )}
            </div>

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <StatCard label="Saldo" value={`${formatPudim(addressDetail.balanceSats, 4)} PUDIM`} />
              <StatCard label="Recebido" value={`${formatPudim(addressDetail.receivedSats, 2)} PUDIM`} />
              <StatCard label="Enviado" value={`${formatPudim(addressDetail.sentSats, 2)} PUDIM`} />
              <StatCard
                label="Transações / Rank"
                value={`${addressDetail.txCount}`}
                sub={addressDetail.rank ? `Rich List #${addressDetail.rank}` : '—'}
              />
            </div>

            {addressDetail.nfts.length > 0 && (
              <section className="rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-[#161b22]">
                <div className="p-4">
                  <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold">
                    <ImageIcon className="h-4 w-4 text-amber-500" />
                    NFTs ({addressDetail.nfts.length})
                  </h2>
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                    {addressDetail.nfts
                      .slice((addressNftsPage - 1) * ADDRESS_NFTS_PAGE_SIZE, addressNftsPage * ADDRESS_NFTS_PAGE_SIZE)
                      .map((n) => (
                        <NftCard key={n.nftId} n={n} />
                      ))}
                  </div>
                </div>
                <Pagination
                  page={addressNftsPage}
                  pageSize={ADDRESS_NFTS_PAGE_SIZE}
                  total={addressDetail.nfts.length}
                  onPageChange={setAddressNftsPage}
                />
              </section>
            )}

            <section className="rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-[#161b22]">
              <h2 className="border-b border-slate-200 px-4 py-3 text-sm font-semibold dark:border-slate-800">
                Histórico ({addressDetail.historyTotal})
              </h2>
              {addressDetail.history.length === 0 ? (
                <p className="py-8 text-center text-xs text-slate-500">Nenhuma transação registrada para este endereço.</p>
              ) : (
                <ul className="divide-y divide-slate-100 dark:divide-slate-800/70">
                  {addressDetail.history.map((h) => (
                    <li key={h.txid} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-xs">
                      <div className="flex min-w-0 items-center gap-2">
                        <a href={`#/tx/${h.txid}`} className="font-mono text-sky-600 hover:underline dark:text-sky-400">
                          {shorten(h.txid, 12, 10)}
                        </a>
                        {h.assetLabel && (
                          <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-amber-700 dark:text-amber-400">
                            {h.assetLabel}
                          </span>
                        )}
                        <span className="text-slate-500 dark:text-slate-400">{formatDateTime(h.timestamp)}</span>
                      </div>
                      <span
                        className={`font-mono font-semibold ${
                          BigInt(h.amountDeltaSats) >= 0n ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-500'
                        }`}
                      >
                        {BigInt(h.amountDeltaSats) >= 0n ? '+' : ''}
                        {formatPudim(h.amountDeltaSats, 4)} PUDIM
                      </span>
                    </li>
                  ))}
                </ul>
              )}
              <Pagination
                page={addressHistoryPage}
                pageSize={HISTORY_PAGE_SIZE}
                total={addressDetail.historyTotal}
                onPageChange={setAddressHistoryPage}
              />
            </section>
          </div>
        )}

        {route.name === 'richlist' && richList && (
          <section className="rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-[#161b22]">
            <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3 dark:border-slate-800">
              <h1 className="flex items-center gap-2 text-base font-bold">
                <Trophy className="h-4 w-4 text-amber-500" />
                Rich List ({richList.total})
              </h1>
              <span className="font-mono text-xs text-slate-500">
                Supply: {formatPudim(richList.supplySats, 2)} PUDIM
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 text-[11px] uppercase text-slate-500 dark:border-slate-800">
                  <tr>
                    <th className="px-4 py-2.5">#</th>
                    <th className="px-4 py-2.5">Endereço</th>
                    <th className="px-4 py-2.5 text-right">Saldo</th>
                    <th className="px-4 py-2.5 text-right">% Supply</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                  {richList.items.map((r) => (
                    <tr key={r.address} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="px-4 py-2.5 font-mono text-slate-500">{r.rank}</td>
                      <td className="px-4 py-2.5 font-mono">
                        <a
                          href={`#/address/${encodeURIComponent(r.handle ?? r.address)}`}
                          className="text-sky-600 hover:underline dark:text-sky-400"
                        >
                          {r.handle ?? r.address}
                        </a>
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono font-semibold">
                        {formatPudim(r.balanceSats, BigInt(r.balanceSats) < 100_000_000n ? 8 : 2)} PUDIM
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono text-slate-500">{r.sharePct.toFixed(2)}%</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pagination
              page={richListPage}
              pageSize={RICHLIST_PAGE_SIZE}
              total={richList.total}
              onPageChange={(p) => {
                setRichListPage(p);
                window.scrollTo({ top: 0 });
              }}
            />
          </section>
        )}

        {route.name === 'search' && (
          <section className="space-y-4">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <h1 className="flex items-center gap-2 text-xl font-bold">
                  <Search className="h-5 w-5 text-amber-500" />
                  Resultados para “{route.query}”
                </h1>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  {searchResponse
                    ? `${filteredSearchResults.length} de ${searchResponse.counts.all} resultado(s) exibidos`
                    : 'Buscando na blockchain...'}
                </p>
              </div>
              <form onSubmit={handleSearch} className="flex w-full gap-2 sm:w-auto">
                <input
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  placeholder="Refinar busca..."
                  className="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs outline-none focus:border-amber-500 sm:w-64 dark:border-slate-700 dark:bg-[#161b22]"
                />
                <button
                  type="submit"
                  className="cursor-pointer rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-amber-400"
                >
                  Buscar
                </button>
              </form>
            </div>

            {searchResponse && (
              <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-[#161b22]">
                <div className="flex flex-wrap gap-1.5 text-xs">
                  {(
                    [
                      ['all', 'Todos'],
                      ['nft', 'NFTs'],
                      ['collection', 'Coleções'],
                      ['handle', 'Handles'],
                      ['address', 'Endereços'],
                      ['block', 'Blocos'],
                      ['tx', 'Transações'],
                    ] as const
                  ).map(([key, label]) => (
                    <button
                      key={key}
                      onClick={() => {
                        setSearchFilter(key);
                        setSearchPage(1);
                      }}
                      className={`cursor-pointer rounded-lg px-2.5 py-1 font-semibold transition ${
                        searchFilter === key
                          ? 'bg-amber-500 text-slate-950'
                          : 'border border-slate-300 text-slate-600 hover:border-amber-500 dark:border-slate-700 dark:text-slate-300'
                      }`}
                    >
                      {label} ({searchResponse.counts[key]})
                    </button>
                  ))}
                </div>

                <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3 text-xs dark:border-slate-800">
                  <span className="text-[11px] font-semibold uppercase text-slate-500">Filtros:</span>
                  <input
                    type="number"
                    min="0"
                    value={searchMinHeight}
                    onChange={(e) => {
                      setSearchMinHeight(e.target.value);
                      setSearchPage(1);
                    }}
                    placeholder="Altura mín."
                    className="w-28 rounded-lg border border-slate-300 bg-slate-50 px-2.5 py-1 font-mono text-xs outline-none focus:border-amber-500 dark:border-slate-700 dark:bg-[#0d1117]"
                  />
                  <input
                    type="number"
                    min="0"
                    value={searchMaxHeight}
                    onChange={(e) => {
                      setSearchMaxHeight(e.target.value);
                      setSearchPage(1);
                    }}
                    placeholder="Altura máx."
                    className="w-28 rounded-lg border border-slate-300 bg-slate-50 px-2.5 py-1 font-mono text-xs outline-none focus:border-amber-500 dark:border-slate-700 dark:bg-[#0d1117]"
                  />
                  <select
                    value={searchSort}
                    onChange={(e) => {
                      setSearchSort(e.target.value as 'relevance' | 'height_desc' | 'height_asc');
                      setSearchPage(1);
                    }}
                    className="rounded-lg border border-slate-300 bg-slate-50 px-2.5 py-1 text-xs outline-none focus:border-amber-500 dark:border-slate-700 dark:bg-[#0d1117]"
                  >
                    <option value="relevance">Mais relevante</option>
                    <option value="height_desc">Bloco mais recente</option>
                    <option value="height_asc">Bloco mais antigo</option>
                  </select>
                  {(searchFilter !== 'all' || searchMinHeight || searchMaxHeight || searchSort !== 'relevance') && (
                    <button
                      onClick={() => {
                        setSearchFilter('all');
                        setSearchMinHeight('');
                        setSearchMaxHeight('');
                        setSearchSort('relevance');
                        setSearchPage(1);
                      }}
                      className="cursor-pointer rounded-lg px-2 py-1 text-[11px] font-medium text-amber-600 hover:underline dark:text-amber-400"
                    >
                      Limpar filtros
                    </button>
                  )}
                </div>
              </div>
            )}

            {searchResponse && filteredSearchResults.length === 0 ? (
              <div className="rounded-xl border border-slate-200 bg-white px-4 py-10 text-center text-xs text-slate-500 dark:border-slate-800 dark:bg-[#161b22]">
                <p className="font-semibold text-slate-700 dark:text-slate-300">
                  Nenhum resultado corresponde aos filtros atuais.
                </p>
                <p className="mt-1">
                  Tente buscar por nome parcial de NFT, descrição, coleção, @handle, altura do bloco, txid ou endereço.
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="space-y-2.5">
                  {filteredSearchResults
                    .slice((searchPage - 1) * SEARCH_PAGE_SIZE, searchPage * SEARCH_PAGE_SIZE)
                    .map((item) => {
                      const meta = SEARCH_KIND_META[item.kind];
                      return (
                        <a
                          key={`${item.kind}-${item.id}`}
                          href={searchItemHref(item)}
                          className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white p-3 transition hover:border-amber-500/60 dark:border-slate-800 dark:bg-[#161b22]"
                        >
                          {item.uri && (
                            <div className="h-12 w-12 shrink-0 overflow-hidden rounded-lg">
                              <NftPreview uri={item.uri} alt={item.title} />
                            </div>
                          )}
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${meta.className}`}>
                                {meta.label}
                              </span>
                              <span className="truncate text-sm font-bold text-slate-900 dark:text-slate-100">
                                {item.title}
                              </span>
                              {item.badge && (
                                <span className="rounded border border-slate-300 px-1.5 py-0.5 font-mono text-[10px] text-slate-600 dark:border-slate-700 dark:text-slate-300">
                                  {item.badge}
                                </span>
                              )}
                            </div>
                            <p className="mt-1 truncate text-xs text-slate-500 dark:text-slate-400">
                              {item.subtitle}
                            </p>
                          </div>
                          {item.height !== null && (
                            <div className="shrink-0 text-right font-mono text-[11px] text-slate-500 dark:text-slate-400">
                              <div>Bloco #{item.height}</div>
                              {item.timestamp !== null && (
                                <div className="text-[10px]">{formatTimeAgo(item.timestamp)}</div>
                              )}
                            </div>
                          )}
                        </a>
                      );
                    })}
                </div>
                <div className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-[#161b22]">
                  <Pagination
                    page={searchPage}
                    pageSize={SEARCH_PAGE_SIZE}
                    total={filteredSearchResults.length}
                    onPageChange={(p) => {
                      setSearchPage(p);
                      window.scrollTo({ top: 0 });
                    }}
                    className="border-t-0"
                  />
                </div>
              </div>
            )}
          </section>
        )}

        {route.name === 'nfts' && nfts && (
          <section className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h1 className="flex items-center gap-2 text-lg font-bold">
                <Layers className="h-5 w-5 text-amber-500" />
                NFTs ({nfts.total})
              </h1>
              <div className="flex flex-wrap gap-2 text-xs">
                <a
                  href="#/collections"
                  className="rounded-lg border border-slate-300 px-3 py-1.5 font-semibold hover:border-amber-500 dark:border-slate-700"
                >
                  Ver Coleções
                </a>
                <button
                  onClick={() => {
                    setOnlyListedNfts(false);
                    setNftsPage(1);
                  }}
                  className={`cursor-pointer rounded-lg px-3 py-1.5 font-semibold ${
                    !onlyListedNfts ? 'bg-amber-500 text-slate-950' : 'border border-slate-300 dark:border-slate-700'
                  }`}
                >
                  Todos
                </button>
                <button
                  onClick={() => {
                    setOnlyListedNfts(true);
                    setNftsPage(1);
                  }}
                  className={`cursor-pointer rounded-lg px-3 py-1.5 font-semibold ${
                    onlyListedNfts ? 'bg-amber-500 text-slate-950' : 'border border-slate-300 dark:border-slate-700'
                  }`}
                >
                  No Marketplace
                </button>
              </div>
            </div>
            {nfts.nfts.length === 0 ? (
              <p className="rounded-xl border border-slate-200 bg-white py-10 text-center text-xs text-slate-500 dark:border-slate-800 dark:bg-[#161b22]">
                Nenhum NFT encontrado.
              </p>
            ) : (
              <>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  {nfts.nfts.map((n) => (
                    <NftCard key={n.nftId} n={n} />
                  ))}
                </div>
                <div className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-[#161b22]">
                  <Pagination
                    page={nftsPage}
                    pageSize={NFTS_PAGE_SIZE}
                    total={nfts.total}
                    onPageChange={(p) => {
                      setNftsPage(p);
                      window.scrollTo({ top: 0 });
                    }}
                    className="border-t-0"
                  />
                </div>
              </>
            )}
          </section>
        )}

        {route.name === 'nft' && nftDetail && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
              <a href="#/nfts" className="hover:text-amber-500">NFTs</a>
              <span>/</span>
              {nftDetail.collection && (
                <>
                  <a href={`#/collection/${nftDetail.collection.collectionId}`} className="hover:text-amber-500">
                    {nftDetail.collection.name}
                  </a>
                  <span>/</span>
                </>
              )}
              <span className="truncate font-semibold text-slate-800 dark:text-slate-200">{nftDetail.name}</span>
            </div>

            <div className="grid gap-6 md:grid-cols-[340px_1fr]">
              <div className="space-y-3">
                <div className="overflow-hidden rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-[#161b22]">
                  <NftPreview uri={nftDetail.uri} alt={nftDetail.name} />
                </div>
                {nftDetail.listed && nftDetail.listPriceSats && (
                  <div className="rounded-xl border border-amber-400/50 bg-amber-500/10 p-4 text-xs">
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-amber-700 dark:text-amber-400">
                      À venda no Marketplace
                    </p>
                    <p className="mt-1 font-mono text-2xl font-bold text-slate-900 dark:text-white">
                      {formatPudim(nftDetail.listPriceSats, 4)} PUDIM
                    </p>
                    <div className="mt-2 space-y-1 text-slate-700 dark:text-slate-300">
                      {nftDetail.sellerAddress && (
                        <p>
                          Vendedor:{' '}
                          <a
                            href={`#/address/${encodeURIComponent(nftDetail.sellerHandle ?? nftDetail.sellerAddress)}`}
                            className="font-mono text-sky-600 hover:underline dark:text-sky-400"
                          >
                            {nftDetail.sellerHandle ?? shorten(nftDetail.sellerAddress, 10, 8)}
                          </a>
                        </p>
                      )}
                      {nftDetail.listedHeight !== null && (
                        <p>
                          Anunciado no bloco:{' '}
                          <a href={`#/block/${nftDetail.listedHeight}`} className="font-mono text-sky-600 hover:underline dark:text-sky-400">
                            #{nftDetail.listedHeight}
                          </a>
                        </p>
                      )}
                      {nftDetail.restricted && (
                        <div className="pt-1">
                          <span className="rounded bg-purple-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-purple-700 dark:text-purple-300">
                            Venda restrita
                          </span>
                          {nftDetail.allowedBuyers.length > 0 && (
                            <div className="mt-1 flex flex-wrap gap-1.5">
                              {nftDetail.allowedBuyers.map((b) => (
                                <a
                                  key={b.address}
                                  href={`#/address/${encodeURIComponent(b.handle ?? b.address)}`}
                                  className="rounded border border-purple-500/30 px-1.5 py-0.5 font-mono text-[11px] hover:underline"
                                >
                                  {b.handle ?? shorten(b.address, 8, 6)}
                                </a>
                              ))}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>

              <div className="space-y-4">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h1 className="text-2xl font-bold">{nftDetail.name}</h1>
                    {nftDetail.active ? (
                      <span className="rounded bg-emerald-500/15 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                        Ativo
                      </span>
                    ) : (
                      <span className="rounded bg-red-500/15 px-2 py-0.5 text-[11px] font-semibold text-red-600 dark:text-red-400">
                        Queimado
                      </span>
                    )}
                    {nftDetail.listed && (
                      <span className="rounded bg-amber-500/15 px-2 py-0.5 text-[11px] font-semibold text-amber-700 dark:text-amber-400">
                        No Marketplace
                      </span>
                    )}
                  </div>
                  <p className="mt-1 flex items-center gap-2 break-all font-mono text-xs text-slate-500 dark:text-slate-400">
                    ID: {nftDetail.nftId}
                    <CopyButton text={nftDetail.nftId} />
                  </p>
                  {nftDetail.description && (
                    <p className="mt-3 rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm leading-relaxed dark:border-slate-800 dark:bg-[#161b22]">
                      {nftDetail.description}
                    </p>
                  )}
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div className="rounded-xl border border-slate-200 bg-white p-3.5 text-xs dark:border-slate-800 dark:bg-[#161b22]">
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                      Dono Atual
                    </p>
                    {nftDetail.active && nftDetail.ownerAddress ? (
                      <a
                        href={`#/address/${encodeURIComponent(nftDetail.ownerHandle ?? nftDetail.ownerAddress)}`}
                        className="mt-1 block truncate font-mono font-semibold text-sky-600 hover:underline dark:text-sky-400"
                      >
                        {nftDetail.ownerHandle ?? shorten(nftDetail.ownerAddress, 10, 8)}
                      </a>
                    ) : (
                      <p className="mt-1 font-semibold text-red-500">Queimado</p>
                    )}
                  </div>

                  <div className="rounded-xl border border-slate-200 bg-white p-3.5 text-xs dark:border-slate-800 dark:bg-[#161b22]">
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                      Criador
                    </p>
                    {nftDetail.creatorAddress ? (
                      <a
                        href={`#/address/${encodeURIComponent(nftDetail.creatorHandle ?? nftDetail.creatorAddress)}`}
                        className="mt-1 block truncate font-mono font-semibold text-sky-600 hover:underline dark:text-sky-400"
                      >
                        {nftDetail.creatorHandle ?? shorten(nftDetail.creatorAddress, 10, 8)}
                      </a>
                    ) : (
                      <p className="mt-1 text-slate-500">—</p>
                    )}
                  </div>

                  <div className="rounded-xl border border-slate-200 bg-white p-3.5 text-xs dark:border-slate-800 dark:bg-[#161b22]">
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                      Coleção
                    </p>
                    {nftDetail.collection ? (
                      <a
                        href={`#/collection/${nftDetail.collection.collectionId}`}
                        className="mt-1 block truncate font-semibold text-amber-600 hover:underline dark:text-amber-400"
                      >
                        {nftDetail.collection.name}
                      </a>
                    ) : (
                      <p className="mt-1 text-slate-500">Sem coleção</p>
                    )}
                  </div>
                </div>

                <div className="rounded-xl border border-slate-200 bg-white p-4 text-xs dark:border-slate-800 dark:bg-[#161b22]">
                  <h2 className="mb-3 text-sm font-semibold">Detalhes Técnicos</h2>
                  <dl className="grid gap-2.5 sm:grid-cols-[150px_1fr]">
                    <dt className="text-slate-500 dark:text-slate-400">TX de Criação</dt>
                    <dd className="flex items-center gap-2 break-all font-mono">
                      <a href={`#/tx/${nftDetail.nftId}`} className="text-sky-600 hover:underline dark:text-sky-400">
                        {shorten(nftDetail.nftId, 14, 12)}
                      </a>
                      <CopyButton text={nftDetail.nftId} />
                    </dd>
                    <dt className="text-slate-500 dark:text-slate-400">Bloco de Criação</dt>
                    <dd className="font-mono">
                      <a href={`#/block/${nftDetail.mintedHeight}`} className="text-sky-600 hover:underline dark:text-sky-400">
                        #{nftDetail.mintedHeight}
                      </a>
                    </dd>
                    <dt className="text-slate-500 dark:text-slate-400">Última Atualização</dt>
                    <dd className="font-mono">
                      <a href={`#/block/${nftDetail.updatedHeight}`} className="text-sky-600 hover:underline dark:text-sky-400">
                        #{nftDetail.updatedHeight}
                      </a>
                    </dd>
                    {nftDetail.active && nftDetail.txid && (
                      <>
                        <dt className="text-slate-500 dark:text-slate-400">UTXO Atual</dt>
                        <dd className="break-all font-mono">
                          <a href={`#/tx/${nftDetail.txid}`} className="text-sky-600 hover:underline dark:text-sky-400">
                            {shorten(nftDetail.txid, 12, 8)}:{nftDetail.vout}
                          </a>
                        </dd>
                      </>
                    )}
                    {nftDetail.contentHash && (
                      <>
                        <dt className="text-slate-500 dark:text-slate-400">SHA-256</dt>
                        <dd className="flex items-center gap-2 break-all font-mono">
                          <span>{shorten(nftDetail.contentHash, 14, 12)}</span>
                          <CopyButton text={nftDetail.contentHash} />
                        </dd>
                      </>
                    )}
                    <dt className="text-slate-500 dark:text-slate-400">URI da Mídia</dt>
                    <dd className="flex items-center gap-2 break-all font-mono">
                      {(() => {
                        const ext = safeExternalUri(nftDetail.uri);
                        return ext ? (
                          <a
                            href={ext}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 text-sky-600 hover:underline dark:text-sky-400"
                          >
                            <span>{nftDetail.uri}</span>
                            <ExternalLink className="h-3 w-3 shrink-0" />
                          </a>
                        ) : (
                          <span>{nftDetail.uri || '—'}</span>
                        );
                      })()}
                      {nftDetail.uri && <CopyButton text={nftDetail.uri} />}
                    </dd>
                  </dl>
                </div>
              </div>
            </div>

            <section className="rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-[#161b22]">
              <h2 className="flex items-center gap-2 border-b border-slate-200 px-4 py-3 text-sm font-semibold dark:border-slate-800">
                <History className="h-4 w-4 text-amber-500" />
                Histórico de Transações ({nftDetail.historyTotal})
              </h2>
              {nftDetail.history.length === 0 ? (
                <p className="py-8 text-center text-xs text-slate-500">Nenhuma transação registrada para este NFT.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-slate-200 text-[11px] uppercase text-slate-500 dark:border-slate-800 dark:text-slate-400">
                      <tr>
                        <th className="px-4 py-2.5">Evento</th>
                        <th className="px-4 py-2.5">De</th>
                        <th className="px-4 py-2.5">Para</th>
                        <th className="px-4 py-2.5 text-right">Valor</th>
                        <th className="px-4 py-2.5">Bloco / Data</th>
                        <th className="px-4 py-2.5">Transação</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                      {nftDetail.history.map((h) => (
                        <tr key={h.txid} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                          <td className="px-4 py-2.5">
                            <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-amber-700 dark:text-amber-400">
                              {h.label}
                            </span>
                            {h.uri && (
                              <p className="mt-1 max-w-[200px] truncate font-mono text-[10px] text-slate-500" title={h.uri}>
                                {h.uri}
                              </p>
                            )}
                          </td>
                          <td className="px-4 py-2.5 font-mono">
                            {h.fromAddress ? (
                              <a
                                href={`#/address/${encodeURIComponent(h.fromHandle ?? h.fromAddress)}`}
                                className="text-sky-600 hover:underline dark:text-sky-400"
                              >
                                {h.fromHandle ?? shorten(h.fromAddress, 8, 6)}
                              </a>
                            ) : (
                              <span className="text-slate-400">—</span>
                            )}
                          </td>
                          <td className="px-4 py-2.5 font-mono">
                            {h.toAddress ? (
                              <a
                                href={`#/address/${encodeURIComponent(h.toHandle ?? h.toAddress)}`}
                                className="text-sky-600 hover:underline dark:text-sky-400"
                              >
                                {h.toHandle ?? shorten(h.toAddress, 8, 6)}
                              </a>
                            ) : (
                              <span className="text-slate-400">—</span>
                            )}
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono font-semibold">
                            {h.priceSats ? `${formatPudim(h.priceSats, 2)} PUDIM` : '—'}
                          </td>
                          <td className="px-4 py-2.5 whitespace-nowrap">
                            <a href={`#/block/${h.height}`} className="font-mono text-sky-600 hover:underline dark:text-sky-400">
                              #{h.height}
                            </a>
                            <span className="block text-[10px] text-slate-500">{formatDateTime(h.timestamp)}</span>
                          </td>
                          <td className="px-4 py-2.5 font-mono">
                            <a href={`#/tx/${h.txid}`} className="text-sky-600 hover:underline dark:text-sky-400">
                              {shorten(h.txid, 8, 6)}
                            </a>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              <Pagination
                page={nftHistoryPage}
                pageSize={HISTORY_PAGE_SIZE}
                total={nftDetail.historyTotal}
                onPageChange={setNftHistoryPage}
              />
            </section>
          </div>
        )}

        {route.name === 'collections' && collections && (
          <section className="space-y-4">
            <h1 className="flex items-center gap-2 text-lg font-bold">
              <FolderOpen className="h-5 w-5 text-amber-500" />
              Coleções ({collections.total})
            </h1>
            {collections.collections.length === 0 ? (
              <p className="rounded-xl border border-slate-200 bg-white py-10 text-center text-xs text-slate-500 dark:border-slate-800 dark:bg-[#161b22]">
                Nenhuma coleção criada ainda.
              </p>
            ) : (
              <>
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  {collections.collections.map((c) => (
                    <a
                      key={c.collectionId}
                      href={`#/collection/${c.collectionId}`}
                      className="group rounded-xl border border-slate-200 bg-white p-4 transition hover:border-amber-500/60 dark:border-slate-800 dark:bg-[#161b22]"
                    >
                      <div className="grid grid-cols-4 gap-1.5">
                        {c.previewUris.length > 0 ? (
                          c.previewUris.map((u, idx) => (
                            <NftPreview key={`${c.collectionId}-${idx}`} uri={u} alt={c.name} />
                          ))
                        ) : (
                          <div className="col-span-4 flex aspect-[4/1] items-center justify-center rounded-lg bg-slate-100 text-xs text-slate-400 dark:bg-slate-800">
                            Sem NFTs ainda
                          </div>
                        )}
                      </div>
                      <h2 className="mt-3 truncate text-base font-bold group-hover:text-amber-600 dark:group-hover:text-amber-400">
                        {c.name}
                      </h2>
                      {c.description && (
                        <p className="mt-0.5 line-clamp-2 text-xs text-slate-500 dark:text-slate-400">{c.description}</p>
                      )}
                      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                        <span className="font-mono text-slate-500 dark:text-slate-400">
                          Criador: {c.creatorHandle ?? shorten(c.creatorAddress, 6, 4)}
                        </span>
                        <span className="rounded bg-amber-500/15 px-2 py-0.5 font-mono font-semibold text-amber-700 dark:text-amber-400">
                          {c.mintedCount}/{c.maxSupply === 0 ? '∞' : c.maxSupply} NFTs
                        </span>
                      </div>
                      {c.floorPriceSats && (
                        <p className="mt-1.5 text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
                          Menor preço: {formatPudim(c.floorPriceSats, 2)} PUDIM ({c.listedCount} à venda)
                        </p>
                      )}
                    </a>
                  ))}
                </div>
                <div className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-[#161b22]">
                  <Pagination
                    page={collectionsPage}
                    pageSize={COLLECTIONS_PAGE_SIZE}
                    total={collections.total}
                    onPageChange={(p) => {
                      setCollectionsPage(p);
                      window.scrollTo({ top: 0 });
                    }}
                    className="border-t-0"
                  />
                </div>
              </>
            )}
          </section>
        )}

        {route.name === 'collection' && collectionDetail && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
              <a href="#/collections" className="hover:text-amber-500">Coleções</a>
              <span>/</span>
              <span className="font-semibold text-slate-800 dark:text-slate-200">{collectionDetail.collection.name}</span>
            </div>

            <div>
              <h1 className="flex items-center gap-2 text-2xl font-bold">
                <FolderOpen className="h-6 w-6 text-amber-500" />
                {collectionDetail.collection.name}
              </h1>
              <p className="mt-0.5 flex items-center gap-2 break-all font-mono text-xs text-slate-500 dark:text-slate-400">
                ID: {collectionDetail.collection.collectionId}
                <CopyButton text={collectionDetail.collection.collectionId} />
              </p>
              {collectionDetail.collection.description && (
                <p className="mt-3 rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm dark:border-slate-800 dark:bg-[#161b22]">
                  {collectionDetail.collection.description}
                </p>
              )}
            </div>

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <StatCard
                label="Criador"
                value={
                  collectionDetail.collection.creatorHandle ??
                  shorten(collectionDetail.collection.creatorAddress, 6, 4)
                }
              />
              <StatCard
                label="Cunhados / Máximo"
                value={`${collectionDetail.collection.mintedCount} / ${collectionDetail.collection.maxSupply === 0 ? '∞' : collectionDetail.collection.maxSupply}`}
              />
              <StatCard
                label="À Venda / Floor"
                value={String(collectionDetail.collection.listedCount)}
                sub={
                  collectionDetail.collection.floorPriceSats
                    ? `${formatPudim(collectionDetail.collection.floorPriceSats, 2)} PUDIM`
                    : 'Sem anúncios'
                }
              />
              <StatCard
                label="Bloco de Criação"
                value={`#${collectionDetail.collection.createdHeight}`}
              />
            </div>

            <div className="flex flex-wrap gap-3 text-xs">
              <a
                href={`#/address/${encodeURIComponent(collectionDetail.collection.creatorHandle ?? collectionDetail.collection.creatorAddress)}`}
                className="rounded-lg border border-slate-300 px-3 py-1.5 hover:border-amber-500 dark:border-slate-700"
              >
                Perfil do Criador »
              </a>
              <a
                href={`#/tx/${collectionDetail.collection.txid}`}
                className="rounded-lg border border-slate-300 px-3 py-1.5 hover:border-amber-500 dark:border-slate-700"
              >
                Transação de Criação »
              </a>
              <a
                href={`#/block/${collectionDetail.collection.createdHeight}`}
                className="rounded-lg border border-slate-300 px-3 py-1.5 hover:border-amber-500 dark:border-slate-700"
              >
                Bloco #{collectionDetail.collection.createdHeight} »
              </a>
            </div>

            <section className="space-y-3">
              <h2 className="text-sm font-semibold">NFTs da Coleção ({collectionDetail.nftsTotal})</h2>
              {collectionDetail.nfts.length === 0 ? (
                <p className="rounded-xl border border-slate-200 bg-white py-10 text-center text-xs text-slate-500 dark:border-slate-800 dark:bg-[#161b22]">
                  Nenhum NFT ativo nesta coleção.
                </p>
              ) : (
                <>
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                    {collectionDetail.nfts.map((n) => (
                      <NftCard key={n.nftId} n={n} />
                    ))}
                  </div>
                  <div className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-[#161b22]">
                    <Pagination
                      page={collectionNftsPage}
                      pageSize={NFTS_PAGE_SIZE}
                      total={collectionDetail.nftsTotal}
                      onPageChange={setCollectionNftsPage}
                      className="border-t-0"
                    />
                  </div>
                </>
              )}
            </section>
          </div>
        )}

        {route.name === 'handles' && handles && (
          <section className="rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-[#161b22]">
            <h1 className="flex items-center gap-2 border-b border-slate-200 px-4 py-3 text-base font-bold dark:border-slate-800">
              <AtSign className="h-4 w-4 text-amber-500" />
              Handles Registrados ({handles.total})
            </h1>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 text-[11px] uppercase text-slate-500 dark:border-slate-800">
                  <tr>
                    <th className="px-4 py-2.5">Handle</th>
                    <th className="px-4 py-2.5">Endereço</th>
                    <th className="px-4 py-2.5 text-right">Bloco</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                  {handles.handles.map((h) => (
                    <tr key={h.handle} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="px-4 py-2.5 font-mono font-semibold text-amber-600 dark:text-amber-400">
                        <a href={`#/address/${encodeURIComponent(h.handle)}`} className="hover:underline">
                          {h.handle}
                        </a>
                      </td>
                      <td className="px-4 py-2.5 font-mono">{h.address}</td>
                      <td className="px-4 py-2.5 text-right font-mono">{h.registeredHeight}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pagination
              page={handlesPage}
              pageSize={HANDLES_PAGE_SIZE}
              total={handles.total}
              onPageChange={(p) => {
                setHandlesPage(p);
                window.scrollTo({ top: 0 });
              }}
            />
          </section>
        )}

        {route.name === 'mempool' && mempool && (
          <section className="rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-[#161b22]">
            <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3 dark:border-slate-800">
              <h1 className="flex items-center gap-2 text-base font-bold">
                <Activity className="h-4 w-4 text-amber-500" />
                Mempool ({mempool.count} tx)
              </h1>
              <span className="font-mono text-xs text-slate-500">{formatBytes(mempool.bytes)}</span>
            </div>
            {mempool.items.length === 0 ? (
              <p className="py-8 text-center text-xs text-slate-500">Nenhuma transação pendente no mempool.</p>
            ) : (
              <ul className="divide-y divide-slate-100 dark:divide-slate-800/70">
                {mempool.items.map((m) => (
                  <li key={m.txid} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-xs">
                    <div className="flex items-center gap-2">
                      <a href={`#/tx/${m.txid}`} className="font-mono text-sky-600 hover:underline dark:text-sky-400">
                        {shorten(m.txid, 14, 12)}
                      </a>
                      {m.assetLabel && (
                        <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-amber-700 dark:text-amber-400">
                          {m.assetLabel}
                        </span>
                      )}
                    </div>
                    <span className="font-mono text-slate-500">
                      {m.vsize} vB · taxa {formatPudim(m.feeSats, 6)} PUDIM
                    </span>
                  </li>
                ))}
              </ul>
            )}
            <Pagination
              page={mempoolPage}
              pageSize={MEMPOOL_PAGE_SIZE}
              total={mempool.count}
              onPageChange={(p) => {
                setMempoolPage(p);
                window.scrollTo({ top: 0 });
              }}
            />
          </section>
        )}

        {route.name === 'peers' && peers && (
          <section className="rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-[#161b22]">
            <h1 className="flex items-center gap-2 border-b border-slate-200 px-4 py-3 text-base font-bold dark:border-slate-800">
              <Network className="h-4 w-4 text-amber-500" />
              Peers Conectados ({peers.peers.length})
            </h1>
            {peers.peers.length === 0 ? (
              <p className="py-8 text-center text-xs text-slate-500">Nenhum peer conectado no momento.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 text-[11px] uppercase text-slate-500 dark:border-slate-800">
                    <tr>
                      <th className="px-4 py-2.5">Endereço</th>
                      <th className="px-4 py-2.5">Versão</th>
                      <th className="px-4 py-2.5">Direção</th>
                      <th className="px-4 py-2.5 text-right">Blocos</th>
                      <th className="px-4 py-2.5 text-right">Ping</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                    {peers.peers
                      .slice((peersPage - 1) * PEERS_PAGE_SIZE, peersPage * PEERS_PAGE_SIZE)
                      .map((p) => (
                        <tr key={p.addr}>
                          <td className="px-4 py-2.5 font-mono">{p.addr}</td>
                          <td className="px-4 py-2.5 text-slate-500">{p.subver}</td>
                          <td className="px-4 py-2.5">{p.inbound ? 'Entrada' : 'Saída'}</td>
                          <td className="px-4 py-2.5 text-right font-mono">{p.syncedBlocks}</td>
                          <td className="px-4 py-2.5 text-right font-mono">{p.pingMs !== null ? `${p.pingMs} ms` : '—'}</td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            )}
            <Pagination
              page={peersPage}
              pageSize={PEERS_PAGE_SIZE}
              total={peers.peers.length}
              onPageChange={setPeersPage}
            />
          </section>
        )}

        {loading && (
          <p className="py-6 text-center text-xs text-slate-500 dark:text-slate-400">Carregando...</p>
        )}
      </main>

      <footer className="mt-10 border-t border-slate-200 py-5 text-center text-[11px] text-slate-500 dark:border-slate-800 dark:text-slate-400">
        Pudimcoin Explorer · {stats?.version || 'Scrypt'} · Atualização em tempo real via SSE
      </footer>
    </div>
  );
}
