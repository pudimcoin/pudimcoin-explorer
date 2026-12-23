export class RpcError extends Error {
  constructor(
    message: string,
    public readonly code?: number,
  ) {
    super(message);
  }
}

export interface RpcBlockTxVout {
  value: number;
  n: number;
  scriptPubKey: {
    hex: string;
    type: string;
    address?: string;
    addresses?: string[];
  };
}

export interface RpcBlockTxVin {
  coinbase?: string;
  txid?: string;
  vout?: number;
}

export interface RpcBlockTx {
  txid: string;
  version: number;
  size: number;
  vsize: number;
  weight: number;
  vin: RpcBlockTxVin[];
  vout: RpcBlockTxVout[];
}

export interface RpcBlock {
  hash: string;
  height: number;
  version: number;
  merkleroot: string;
  time: number;
  nonce: number;
  bits: string;
  difficulty: number;
  size: number;
  weight: number;
  previousblockhash?: string;
  nextblockhash?: string;
  confirmations?: number;
  tx: RpcBlockTx[];
}

export interface RpcMempoolEntry {
  vsize?: number;
  size?: number;
  fees?: { base?: number };
  fee?: number;
  time?: number;
}

export interface RpcPeerInfo {
  addr: string;
  subver?: string;
  inbound?: boolean;
  synced_blocks?: number;
  pingtime?: number;
}

export interface RpcHandleItem {
  handle: string;
  name: string;
  address: string;
  txid: string;
  vout: number;
  registered_height: number;
  updated_height: number;
  active: boolean;
}

export interface RpcProfileResult {
  address: string;
  handle?: string;
  bio?: string;
  bio_updated_height?: number;
  nft_count?: number;
}

export interface RpcCollectionItem {
  collection_id: string;
  name: string;
  description: string;
  creator_address: string;
  max_supply: number;
  minted_count: number;
  txid: string;
  vout: number;
  created_height: number;
  active: boolean;
}

export interface RpcNftItem {
  nft_id: string;
  collection_id: string;
  name: string;
  description: string;
  uri: string;
  content_hash: string;
  owner_address: string;
  creator_address: string;
  owner_handle: string;
  creator_handle: string;
  listed: boolean;
  txid?: string;
  vout?: number;
  minted_height: number;
  updated_height: number;
  active: boolean;
}

export interface RpcListingItem {
  nft_id: string;
  seller_address?: string;
  seller_handle?: string;
  price: number;
  listed_height?: number;
  restricted: boolean;
  allowed_buyers?: Array<{ address: string; handle: string }>;
}

export class PudimRpcClient {
  private readonly authHeader: string;
  private nextId = 1;

  constructor(
    private readonly url: string,
    user: string,
    pass: string,
  ) {
    this.authHeader = `Basic ${Buffer.from(`${user}:${pass}`).toString('base64')}`;
  }

  async call<T>(method: string, params: unknown[] = []): Promise<T> {
    const id = this.nextId++;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15_000);
    try {
      const res = await fetch(this.url, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: this.authHeader },
        body: JSON.stringify({ jsonrpc: '2.0', id, method, params }),
        signal: controller.signal,
      });
      const json = (await res.json()) as { result?: T; error?: { code: number; message: string } | null };
      if (json.error) throw new RpcError(json.error.message, json.error.code);
      if (!res.ok) throw new RpcError(`RPC HTTP ${res.status}`);
      return json.result as T;
    } finally {
      clearTimeout(timeout);
    }
  }

  getBlockCount(): Promise<number> {
    return this.call<number>('getblockcount');
  }

  getBlockHash(height: number): Promise<string> {
    return this.call<string>('getblockhash', [height]);
  }

  getBlock(hash: string): Promise<RpcBlock> {
    return this.call<RpcBlock>('getblock', [hash, 2]);
  }

  getMiningInfo(): Promise<{ difficulty?: number; networkhashps?: number }> {
    return this.call('getmininginfo');
  }

  getNetworkInfo(): Promise<{ subversion?: string; connections?: number }> {
    return this.call('getnetworkinfo');
  }

  getPeerInfo(): Promise<RpcPeerInfo[]> {
    return this.call('getpeerinfo');
  }

  getMempoolInfo(): Promise<{ size?: number; bytes?: number }> {
    return this.call('getmempoolinfo');
  }

  getRawMempoolVerbose(): Promise<Record<string, RpcMempoolEntry>> {
    return this.call('getrawmempool', [true]);
  }

  getRawTransaction(
    txid: string,
    blockHash?: string,
  ): Promise<RpcBlockTx & { confirmations?: number; time?: number; blockhash?: string }> {
    return this.call('getrawtransaction', blockHash ? [txid, true, blockHash] : [txid, true]);
  }

  async validateAddress(address: string): Promise<boolean> {
    const res = await this.call<{ isvalid: boolean }>('validateaddress', [address]);
    return res.isvalid;
  }

  async getHandle(handle: string): Promise<RpcHandleItem | null> {
    try {
      return await this.call<RpcHandleItem>('gethandle', [handle]);
    } catch (err) {
      if (err instanceof RpcError && err.code === -5) return null;
      throw err;
    }
  }

  async listHandles(count = 500, skip = 0): Promise<RpcHandleItem[]> {
    try {
      return await this.call<RpcHandleItem[]>('listhandles', [count, skip]);
    } catch {
      return [];
    }
  }

  async listAllHandles(batchSize = 1000, maxItems = 50_000): Promise<RpcHandleItem[]> {
    const out: RpcHandleItem[] = [];
    for (let skip = 0; skip < maxItems; skip += batchSize) {
      const batch = await this.listHandles(batchSize, skip);
      out.push(...batch);
      if (batch.length < batchSize) break;
    }
    return out;
  }

  async getProfile(query: string): Promise<RpcProfileResult | null> {
    try {
      return await this.call<RpcProfileResult>('getprofile', [query]);
    } catch (err) {
      if (err instanceof RpcError && err.code === -5) return null;
      throw err;
    }
  }

  async getCollection(collectionId: string): Promise<RpcCollectionItem | null> {
    try {
      return await this.call<RpcCollectionItem>('getcollection', [collectionId]);
    } catch (err) {
      if (err instanceof RpcError && err.code === -5) return null;
      throw err;
    }
  }

  async listCollections(count = 500, skip = 0): Promise<RpcCollectionItem[]> {
    try {
      return await this.call<RpcCollectionItem[]>('listcollections', [count, skip]);
    } catch {
      return [];
    }
  }

  async listAllCollections(batchSize = 1000, maxItems = 50_000): Promise<RpcCollectionItem[]> {
    const out: RpcCollectionItem[] = [];
    for (let skip = 0; skip < maxItems; skip += batchSize) {
      const batch = await this.listCollections(batchSize, skip);
      out.push(...batch);
      if (batch.length < batchSize) break;
    }
    return out;
  }

  async getNft(nftId: string): Promise<RpcNftItem | null> {
    try {
      return await this.call<RpcNftItem>('getnft', [nftId]);
    } catch (err) {
      if (err instanceof RpcError && err.code === -5) return null;
      throw err;
    }
  }

  async listNfts(count = 1000, skip = 0, collectionId?: string): Promise<RpcNftItem[]> {
    try {
      return await this.call<RpcNftItem[]>('listnfts', collectionId ? [count, skip, collectionId] : [count, skip]);
    } catch {
      return [];
    }
  }

  async listAllNfts(collectionId?: string, batchSize = 1000, maxItems = 50_000): Promise<RpcNftItem[]> {
    const out: RpcNftItem[] = [];
    for (let skip = 0; skip < maxItems; skip += batchSize) {
      const batch = await this.listNfts(batchSize, skip, collectionId);
      out.push(...batch);
      if (batch.length < batchSize) break;
    }
    return out;
  }

  async getListing(nftId: string): Promise<RpcListingItem | null> {
    try {
      return await this.call<RpcListingItem>('getlisting', [nftId]);
    } catch (err) {
      if (err instanceof RpcError && err.code === -5) return null;
      throw err;
    }
  }

  async listListings(count = 1000, skip = 0): Promise<RpcListingItem[]> {
    try {
      return await this.call<RpcListingItem[]>('listlistings', [count, skip]);
    } catch {
      return [];
    }
  }

  async listAllListings(batchSize = 1000, maxItems = 50_000): Promise<RpcListingItem[]> {
    const out: RpcListingItem[] = [];
    for (let skip = 0; skip < maxItems; skip += batchSize) {
      const batch = await this.listListings(batchSize, skip);
      out.push(...batch);
      if (batch.length < batchSize) break;
    }
    return out;
  }
}
