import {
  AddressDetailSchema,
  BlockDetailSchema,
  BlocksListResponseSchema,
  ChartsResponseSchema,
  CollectionDetailSchema,
  CollectionsResponseSchema,
  HandlesResponseSchema,
  MempoolResponseSchema,
  NftDetailSchema,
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
  type CollectionDetail,
  type CollectionsResponse,
  type HandlesResponse,
  type MempoolResponse,
  type NftDetail,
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
  getBlocks: (limit = 25, offset = 0): Promise<BlocksListResponse> =>
    getJson(`/blocks?limit=${limit}&offset=${offset}`, BlocksListResponseSchema),
  getBlock: (id: string): Promise<BlockDetail> => getJson(`/block/${encodeURIComponent(id)}`, BlockDetailSchema),
  getTx: (txid: string): Promise<TxDetail> => getJson(`/tx/${encodeURIComponent(txid)}`, TxDetailSchema),
  getAddress: (query: string, historyLimit = 25, historyOffset = 0): Promise<AddressDetail> =>
    getJson(
      `/address/${encodeURIComponent(query)}?historyLimit=${historyLimit}&historyOffset=${historyOffset}`,
      AddressDetailSchema,
    ),
  getRichList: (limit = 25, offset = 0): Promise<RichListResponse> =>
    getJson(`/richlist?limit=${limit}&offset=${offset}`, RichListResponseSchema),
  getHandles: (limit = 25, offset = 0): Promise<HandlesResponse> =>
    getJson(`/handles?limit=${limit}&offset=${offset}`, HandlesResponseSchema),
  getNfts: (listedOnly = false, limit = 24, offset = 0): Promise<NftsResponse> =>
    getJson(
      `/nfts?limit=${limit}&offset=${offset}${listedOnly ? '&listed=true' : ''}`,
      NftsResponseSchema,
    ),
  getNft: (id: string, historyLimit = 25, historyOffset = 0): Promise<NftDetail> =>
    getJson(
      `/nft/${encodeURIComponent(id)}?historyLimit=${historyLimit}&historyOffset=${historyOffset}`,
      NftDetailSchema,
    ),
  getCollections: (limit = 18, offset = 0): Promise<CollectionsResponse> =>
    getJson(`/collections?limit=${limit}&offset=${offset}`, CollectionsResponseSchema),
  getCollection: (id: string, limit = 24, offset = 0): Promise<CollectionDetail> =>
    getJson(`/collection/${encodeURIComponent(id)}?limit=${limit}&offset=${offset}`, CollectionDetailSchema),
  getMempool: (limit = 25, offset = 0): Promise<MempoolResponse> =>
    getJson(`/mempool?limit=${limit}&offset=${offset}`, MempoolResponseSchema),
  getPeers: (): Promise<PeersResponse> => getJson('/peers', PeersResponseSchema),
  search: (q: string): Promise<SearchResponse> =>
    getJson(`/search?q=${encodeURIComponent(q.trim())}`, SearchResponseSchema),
};
