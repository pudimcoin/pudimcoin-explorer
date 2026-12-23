import { Readable } from 'node:stream';
import type { FastifyInstance } from 'fastify';
import {
  AddressDetailSchema,
  BlockDetailSchema,
  BlocksListResponseSchema,
  ChartsResponseSchema,
  decodeAssetOpReturnHex,
  HandlesResponseSchema,
  MAX_MONEY_SATS,
  MempoolResponseSchema,
  NftsResponseSchema,
  PeersResponseSchema,
  RichListResponseSchema,
  SearchResponseSchema,
  StatsResponseSchema,
  TxDetailSchema,
} from '@pudimcoin-explorer/shared';
import type { AppEnv } from './env.js';
import type { ExplorerEventHub } from './events.js';
import type { ExplorerIndexer } from './indexer.js';
import { fetchSafeExternalMedia, isAllowedInlineMime, MAX_MEDIA_BYTES } from './media.js';
import type { PudimRpcClient, RpcBlockTxVout } from './rpc.js';

function pudimToSats(value: number): bigint {
  return BigInt(Math.round(value * 100_000_000));
}

function voutAddress(vout: RpcBlockTxVout): string | null {
  if (vout.scriptPubKey.address) return vout.scriptPubKey.address;
  if (vout.scriptPubKey.addresses?.length === 1) return vout.scriptPubKey.addresses[0] ?? null;
  return null;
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
    const q = req.query as { limit?: string; offset?: string };
    const limit = Math.min(Math.max(Number.parseInt(q.limit ?? '20', 10) || 20, 1), 100);
    const offset = Math.max(Number.parseInt(q.offset ?? '0', 10) || 0, 0);
    return BlocksListResponseSchema.parse({
      blocks: indexer.getLatestBlocks(limit, offset),
      totalHeight: indexer.getIndexedHeight(),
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

    const [profile, allNfts, listings] = await Promise.all([
      rpc.getProfile(address),
      rpc.listNfts(1000, 0),
      rpc.listListings(1000, 0),
    ]);
    const listingMap = new Map(listings.map((l) => [l.nft_id.toLowerCase(), l]));
    const stats = indexer.getAddressStats(address);
    const tip = Math.max(indexer.getNodeHeight(), indexer.getIndexedHeight(), 0);
    const history = indexer.getAddressHistory(address, 50).map((h) => ({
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
      nfts,
    });
  });

  app.get('/api/richlist', async () => {
    const [rows, handles] = await Promise.all([indexer.getRichList(100), rpc.listHandles(1000, 0)]);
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
    return RichListResponseSchema.parse({ supplySats: supply.toString(), items });
  });

  app.get('/api/handles', async () => {
    const handles = await rpc.listHandles(500, 0);
    return HandlesResponseSchema.parse({
      handles: handles
        .filter((h) => h.active)
        .map((h) => ({
          handle: h.handle,
          name: h.name,
          address: h.address,
          registeredHeight: h.registered_height,
          txid: h.txid,
        })),
    });
  });

  app.get('/api/nfts', async (req) => {
    const onlyListed = (req.query as { listed?: string }).listed === 'true';
    const [allNfts, listings] = await Promise.all([rpc.listNfts(1000, 0), rpc.listListings(1000, 0)]);
    const listingMap = new Map(listings.map((l) => [l.nft_id.toLowerCase(), l]));
    const nfts = allNfts
      .filter((n) => n.active && (!onlyListed || n.listed))
      .map((n) => {
        const lst = listingMap.get(n.nft_id.toLowerCase());
        return {
          nftId: n.nft_id,
          collectionId: n.collection_id ?? '',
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
    return NftsResponseSchema.parse({ nfts });
  });

  app.get('/api/mempool', async () => {
    const [info, verbose] = await Promise.all([rpc.getMempoolInfo(), rpc.getRawMempoolVerbose()]);
    const entries = Object.entries(verbose).slice(0, 50);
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
      count: info.size ?? items.length,
      bytes: info.bytes ?? 0,
      items,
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
    const q = ((req.query as { q?: string }).q ?? '').trim();
    if (!q) return SearchResponseSchema.parse({ type: 'not_found', target: null });
    if (/^\d+$/.test(q)) {
      try {
        await rpc.getBlockHash(Number.parseInt(q, 10));
        return SearchResponseSchema.parse({ type: 'block', target: q });
      } catch {
        return SearchResponseSchema.parse({ type: 'not_found', target: null });
      }
    }
    if (q.startsWith('@')) {
      const h = await rpc.getHandle(q.slice(1).toLowerCase());
      if (h?.active) return SearchResponseSchema.parse({ type: 'address', target: h.handle });
      return SearchResponseSchema.parse({ type: 'not_found', target: null });
    }
    if (/^[0-9a-fA-F]{64}$/.test(q)) {
      try {
        await rpc.getBlock(q);
        return SearchResponseSchema.parse({ type: 'block', target: q.toLowerCase() });
      } catch {
        const blockInfo = indexer.getTxBlockInfo(q.toLowerCase());
        try {
          await rpc.getRawTransaction(q.toLowerCase(), blockInfo?.hash);
          return SearchResponseSchema.parse({ type: 'tx', target: q.toLowerCase() });
        } catch {
          return SearchResponseSchema.parse({ type: 'not_found', target: null });
        }
      }
    }
    const valid = await rpc.validateAddress(q).catch(() => false);
    if (valid) return SearchResponseSchema.parse({ type: 'address', target: q });
    const h = await rpc.getHandle(q.toLowerCase());
    if (h?.active) return SearchResponseSchema.parse({ type: 'address', target: h.handle });
    return SearchResponseSchema.parse({ type: 'not_found', target: null });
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
