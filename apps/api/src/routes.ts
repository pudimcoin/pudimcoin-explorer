import { Readable } from 'node:stream';
import type { FastifyInstance } from 'fastify';
import {
  AddressDetailSchema,
  BlockDetailSchema,
  BlocksListResponseSchema,
  ChartsResponseSchema,
  CollectionDetailSchema,
  CollectionsResponseSchema,
  decodeAssetOpReturnHex,
  HandlesResponseSchema,
  MAX_MONEY_SATS,
  MempoolResponseSchema,
  NftDetailSchema,
  NftsResponseSchema,
  PeersResponseSchema,
  RichListResponseSchema,
  SearchResponseSchema,
  StatsResponseSchema,
  TxDetailSchema,
  type SearchResultItem,
} from '@pudimcoin-explorer/shared';
import type { AppEnv } from './env.js';
import type { ExplorerEventHub } from './events.js';
import type { ExplorerIndexer } from './indexer.js';
import { fetchSafeExternalMedia, isAllowedInlineMime, MAX_MEDIA_BYTES } from './media.js';
import type { PudimRpcClient, RpcBlockTxVout } from './rpc.js';
import { normalizeSearchText, scoreField, tokenizeSearchText } from './search.js';

function pudimToSats(value: number): bigint {
  return BigInt(Math.round(value * 100_000_000));
}

function voutAddress(vout: RpcBlockTxVout): string | null {
  if (vout.scriptPubKey.address) return vout.scriptPubKey.address;
  if (vout.scriptPubKey.addresses?.length === 1) return vout.scriptPubKey.addresses[0] ?? null;
  return null;
}

function parsePageParams(
  q: { limit?: string; offset?: string },
  defaultLimit: number,
  maxLimit = 100,
): { limit: number; offset: number } {
  const parsedLimit = Number.parseInt(q.limit ?? String(defaultLimit), 10);
  const limit = Number.isFinite(parsedLimit)
    ? Math.min(Math.max(parsedLimit, 1), maxLimit)
    : defaultLimit;
  const parsedOffset = Number.parseInt(q.offset ?? '0', 10);
  const offset = Number.isFinite(parsedOffset) ? Math.max(parsedOffset, 0) : 0;
  return { limit, offset };
}

export function registerRoutes(
  app: FastifyInstance,
  env: AppEnv,
  rpc: PudimRpcClient,
  indexer: ExplorerIndexer,
  events: ExplorerEventHub,
): void {
  app.get('/api/health', async () => ({ ok: true }));

  app.get('/api/stats', async (_req, reply) => {
    try {
      const [mining, net, mempool, handles, nfts, listings] = await Promise.all([
        rpc.getMiningInfo(),
        rpc.getNetworkInfo(),
        rpc.getMempoolInfo(),
        rpc.listHandles(1000, 0),
        rpc.listNfts(1000, 0),
        rpc.listListings(1000, 0),
      ]);
      const nodeHeight = indexer.getNodeHeight();
      const indexedHeight = indexer.getIndexedHeight();
      return StatsResponseSchema.parse({
        network: env.PUDIM_NETWORK,
        nodeHeight,
        indexedHeight,
        synced: nodeHeight > 0 && indexedHeight >= nodeHeight,
        difficulty: mining.difficulty ?? 0,
        networkHashrate: Math.max(0, mining.networkhashps ?? 0),
        mempoolTxCount: mempool.size ?? 0,
        mempoolBytes: mempool.bytes ?? 0,
        supplySats: indexer.getCirculatingSupplySats(),
        maxSupplySats: MAX_MONEY_SATS.toString(),
        peerCount: net.connections ?? 0,
        handleCount: handles.filter((h) => h.active).length,
        nftCount: nfts.filter((n) => n.active).length,
        listingCount: listings.length,
        assetTxCount: indexer.getAssetTxCount(),
        version: net.subversion ?? '',
      });
    } catch {
      return reply.status(503).send({ error: 'Node RPC unavailable' });
    }
  });

  app.get('/api/charts', async (req) => {
    const rawLimit = Number((req.query as { limit?: string }).limit ?? '120');
    const limit = Number.isFinite(rawLimit) ? Math.min(Math.max(Math.floor(rawLimit), 10), 500) : 120;
    return ChartsResponseSchema.parse({ points: indexer.getChartPoints(limit) });
  });

  app.get('/api/blocks', async (req) => {
    const { limit, offset } = parsePageParams(req.query as { limit?: string; offset?: string }, 25);
    return BlocksListResponseSchema.parse({
      blocks: indexer.getLatestBlocks(limit, offset),
      totalHeight: indexer.getIndexedHeight(),
      total: indexer.getBlocksCount(),
      limit,
      offset,
    });
  });

  app.get('/api/block/:id', async (req, reply) => {
    const raw = ((req.params as { id?: string }).id ?? '').trim();
    let hash = raw;
    if (/^\d+$/.test(raw)) {
      try {
        hash = await rpc.getBlockHash(Number.parseInt(raw, 10));
      } catch {
        return reply.status(404).send({ error: 'Bloco não encontrado.' });
      }
    } else if (!/^[0-9a-fA-F]{64}$/.test(raw)) {
      return reply.status(400).send({ error: 'Altura ou hash de bloco inválida.' });
    }

    let block;
    try {
      block = await rpc.getBlock(hash);
    } catch {
      return reply.status(404).send({ error: 'Bloco não encontrado.' });
    }

    const indexed = indexer.getBlockSummaryByHash(block.hash);
    let totalVolume = 0n;
    const txs = block.tx.map((tx) => {
      const isCoinbase = tx.vin.length > 0 && Boolean(tx.vin[0]?.coinbase);
      let outSum = 0n;
      let assetLabel: string | null = null;
      for (const o of tx.vout) {
        outSum += pudimToSats(o.value);
        if (!assetLabel) {
          const decoded = decodeAssetOpReturnHex(o.scriptPubKey.hex);
          if (decoded) assetLabel = decoded.label;
        }
      }
      totalVolume += outSum;
      return {
        txid: tx.txid,
        isCoinbase,
        inputCount: tx.vin.length,
        outputCount: tx.vout.length,
        totalOutputSats: outSum.toString(),
        assetLabel,
      };
    });

    return BlockDetailSchema.parse({
      height: block.height,
      hash: block.hash,
      prevHash: block.previousblockhash ?? null,
      nextHash: block.nextblockhash ?? null,
      merkleRoot: block.merkleroot,
      time: block.time,
      size: block.size,
      weight: block.weight,
      bits: block.bits,
      nonce: block.nonce,
      version: block.version,
      difficulty: block.difficulty,
      txCount: block.tx.length,
      totalVolumeSats: (indexed ? BigInt(indexed.total_volume_sats) : totalVolume).toString(),
      totalFeesSats: indexed?.total_fees_sats ?? '0',
      confirmations: Math.max(0, block.confirmations ?? 0),
      txs,
    });
  });

  app.get('/api/tx/:txid', async (req, reply) => {
    const txid = ((req.params as { txid?: string }).txid ?? '').trim().toLowerCase();
    if (!/^[0-9a-f]{64}$/.test(txid)) {
      return reply.status(400).send({ error: 'TXID inválido.' });
    }
    const blockInfo = indexer.getTxBlockInfo(txid);
    let tx;
    try {
      tx = await rpc.getRawTransaction(txid, blockInfo?.hash);
    } catch {
      return reply.status(404).send({ error: 'Transação não encontrada.' });
    }

    const handles = await rpc.listHandles(1000, 0);
    const addrToHandle = new Map(handles.filter((h) => h.active).map((h) => [h.address, h.handle]));

    const isCoinbase = tx.vin.length > 0 && Boolean(tx.vin[0]?.coinbase);
    let totalIn = 0n;
    let totalOut = 0n;
    let allInputsKnown = !isCoinbase;

    const inputs = tx.vin.map((vin, idx) => {
      if (vin.coinbase) {
        return {
          index: idx,
          address: null,
          handle: null,
          valueSats: '0',
          scriptType: 'coinbase',
          txid: null,
          vout: null,
          coinbase: true,
        };
      }
      const prev = vin.txid && vin.vout !== undefined ? indexer.getUtxoInfo(vin.txid, vin.vout) : null;
      if (prev) {
        totalIn += BigInt(prev.value_sats);
      } else {
        allInputsKnown = false;
      }
      const addr = prev?.address ?? null;
      return {
        index: idx,
        address: addr,
        handle: addr ? (addrToHandle.get(addr) ?? null) : null,
        valueSats: prev?.value_sats ?? '0',
        scriptType: 'utxo',
        txid: vin.txid ?? null,
        vout: vin.vout ?? null,
      };
    });

    let decoded: ReturnType<typeof decodeAssetOpReturnHex> = null;
    for (const vout of tx.vout) {
      if (vout.scriptPubKey.type === 'nulldata' || vout.scriptPubKey.hex.toLowerCase().startsWith('6a')) {
        const parsed = decodeAssetOpReturnHex(vout.scriptPubKey.hex);
        if (parsed) {
          decoded = parsed;
          break;
        }
      }
    }
    const outputs = tx.vout.map((vout) => {
      const val = pudimToSats(vout.value);
      totalOut += val;
      const addr = voutAddress(vout);
      const isOpReturn = vout.scriptPubKey.type === 'nulldata' || vout.scriptPubKey.hex.toLowerCase().startsWith('6a');
      return {
        index: vout.n,
        address: addr,
        handle: addr ? (addrToHandle.get(addr) ?? null) : null,
        valueSats: val.toString(),
        scriptType: vout.scriptPubKey.type,
        isOpReturn,
      };
    });

    let asset = null;
    if (decoded) {
      const nfts: Array<{ nftId: string; name: string; uri: string; toAddress: string | null }> = [];
      const wantedIds = decoded.nftIds ?? (decoded.nftId ? [decoded.nftId] : []);
      if (wantedIds.length > 0) {
        const allNfts = await rpc.listNfts(1000, 0);
        const byId = new Map(allNfts.map((n) => [n.nft_id.toLowerCase(), n]));
        wantedIds.forEach((id, i) => {
          const meta = byId.get(id.toLowerCase());
          const out = tx.vout[1 + i];
          nfts.push({
            nftId: id,
            name: meta?.name ?? id.slice(0, 12),
            uri: meta?.uri ?? '',
            toAddress: out ? voutAddress(out) : null,
          });
        });
      } else if (decoded.opcode === 0x11 && decoded.name) {
        nfts.push({
          nftId: tx.txid,
          name: decoded.name,
          uri: decoded.uri ?? '',
          toAddress: tx.vout[1] ? voutAddress(tx.vout[1]!) : null,
        });
      }
      asset = {
        opcode: decoded.opcode,
        label: decoded.label,
        handle: decoded.handle ?? null,
        bio: decoded.bio ?? null,
        collectionId:
          decoded.opcode === 0x10 ? tx.txid : decoded.opcode === 0x11 ? (decoded.collectionId ?? null) : null,
        collectionName: decoded.opcode === 0x10 ? (decoded.name ?? null) : null,
        priceSats: decoded.priceSats ?? null,
        restricted: Boolean(decoded.restricted),
        uri: decoded.uri ?? null,
        nfts,
      };
    }

    const tip = indexer.getNodeHeight();
    const confirmations =
      tx.confirmations ?? (blockInfo ? Math.max(1, tip - blockInfo.height + 1) : 0);

    return TxDetailSchema.parse({
      txid: tx.txid,
      blockHeight: blockInfo?.height ?? null,
      blockHash: tx.blockhash ?? blockInfo?.hash ?? null,
      confirmations: Math.max(0, confirmations),
      timestamp: tx.time ?? null,
      size: tx.size,
      vsize: tx.vsize,
      weight: tx.weight,
      version: tx.version,
      isCoinbase,
      feeSats: allInputsKnown && totalIn >= totalOut ? (totalIn - totalOut).toString() : null,
      totalInputSats: isCoinbase ? totalOut.toString() : totalIn.toString(),
      totalOutputSats: totalOut.toString(),
      inputs,
      outputs,
      asset,
    });
  });

  app.get('/api/address/:query', async (req, reply) => {
    const raw = ((req.params as { query?: string }).query ?? '').trim();
    if (!raw || raw.length > 100) {
      return reply.status(400).send({ error: 'Endereço ou @handle inválido.' });
    }
    let address = raw;
    if (raw.startsWith('@')) {
      const h = await rpc.getHandle(raw.slice(1).toLowerCase());
      if (!h?.active) return reply.status(404).send({ error: 'Handle não encontrado.' });
      address = h.address;
    } else {
      const valid = await rpc.validateAddress(raw).catch(() => false);
      if (!valid) return reply.status(400).send({ error: 'Endereço inválido.' });
    }

    const [profile, allNfts, listings, collections] = await Promise.all([
      rpc.getProfile(address),
      rpc.listAllNfts(),
      rpc.listAllListings(),
      rpc.listAllCollections(),
    ]);
    const q = req.query as { historyLimit?: string; historyOffset?: string };
    const { limit: historyLimit, offset: historyOffset } = parsePageParams(
      { limit: q.historyLimit, offset: q.historyOffset },
      25,
    );
    const listingMap = new Map(listings.map((l) => [l.nft_id.toLowerCase(), l]));
    const collectionNameMap = new Map(collections.map((c) => [c.collection_id.toLowerCase(), c.name]));
    const stats = indexer.getAddressStats(address);
    const historyTotal = indexer.getAddressHistoryCount(address);
    const tip = Math.max(indexer.getNodeHeight(), indexer.getIndexedHeight(), 0);
    const history = indexer.getAddressHistory(address, historyLimit, historyOffset).map((h) => ({
      txid: h.txid,
      height: h.height,
      timestamp: h.timestamp,
      confirmations: Math.max(1, tip - h.height + 1),
      amountDeltaSats: h.amount_delta_sats,
      assetLabel: h.asset_label,
    }));

    const nfts = allNfts
      .filter((n) => n.active && n.owner_address === address)
      .map((n) => {
        const lst = listingMap.get(n.nft_id.toLowerCase());
        return {
          nftId: n.nft_id,
          collectionId: n.collection_id ?? '',
          collectionName: n.collection_id ? (collectionNameMap.get(n.collection_id.toLowerCase()) ?? null) : null,
          name: n.name,
          description: n.description,
          uri: n.uri,
          contentHash: n.content_hash ?? '',
          ownerAddress: n.owner_address,
          ownerHandle: n.owner_handle || null,
          creatorAddress: n.creator_address,
          creatorHandle: n.creator_handle || null,
          listed: Boolean(n.listed),
          listPriceSats: lst ? pudimToSats(lst.price).toString() : null,
          restricted: Boolean(lst?.restricted),
          mintedHeight: n.minted_height,
          updatedHeight: n.updated_height,
        };
      });

    return AddressDetailSchema.parse({
      address,
      handle: profile?.handle && profile.handle.length > 0 ? profile.handle : null,
      bio: profile?.bio ?? '',
      bioUpdatedHeight: profile?.bio_updated_height ?? 0,
      balanceSats: stats?.balance_sats ?? '0',
      receivedSats: stats?.received_sats ?? '0',
      sentSats: stats?.sent_sats ?? '0',
      txCount: stats?.tx_count ?? 0,
      rank: stats?.rank ?? null,
      history,
      historyTotal,
      historyLimit,
      historyOffset,
      nfts,
    });
  });

  app.get('/api/richlist', async (req) => {
    const { limit, offset } = parsePageParams(req.query as { limit?: string; offset?: string }, 25);
    const [rows, total, handles] = await Promise.all([
      indexer.getRichList(limit, offset),
      Promise.resolve(indexer.getRichListCount()),
      rpc.listAllHandles(),
    ]);
    const addrToHandle = new Map(handles.filter((h) => h.active).map((h) => [h.address, h.handle]));
    const supply = BigInt(indexer.getCirculatingSupplySats());
    const items = rows.map((r) => {
      const bal = BigInt(r.balanceSats);
      const sharePct = supply > 0n ? Number((bal * 10000n) / supply) / 100 : 0;
      return {
        rank: r.rank,
        address: r.address,
        handle: addrToHandle.get(r.address) ?? null,
        balanceSats: r.balanceSats,
        sharePct,
      };
    });
    return RichListResponseSchema.parse({
      supplySats: supply.toString(),
      items,
      total,
      limit,
      offset,
    });
  });

  app.get('/api/handles', async (req) => {
    const { limit, offset } = parsePageParams(req.query as { limit?: string; offset?: string }, 25);
    const allHandles = (await rpc.listAllHandles()).filter((h) => h.active);
    const slice = allHandles.slice(offset, offset + limit);
    return HandlesResponseSchema.parse({
      handles: slice.map((h) => ({
        handle: h.handle,
        name: h.name,
        address: h.address,
        registeredHeight: h.registered_height,
        txid: h.txid,
      })),
      total: allHandles.length,
      limit,
      offset,
    });
  });

  app.get('/api/nfts', async (req) => {
    const q = req.query as { listed?: string; limit?: string; offset?: string };
    const onlyListed = q.listed === 'true';
    const { limit, offset } = parsePageParams(q, 24);
    const [allNfts, listings, collections] = await Promise.all([
      rpc.listAllNfts(),
      rpc.listAllListings(),
      rpc.listAllCollections(),
    ]);
    const listingMap = new Map(listings.map((l) => [l.nft_id.toLowerCase(), l]));
    const collectionNameMap = new Map(collections.map((c) => [c.collection_id.toLowerCase(), c.name]));
    const filtered = allNfts.filter((n) => n.active && (!onlyListed || n.listed));
    const nfts = filtered.slice(offset, offset + limit).map((n) => {
      const lst = listingMap.get(n.nft_id.toLowerCase());
      return {
        nftId: n.nft_id,
        collectionId: n.collection_id ?? '',
        collectionName: n.collection_id ? (collectionNameMap.get(n.collection_id.toLowerCase()) ?? null) : null,
        name: n.name,
        description: n.description,
        uri: n.uri,
        contentHash: n.content_hash ?? '',
        ownerAddress: n.owner_address,
        ownerHandle: n.owner_handle || null,
        creatorAddress: n.creator_address,
        creatorHandle: n.creator_handle || null,
        listed: Boolean(n.listed),
        listPriceSats: lst ? pudimToSats(lst.price).toString() : null,
        restricted: Boolean(lst?.restricted),
        mintedHeight: n.minted_height,
        updatedHeight: n.updated_height,
      };
    });
    return NftsResponseSchema.parse({ nfts, total: filtered.length, limit, offset });
  });

  app.get('/api/nft/:id', async (req, reply) => {
    const nftId = ((req.params as { id?: string }).id ?? '').trim().toLowerCase();
    if (!/^[0-9a-f]{64}$/.test(nftId)) {
      return reply.status(400).send({ error: 'ID de NFT inválido.' });
    }
    const q = req.query as { historyLimit?: string; historyOffset?: string };
    const { limit: historyLimit, offset: historyOffset } = parsePageParams(
      { limit: q.historyLimit, offset: q.historyOffset },
      25,
    );
    const [nft, handles] = await Promise.all([rpc.getNft(nftId), rpc.listAllHandles()]);
    const addrToHandle = new Map(handles.filter((h) => h.active).map((h) => [h.address, h.handle]));
    const historyTotal = indexer.getNftHistoryCount(nftId);
    const historyRows = indexer.getNftHistory(nftId, historyLimit, historyOffset);
    const tip = Math.max(indexer.getNodeHeight(), indexer.getIndexedHeight(), 0);
    const history = historyRows.map((h) => ({
      txid: h.txid,
      height: h.height,
      timestamp: h.timestamp,
      confirmations: Math.max(1, tip - h.height + 1),
      opcode: h.opcode,
      label: h.label,
      fromAddress: h.from_address,
      fromHandle: h.from_address ? (addrToHandle.get(h.from_address) ?? null) : null,
      toAddress: h.to_address,
      toHandle: h.to_address ? (addrToHandle.get(h.to_address) ?? null) : null,
      priceSats: h.price_sats,
      uri: h.uri,
    }));

    if (!nft) {
      if (historyRows.length === 0) {
        return reply.status(404).send({ error: 'NFT não encontrado.' });
      }
      const mintRow = historyRows.find((r) => r.opcode === 0x11) ?? historyRows[historyRows.length - 1]!;
      const latestRow = historyRows[0]!;
      let name = nftId.slice(0, 12);
      let description = '';
      let collectionId = '';
      let uri = latestRow.uri ?? mintRow.uri ?? '';
      let collection: {
        collectionId: string;
        name: string;
        description: string;
        maxSupply: number;
        mintedCount: number;
      } | null = null;
      try {
        const blockInfo = indexer.getTxBlockInfo(mintRow.txid);
        const mintTx = await rpc.getRawTransaction(mintRow.txid, blockInfo?.hash);
        for (const o of mintTx.vout) {
          const parsed = decodeAssetOpReturnHex(o.scriptPubKey.hex);
          if (parsed && parsed.opcode === 0x11) {
            if (parsed.name) name = parsed.name;
            if (parsed.description) description = parsed.description;
            if (parsed.uri) uri = latestRow.uri ?? parsed.uri;
            if (parsed.collectionId) {
              collectionId = parsed.collectionId;
              const col = await rpc.getCollection(collectionId);
              if (col) {
                collection = {
                  collectionId: col.collection_id,
                  name: col.name,
                  description: col.description,
                  maxSupply: col.max_supply,
                  mintedCount: col.minted_count,
                };
              }
            }
            break;
          }
        }
      } catch {
        // Keep history-derived fallback fields.
      }
      const creatorAddress = mintRow.to_address ?? '';
      return NftDetailSchema.parse({
        nftId,
        collectionId,
        collectionName: collection?.name ?? null,
        name,
        description,
        uri,
        contentHash: '',
        ownerAddress: '',
        ownerHandle: null,
        creatorAddress,
        creatorHandle: creatorAddress ? (addrToHandle.get(creatorAddress) ?? null) : null,
        listed: false,
        listPriceSats: null,
        restricted: false,
        mintedHeight: mintRow.height,
        updatedHeight: latestRow.height,
        active: false,
        txid: '',
        vout: 0,
        sellerAddress: null,
        sellerHandle: null,
        listedHeight: null,
        allowedBuyers: [],
        collection,
        history,
        historyTotal,
        historyLimit,
        historyOffset,
      });
    }

    const [listing, col] = await Promise.all([
      nft.listed ? rpc.getListing(nftId) : Promise.resolve(null),
      nft.collection_id ? rpc.getCollection(nft.collection_id) : Promise.resolve(null),
    ]);
    return NftDetailSchema.parse({
      nftId: nft.nft_id,
      collectionId: nft.collection_id ?? '',
      collectionName: col?.name ?? null,
      name: nft.name,
      description: nft.description,
      uri: nft.uri,
      contentHash: nft.content_hash ?? '',
      ownerAddress: nft.owner_address,
      ownerHandle: nft.owner_handle || null,
      creatorAddress: nft.creator_address,
      creatorHandle: nft.creator_handle || null,
      listed: Boolean(nft.listed),
      listPriceSats: listing ? pudimToSats(listing.price).toString() : null,
      restricted: Boolean(listing?.restricted),
      mintedHeight: nft.minted_height,
      updatedHeight: nft.updated_height,
      active: Boolean(nft.active),
      txid: nft.txid ?? '',
      vout: nft.vout ?? 0,
      sellerAddress: listing?.seller_address ?? null,
      sellerHandle: listing?.seller_handle || null,
      listedHeight: listing?.listed_height ?? null,
      allowedBuyers: (listing?.allowed_buyers ?? []).map((b) => ({
        address: b.address,
        handle: b.handle || null,
      })),
      collection: col
        ? {
            collectionId: col.collection_id,
            name: col.name,
            description: col.description,
            maxSupply: col.max_supply,
            mintedCount: col.minted_count,
          }
        : null,
      history,
      historyTotal,
      historyLimit,
      historyOffset,
    });
  });

  app.get('/api/collections', async (req) => {
    const { limit, offset } = parsePageParams(req.query as { limit?: string; offset?: string }, 18);
    const [collections, allNfts, listings, handles] = await Promise.all([
      rpc.listAllCollections(),
      rpc.listAllNfts(),
      rpc.listAllListings(),
      rpc.listAllHandles(),
    ]);
    const addrToHandle = new Map(handles.filter((h) => h.active).map((h) => [h.address, h.handle]));
    const listingMap = new Map(listings.map((l) => [l.nft_id.toLowerCase(), l]));
    const activeCols = collections.filter((c) => c.active);
    const items = activeCols.slice(offset, offset + limit).map((c) => {
      const colId = c.collection_id.toLowerCase();
      const colNfts = allNfts.filter((n) => n.active && n.collection_id.toLowerCase() === colId);
      let listedCount = 0;
      let floor: bigint | null = null;
      for (const n of colNfts) {
        const lst = listingMap.get(n.nft_id.toLowerCase());
        if (lst) {
          listedCount += 1;
          const p = pudimToSats(lst.price);
          if (floor === null || p < floor) floor = p;
        }
      }
      return {
        collectionId: c.collection_id,
        name: c.name,
        description: c.description,
        creatorAddress: c.creator_address,
        creatorHandle: addrToHandle.get(c.creator_address) ?? null,
        maxSupply: c.max_supply,
        mintedCount: c.minted_count,
        txid: c.txid,
        createdHeight: c.created_height,
        active: Boolean(c.active),
        listedCount,
        floorPriceSats: floor !== null ? floor.toString() : null,
        previewUris: colNfts.slice(0, 4).map((n) => n.uri),
      };
    });
    return CollectionsResponseSchema.parse({ collections: items, total: activeCols.length, limit, offset });
  });

  app.get('/api/collection/:id', async (req, reply) => {
    const colId = ((req.params as { id?: string }).id ?? '').trim().toLowerCase();
    if (!/^[0-9a-f]{64}$/.test(colId)) {
      return reply.status(400).send({ error: 'ID de coleção inválido.' });
    }
    const { limit, offset } = parsePageParams(req.query as { limit?: string; offset?: string }, 24);
    const [col, allNfts, listings, handles] = await Promise.all([
      rpc.getCollection(colId),
      rpc.listAllNfts(colId),
      rpc.listAllListings(),
      rpc.listAllHandles(),
    ]);
    if (!col) {
      return reply.status(404).send({ error: 'Coleção não encontrada.' });
    }
    const addrToHandle = new Map(handles.filter((h) => h.active).map((h) => [h.address, h.handle]));
    const listingMap = new Map(listings.map((l) => [l.nft_id.toLowerCase(), l]));
    const activeNfts = allNfts.filter((n) => n.active);
    let listedCount = 0;
    let floor: bigint | null = null;
    for (const n of activeNfts) {
      const lst = listingMap.get(n.nft_id.toLowerCase());
      if (lst) {
        listedCount += 1;
        const p = pudimToSats(lst.price);
        if (floor === null || p < floor) floor = p;
      }
    }
    const nfts = activeNfts.slice(offset, offset + limit).map((n) => {
      const lst = listingMap.get(n.nft_id.toLowerCase());
      return {
        nftId: n.nft_id,
        collectionId: n.collection_id ?? '',
        collectionName: col.name,
        name: n.name,
        description: n.description,
        uri: n.uri,
        contentHash: n.content_hash ?? '',
        ownerAddress: n.owner_address,
        ownerHandle: n.owner_handle || null,
        creatorAddress: n.creator_address,
        creatorHandle: n.creator_handle || null,
        listed: Boolean(n.listed),
        listPriceSats: lst ? pudimToSats(lst.price).toString() : null,
        restricted: Boolean(lst?.restricted),
        mintedHeight: n.minted_height,
        updatedHeight: n.updated_height,
      };
    });
    return CollectionDetailSchema.parse({
      collection: {
        collectionId: col.collection_id,
        name: col.name,
        description: col.description,
        creatorAddress: col.creator_address,
        creatorHandle: addrToHandle.get(col.creator_address) ?? null,
        maxSupply: col.max_supply,
        mintedCount: col.minted_count,
        txid: col.txid,
        createdHeight: col.created_height,
        active: Boolean(col.active),
        listedCount,
        floorPriceSats: floor !== null ? floor.toString() : null,
        previewUris: activeNfts.slice(0, 4).map((n) => n.uri),
      },
      nfts,
      nftsTotal: activeNfts.length,
      limit,
      offset,
    });
  });

  app.get('/api/mempool', async (req) => {
    const { limit, offset } = parsePageParams(req.query as { limit?: string; offset?: string }, 25);
    const [info, verbose] = await Promise.all([rpc.getMempoolInfo(), rpc.getRawMempoolVerbose()]);
    const allEntries = Object.entries(verbose).sort((a, b) => (b[1].time ?? 0) - (a[1].time ?? 0));
    const entries = allEntries.slice(offset, offset + limit);
    const items = await Promise.all(
      entries.map(async ([txid, e]) => {
        let assetLabel: string | null = null;
        try {
          const tx = await rpc.getRawTransaction(txid);
          for (const o of tx.vout) {
            const d = decodeAssetOpReturnHex(o.scriptPubKey.hex);
            if (d) {
              assetLabel = d.label;
              break;
            }
          }
        } catch {
          assetLabel = null;
        }
        const feeVal = e.fees?.base ?? e.fee ?? 0;
        return {
          txid,
          vsize: e.vsize ?? e.size ?? 0,
          feeSats: pudimToSats(feeVal).toString(),
          time: e.time ?? Math.floor(Date.now() / 1000),
          assetLabel,
        };
      }),
    );
    return MempoolResponseSchema.parse({
      count: info.size ?? allEntries.length,
      bytes: info.bytes ?? 0,
      items,
      limit,
      offset,
    });
  });

  app.get('/api/peers', async () => {
    const peers = await rpc.getPeerInfo().catch(() => []);
    return PeersResponseSchema.parse({
      peers: peers.map((p) => ({
        addr: p.addr,
        subver: p.subver ?? '',
        inbound: Boolean(p.inbound),
        syncedBlocks: p.synced_blocks ?? -1,
        pingMs: p.pingtime !== undefined ? Math.round(p.pingtime * 1000) : null,
      })),
    });
  });

  app.get('/api/search', async (req) => {
    const rawQuery = ((req.query as { q?: string }).q ?? '').trim();
    const emptyCounts = { all: 0, block: 0, tx: 0, address: 0, handle: 0, nft: 0, collection: 0 };
    if (!rawQuery) {
      return SearchResponseSchema.parse({ query: rawQuery, results: [], counts: emptyCounts });
    }

    const qNorm = normalizeSearchText(rawQuery);
    const qTokens = tokenizeSearchText(rawQuery);
    const qNoHash = qNorm.replace(/^#/, '');
    const results: SearchResultItem[] = [];
    const seen = new Set<string>();
    const addResult = (item: SearchResultItem) => {
      const key = `${item.kind}:${item.id.toLowerCase()}`;
      if (seen.has(key)) return;
      seen.add(key);
      results.push(item);
    };

    const [handles, collections, allNfts, listings] = await Promise.all([
      rpc.listHandles(1000, 0),
      rpc.listCollections(1000, 0),
      rpc.listNfts(1000, 0),
      rpc.listListings(1000, 0),
    ]);
    const addrToHandle = new Map(handles.filter((h) => h.active).map((h) => [h.address, h.handle]));
    const listingMap = new Map(listings.map((l) => [l.nft_id.toLowerCase(), l]));
    const colMap = new Map(collections.map((c) => [c.collection_id.toLowerCase(), c]));
    const firstNftByCol = new Map<string, string>();
    for (const n of allNfts) {
      if (n.active && n.collection_id && !firstNftByCol.has(n.collection_id.toLowerCase())) {
        firstNftByCol.set(n.collection_id.toLowerCase(), n.uri);
      }
    }

    for (const b of indexer.searchBlocks(rawQuery, 15)) {
      const exactHeight = /^\d+$/.test(qNoHash) && String(b.height) === qNoHash;
      const exactHash = b.hash.toLowerCase() === qNorm;
      const score = exactHeight || exactHash ? 220 : /^\d+$/.test(qNoHash) ? 115 : 135;
      addResult({
        kind: 'block',
        id: String(b.height),
        title: `Bloco #${b.height}`,
        subtitle: b.hash,
        badge: `${b.tx_count} TX${b.tx_count === 1 ? '' : 's'}`,
        uri: null,
        score,
        height: b.height,
        timestamp: b.time,
      });
    }

    if (/^[0-9a-f]{64}$/.test(qNorm)) {
      const blockInfo = indexer.getTxBlockInfo(qNorm);
      try {
        const tx = await rpc.getRawTransaction(qNorm, blockInfo?.hash);
        addResult({
          kind: 'tx',
          id: tx.txid,
          title: `TX ${tx.txid.slice(0, 12)}...${tx.txid.slice(-8)}`,
          subtitle: tx.txid,
          badge: blockInfo ? `Bloco #${blockInfo.height}` : 'Mempool',
          uri: null,
          score: 215,
          height: blockInfo?.height ?? null,
          timestamp: tx.time ?? null,
        });
      } catch {
        // Not a transaction.
      }
    }

    const txRows = indexer.searchTxs(rawQuery, 15);
    for (const t of txRows) {
      const isHexMatch = /^[0-9a-f]{4,64}$/.test(qNorm);
      addResult({
        kind: 'tx',
        id: t.txid,
        title: t.asset_label ?? `TX ${t.txid.slice(0, 12)}...${t.txid.slice(-8)}`,
        subtitle: t.txid,
        badge: t.asset_label ? `Bloco #${t.height}` : `${t.height}`,
        uri: null,
        score: t.txid.toLowerCase() === qNorm ? 215 : isHexMatch ? 120 : 88,
        height: t.height,
        timestamp: t.timestamp,
      });
    }

    if (qNorm.length >= 3 && !/^[0-9a-f]{4,64}$/.test(qNorm) && !/^\d+$/.test(qNoHash)) {
      for (const t of indexer.getAssetTxs(300)) {
        const labelScore = scoreField(qNorm, qTokens, t.asset_label, 20);
        if (labelScore > 0) {
          addResult({
            kind: 'tx',
            id: t.txid,
            title: t.asset_label,
            subtitle: t.txid,
            badge: `Bloco #${t.height}`,
            uri: null,
            score: labelScore,
            height: t.height,
            timestamp: t.timestamp,
          });
        }
      }
    }

    const activeHandles = handles.filter((h) => h.active);
    const profilesByAddr = new Map<string, string>();
    if (activeHandles.length <= 80 && qNorm.length >= 2) {
      const profiles = await Promise.all(
        activeHandles.map((h) => rpc.getProfile(h.address).catch(() => null)),
      );
      profiles.forEach((p, idx) => {
        if (p?.bio) profilesByAddr.set(activeHandles[idx]!.address, p.bio);
      });
    }

    for (const h of activeHandles) {
      const bio = profilesByAddr.get(h.address) ?? '';
      const bestScore = Math.max(
        scoreField(qNorm, qTokens, h.handle, 95),
        scoreField(qNorm, qTokens, h.name, 95),
        scoreField(qNorm, qTokens, h.address, 65),
        scoreField(qNorm, qTokens, bio, 55),
      );
      if (bestScore > 0) {
        addResult({
          kind: 'handle',
          id: h.handle,
          title: h.handle,
          subtitle: bio ? `${bio} · ${h.address}` : h.address,
          badge: `Bloco #${h.registered_height}`,
          uri: null,
          score: bestScore,
          height: h.registered_height,
          timestamp: null,
        });
      }
    }

    if (rawQuery.length >= 4 && !/\s/.test(rawQuery)) {
      const isValidExact = await rpc.validateAddress(rawQuery).catch(() => false);
      if (isValidExact) {
        const stats = indexer.getAddressStats(rawQuery);
        const h = addrToHandle.get(rawQuery) ?? null;
        addResult({
          kind: 'address',
          id: rawQuery,
          title: h ? `${h} (${rawQuery.slice(0, 10)}...)` : rawQuery,
          subtitle: stats ? `${(Number(BigInt(stats.balance_sats)) / 1e8).toFixed(4)} PUDIM · ${stats.tx_count} TXs` : 'Endereço válido',
          badge: h ? 'Com handle' : 'Endereço',
          uri: null,
          score: 210,
          height: null,
          timestamp: null,
        });
      }
      for (const a of indexer.searchAddresses(rawQuery, 15)) {
        const h = addrToHandle.get(a.address) ?? null;
        addResult({
          kind: 'address',
          id: a.address,
          title: h ? `${h} (${a.address.slice(0, 10)}...)` : a.address,
          subtitle: `${(Number(BigInt(a.balance_sats)) / 1e8).toFixed(4)} PUDIM · ${a.tx_count} TXs`,
          badge: h ? 'Com handle' : 'Endereço',
          uri: null,
          score: a.address.toLowerCase() === qNorm ? 210 : 140,
          height: null,
          timestamp: null,
        });
      }
    }

    const isShortNumeric = /^\d{1,5}$/.test(qNoHash);
    for (const c of collections) {
      if (!c.active) continue;
      const creatorHandle = addrToHandle.get(c.creator_address) ?? '';
      const bestScore = Math.max(
        scoreField(qNorm, qTokens, c.name, 95),
        scoreField(qNorm, qTokens, c.description, 65),
        isShortNumeric ? 0 : scoreField(qNorm, qTokens, c.collection_id, 85),
        isShortNumeric ? 0 : scoreField(qNorm, qTokens, creatorHandle, 50),
        isShortNumeric ? 0 : scoreField(qNorm, qTokens, c.creator_address, 45),
      );
      if (bestScore > 0) {
        addResult({
          kind: 'collection',
          id: c.collection_id,
          title: c.name,
          subtitle: c.description || `Criador: ${creatorHandle || c.creator_address}`,
          badge: `${c.minted_count}/${c.max_supply === 0 ? '∞' : c.max_supply} NFTs`,
          uri: firstNftByCol.get(c.collection_id.toLowerCase()) ?? null,
          score: bestScore,
          height: c.created_height,
          timestamp: null,
        });
      }
    }

    for (const n of allNfts) {
      if (!n.active) continue;
      const col = n.collection_id ? colMap.get(n.collection_id.toLowerCase()) : undefined;
      const lst = listingMap.get(n.nft_id.toLowerCase());
      const bestScore = Math.max(
        scoreField(qNorm, qTokens, n.name, 100),
        scoreField(qNorm, qTokens, n.description, 75),
        isShortNumeric ? 0 : scoreField(qNorm, qTokens, n.nft_id, 90),
        scoreField(qNorm, qTokens, col?.name ?? '', 55),
        isShortNumeric ? 0 : scoreField(qNorm, qTokens, n.owner_handle, 50),
        isShortNumeric ? 0 : scoreField(qNorm, qTokens, n.owner_address, 45),
        isShortNumeric ? 0 : scoreField(qNorm, qTokens, n.creator_handle, 50),
        isShortNumeric ? 0 : scoreField(qNorm, qTokens, n.creator_address, 45),
        isShortNumeric ? 0 : scoreField(qNorm, qTokens, n.uri, 40),
      );
      if (bestScore > 0) {
        const subParts: string[] = [];
        if (n.description) subParts.push(n.description);
        if (col) subParts.push(`Coleção: ${col.name}`);
        subParts.push(`Dono: ${n.owner_handle || n.owner_address}`);
        addResult({
          kind: 'nft',
          id: n.nft_id,
          title: n.name,
          subtitle: subParts.join(' · '),
          badge: lst ? `${lst.price} PUDIM` : n.listed ? 'À venda' : `Bloco #${n.minted_height}`,
          uri: n.uri,
          score: bestScore,
          height: n.minted_height,
          timestamp: null,
        });
      }
    }

    results.sort((a, b) => b.score - a.score || (b.height ?? 0) - (a.height ?? 0));
    const topResults = results.slice(0, 500);
    const counts = {
      all: topResults.length,
      block: 0,
      tx: 0,
      address: 0,
      handle: 0,
      nft: 0,
      collection: 0,
    };
    for (const r of topResults) counts[r.kind] += 1;

    return SearchResponseSchema.parse({
      query: rawQuery,
      results: topResults,
      counts,
    });
  });

  app.get('/api/media', async (req, reply) => {
    const rawUrl = ((req.query as { url?: string }).url ?? '').trim();
    if (!rawUrl || rawUrl.length > 300) return reply.status(400).send({ error: 'Invalid media url' });
    let upstream: Response;
    try {
      const range = typeof req.headers.range === 'string' ? req.headers.range : undefined;
      upstream = await fetchSafeExternalMedia(rawUrl, range);
    } catch (err) {
      return reply.status(400).send({ error: err instanceof Error ? err.message : 'Blocked media URL' });
    }
    if (!upstream.ok && upstream.status !== 206) {
      return reply.status(502).send({ error: 'Media host unavailable' });
    }
    const contentLength = Number(upstream.headers.get('content-length') ?? '0');
    if (contentLength > MAX_MEDIA_BYTES) return reply.status(413).send({ error: 'Media exceeds 200 MB limit' });
    const safeMime = isAllowedInlineMime(upstream.headers.get('content-type'));
    if (!safeMime) return reply.status(415).send({ error: 'Unsupported media type' });

    reply.header('content-type', safeMime);
    reply.header('x-content-type-options', 'nosniff');
    reply.header('content-disposition', 'inline');
    reply.header('cache-control', 'public, max-age=86400');
    const acceptRanges = upstream.headers.get('accept-ranges');
    const contentRange = upstream.headers.get('content-range');
    if (acceptRanges) reply.header('accept-ranges', acceptRanges);
    if (contentRange) reply.header('content-range', contentRange);
    if (contentLength > 0) reply.header('content-length', String(contentLength));
    reply.status(upstream.status);
    if (req.method === 'HEAD' || !upstream.body) {
      await upstream.body?.cancel().catch(() => {});
      return reply.send();
    }
    return reply.send(Readable.fromWeb(upstream.body as unknown as import('node:stream/web').ReadableStream));
  });

  app.get('/api/events', async (req, reply) => {
    reply.hijack();
    const res = reply.raw;
    if (!events.subscribe(res)) {
      res.writeHead(503, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: 'Too many active streams' }));
      return;
    }
    const origin = req.headers.origin;
    const allowedOrigins = env.CORS_ORIGIN.split(',').map((o) => o.trim()).filter(Boolean);
    const headers: Record<string, string> = {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-cache, no-transform',
      connection: 'keep-alive',
      'x-accel-buffering': 'no',
    };
    if (origin && allowedOrigins.includes(origin)) headers['access-control-allow-origin'] = origin;
    res.writeHead(200, headers);
    res.write(
      `data: ${JSON.stringify({ type: 'block', nodeHeight: indexer.getNodeHeight(), indexedHeight: indexer.getIndexedHeight() })}\n\n`,
    );
    req.raw.on('close', () => events.unsubscribe(res));
  });
}
