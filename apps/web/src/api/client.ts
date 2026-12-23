import {
  AddressDetailSchema,
  BlockDetailSchema,
  BlocksListResponseSchema,
  ChartsResponseSchema,
  HandlesResponseSchema,
  MempoolResponseSchema,
  NftsResponseSchema,
  PeersResponseSchema,
  RichListResponseSchema,
  SearchResponseSchema,
  StatsResponseSchema,
  TxDetailSchema,
  type AddressDetail,
  type BlockDetail,
  type BlocksListResponse,
  type ChartsResponse,
  type HandlesResponse,
  type MempoolResponse,
  type NftsResponse,
  type PeersResponse,
  type RichListResponse,
  type SearchResponse,
  type StatsResponse,
  type TxDetail,
} from '@pudimcoin-explorer/shared';

async function getJson<T>(path: string, schema: { parse: (v: unknown) => T }): Promise<T> {
  const res = await fetch(`/api${path}`);
  const data: unknown = await res.json().catch(() => ({ error: 'Resposta inválida da API.' }));
  if (!res.ok) {
    const msg =
      typeof data === 'object' && data !== null && 'error' in data && typeof data.error === 'string'
        ? data.error
        : `Erro HTTP ${res.status}`;
    throw new Error(msg);
  }
  return schema.parse(data);
}

export const explorerApi = {
  getStats: (): Promise<StatsResponse> => getJson('/stats', StatsResponseSchema),
  getCharts: (limit = 120): Promise<ChartsResponse> => getJson(`/charts?limit=${limit}`, ChartsResponseSchema),
  getBlocks: (limit = 15, offset = 0): Promise<BlocksListResponse> =>
    getJson(`/blocks?limit=${limit}&offset=${offset}`, BlocksListResponseSchema),
  getBlock: (id: string): Promise<BlockDetail> => getJson(`/block/${encodeURIComponent(id)}`, BlockDetailSchema),
  getTx: (txid: string): Promise<TxDetail> => getJson(`/tx/${encodeURIComponent(txid)}`, TxDetailSchema),
  getAddress: (query: string): Promise<AddressDetail> =>
    getJson(`/address/${encodeURIComponent(query)}`, AddressDetailSchema),
  getRichList: (): Promise<RichListResponse> => getJson('/richlist', RichListResponseSchema),
  getHandles: (): Promise<HandlesResponse> => getJson('/handles', HandlesResponseSchema),
  getNfts: (listedOnly = false): Promise<NftsResponse> =>
    getJson(`/nfts${listedOnly ? '?listed=true' : ''}`, NftsResponseSchema),
  getMempool: (): Promise<MempoolResponse> => getJson('/mempool', MempoolResponseSchema),
  getPeers: (): Promise<PeersResponse> => getJson('/peers', PeersResponseSchema),
  search: (q: string): Promise<SearchResponse> =>
    getJson(`/search?q=${encodeURIComponent(q.trim())}`, SearchResponseSchema),
};
