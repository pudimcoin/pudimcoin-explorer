import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import Database from 'better-sqlite3';
import { decodeAssetOpReturnHex, type BlockSummary, type ChartPoint } from '@pudimcoin-explorer/shared';
import type { ExplorerEventHub } from './events.js';
import type { PudimRpcClient, RpcBlock, RpcBlockTxVout } from './rpc.js';

const TARGET_BLOCK_SECONDS = 120;
const INDEXER_SCHEMA_VERSION = '2';

function pudimFloatToSats(value: number): bigint {
  return BigInt(Math.round(value * 100_000_000));
}

function extractAddress(vout: RpcBlockTxVout): string | null {
  if (vout.scriptPubKey.address) return vout.scriptPubKey.address;
  if (vout.scriptPubKey.addresses?.length === 1) return vout.scriptPubKey.addresses[0] ?? null;
  return null;
}

function difficultyToHashrate(difficulty: number): number {
  return Math.max(0, (difficulty * 4294967296) / TARGET_BLOCK_SECONDS);
}

interface BlockRow {
  height: number;
  hash: string;
  time: number;
  size: number;
  weight: number;
  tx_count: number;
  difficulty: number;
  total_volume_sats: string;
  total_fees_sats: string;
  miner_address: string | null;
}

interface AddressStatRow {
  address: string;
  balance_sats: string;
  received_sats: string;
  sent_sats: string;
  tx_count: number;
}

interface HistoryRow {
  txid: string;
  height: number;
  timestamp: number;
  amount_delta_sats: string;
  asset_label: string | null;
}

export interface NftHistoryRow {
  nft_id: string;
  txid: string;
  height: number;
  timestamp: number;
  opcode: number;
  label: string;
  from_address: string | null;
  to_address: string | null;
  price_sats: string | null;
  uri: string | null;
}

export class ExplorerIndexer {
  private readonly db: Database.Database;
  private timer: NodeJS.Timeout | null = null;
  private keepAliveTimer: NodeJS.Timeout | null = null;
  private syncing = false;
  private nodeHeight = 0;
  private indexedHeight = -1;
  private lastMempoolSig = '';

  constructor(
    sqlitePath: string,
    private readonly rpc: PudimRpcClient,
    private readonly intervalMs: number,
    private readonly events?: ExplorerEventHub,
  ) {
    mkdirSync(dirname(sqlitePath), { recursive: true });
    this.db = new Database(sqlitePath);
    this.db.pragma('journal_mode = WAL');
    this.db.pragma('synchronous = NORMAL');
    this.initSchema();
    const row = this.db.prepare('SELECT MAX(height) as h FROM blocks').get() as { h: number | null };
    this.indexedHeight = row.h ?? -1;
  }

  private initSchema(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS blocks (
        height INTEGER PRIMARY KEY,
        hash TEXT NOT NULL UNIQUE,
        time INTEGER NOT NULL,
        size INTEGER NOT NULL DEFAULT 0,
        weight INTEGER NOT NULL DEFAULT 0,
        tx_count INTEGER NOT NULL DEFAULT 0,
        difficulty REAL NOT NULL DEFAULT 0,
        total_volume_sats TEXT NOT NULL DEFAULT '0',
        total_fees_sats TEXT NOT NULL DEFAULT '0',
        miner_address TEXT
      );

      CREATE TABLE IF NOT EXISTS utxos (
        txid TEXT NOT NULL,
        vout INTEGER NOT NULL,
        address TEXT,
        value_sats TEXT NOT NULL,
        height INTEGER NOT NULL,
        spent_txid TEXT,
        spent_height INTEGER,
        PRIMARY KEY (txid, vout)
      );
      CREATE INDEX IF NOT EXISTS idx_utxos_height ON utxos(height);
      CREATE INDEX IF NOT EXISTS idx_utxos_spent_height ON utxos(spent_height) WHERE spent_height IS NOT NULL;

      CREATE TABLE IF NOT EXISTS tx_history (
        txid TEXT NOT NULL,
        address TEXT NOT NULL,
        height INTEGER NOT NULL,
        timestamp INTEGER NOT NULL,
        amount_delta_sats TEXT NOT NULL,
        asset_label TEXT,
        PRIMARY KEY (txid, address)
      );
      CREATE INDEX IF NOT EXISTS idx_history_addr_height ON tx_history(address, height DESC);
      CREATE INDEX IF NOT EXISTS idx_history_height ON tx_history(height);
      CREATE INDEX IF NOT EXISTS idx_history_txid ON tx_history(txid);

      CREATE TABLE IF NOT EXISTS address_stats (
        address TEXT PRIMARY KEY,
        balance_sats TEXT NOT NULL DEFAULT '0',
        received_sats TEXT NOT NULL DEFAULT '0',
        sent_sats TEXT NOT NULL DEFAULT '0',
        tx_count INTEGER NOT NULL DEFAULT 0
      );

      CREATE TABLE IF NOT EXISTS address_stats_undo (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        height INTEGER NOT NULL,
        address TEXT NOT NULL,
        prev_json TEXT
      );
      CREATE INDEX IF NOT EXISTS idx_addr_undo_height ON address_stats_undo(height);

      CREATE TABLE IF NOT EXISTS meta (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS nft_history (
        nft_id TEXT NOT NULL,
        txid TEXT NOT NULL,
        height INTEGER NOT NULL,
        timestamp INTEGER NOT NULL,
        opcode INTEGER NOT NULL,
        label TEXT NOT NULL,
        from_address TEXT,
        to_address TEXT,
        price_sats TEXT,
        uri TEXT,
        PRIMARY KEY (nft_id, txid)
      );
      CREATE INDEX IF NOT EXISTS idx_nft_history_nft_height ON nft_history(nft_id, height DESC);
      CREATE INDEX IF NOT EXISTS idx_nft_history_height ON nft_history(height);
    `);

    const schemaRow = this.db.prepare("SELECT value FROM meta WHERE key = 'indexer_schema_version'").get() as
      | { value: string }
      | undefined;
    if (schemaRow?.value !== INDEXER_SCHEMA_VERSION) {
      this.db.transaction(() => {
        this.db.exec(`
          DELETE FROM blocks;
          DELETE FROM utxos;
          DELETE FROM tx_history;
          DELETE FROM address_stats;
          DELETE FROM address_stats_undo;
          DELETE FROM nft_history;
          DELETE FROM meta;
        `);
        this.db
          .prepare("INSERT OR REPLACE INTO meta(key, value) VALUES ('indexer_schema_version', ?)")
          .run(INDEXER_SCHEMA_VERSION);
      })();
    }
  }

  start(): void {
    if (this.timer) return;
    void this.syncTick();
    this.timer = setInterval(() => void this.syncTick(), this.intervalMs);
    if (this.events) {
      this.keepAliveTimer = setInterval(() => this.events?.keepAlive(), 25_000);
    }
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    if (this.keepAliveTimer) clearInterval(this.keepAliveTimer);
    this.timer = null;
    this.keepAliveTimer = null;
    this.events?.closeAll();
    this.db.close();
  }

  getNodeHeight(): number {
    return this.nodeHeight;
  }

  getIndexedHeight(): number {
    return Math.max(0, this.indexedHeight);
  }

  private async syncTick(): Promise<void> {
    if (this.syncing) return;
    this.syncing = true;
    try {
      const tipHeight = await this.rpc.getBlockCount();
      const tipChanged = tipHeight !== this.nodeHeight;
      this.nodeHeight = tipHeight;

      while (this.indexedHeight >= 0) {
        const local = this.db.prepare('SELECT hash FROM blocks WHERE height = ?').get(this.indexedHeight) as
          | { hash: string }
          | undefined;
        if (!local) break;
        const remoteHash = await this.rpc.getBlockHash(this.indexedHeight);
        if (remoteHash === local.hash) break;
        this.rollbackBlock(this.indexedHeight);
        this.indexedHeight -= 1;
      }

      const maxBatch = 200;
      let processed = 0;
      while (this.indexedHeight < tipHeight && processed < maxBatch) {
        const nextHeight = this.indexedHeight + 1;
        const hash = await this.rpc.getBlockHash(nextHeight);
        const block = await this.rpc.getBlock(hash);
        this.indexBlock(block);
        this.indexedHeight = nextHeight;
        processed += 1;
      }

      if (this.events && (processed > 0 || tipChanged)) {
        this.events.broadcastBlock(this.nodeHeight, Math.max(0, this.indexedHeight));
      }

      if (this.events) {
        try {
          const mp = await this.rpc.getMempoolInfo();
          const count = mp.size ?? 0;
          const bytes = mp.bytes ?? 0;
          const sig = `${count}:${bytes}`;
          if (sig !== this.lastMempoolSig) {
            this.lastMempoolSig = sig;
            this.events.broadcastMempool(count, bytes);
          }
        } catch {
          // Ignore transient mempool poll errors.
        }
      }
    } catch (err) {
      console.error('[explorer-indexer] sync error:', err instanceof Error ? err.message : err);
    } finally {
      this.syncing = false;
    }
  }

  private rollbackBlock(height: number): void {
    const tx = this.db.transaction(() => {
      const undoRows = this.db
        .prepare('SELECT address, prev_json FROM address_stats_undo WHERE height = ? ORDER BY id DESC')
        .all(height) as Array<{ address: string; prev_json: string | null }>;
      for (const u of undoRows) {
        if (!u.prev_json) {
          this.db.prepare('DELETE FROM address_stats WHERE address = ?').run(u.address);
        } else {
          const prev = JSON.parse(u.prev_json) as AddressStatRow;
          this.db
            .prepare(
              'INSERT OR REPLACE INTO address_stats(address, balance_sats, received_sats, sent_sats, tx_count) VALUES (?, ?, ?, ?, ?)',
            )
            .run(prev.address, prev.balance_sats, prev.received_sats, prev.sent_sats, prev.tx_count);
        }
      }
      this.db.prepare('DELETE FROM address_stats_undo WHERE height = ?').run(height);
      this.db.prepare('UPDATE utxos SET spent_txid = NULL, spent_height = NULL WHERE spent_height = ?').run(height);
      this.db.prepare('DELETE FROM utxos WHERE height = ?').run(height);
      this.db.prepare('DELETE FROM tx_history WHERE height = ?').run(height);
      this.db.prepare('DELETE FROM nft_history WHERE height = ?').run(height);
      this.db.prepare('DELETE FROM blocks WHERE height = ?').run(height);
    });
    tx();
  }

  private indexBlock(block: RpcBlock): void {
    const insertBlock = this.db.prepare(`
      INSERT OR REPLACE INTO blocks(height, hash, time, size, weight, tx_count, difficulty, total_volume_sats, total_fees_sats, miner_address)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const findUtxo = this.db.prepare('SELECT address, value_sats FROM utxos WHERE txid = ? AND vout = ?');
    const markSpent = this.db.prepare('UPDATE utxos SET spent_txid = ?, spent_height = ? WHERE txid = ? AND vout = ?');
    const insertUtxo = this.db.prepare(`
      INSERT OR REPLACE INTO utxos(txid, vout, address, value_sats, height, spent_txid, spent_height)
      VALUES (?, ?, ?, ?, ?, NULL, NULL)
    `);
    const insertHistory = this.db.prepare(`
      INSERT OR REPLACE INTO tx_history(txid, address, height, timestamp, amount_delta_sats, asset_label)
      VALUES (?, ?, ?, ?, ?, ?)
    `);
    const insertNftHistory = this.db.prepare(`
      INSERT OR REPLACE INTO nft_history(nft_id, txid, height, timestamp, opcode, label, from_address, to_address, price_sats, uri)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const getLastNftOwner = this.db.prepare(
      'SELECT to_address FROM nft_history WHERE nft_id = ? ORDER BY height DESC, rowid DESC LIMIT 1',
    );
    const getAddrStat = this.db.prepare('SELECT * FROM address_stats WHERE address = ?');
    const upsertAddrStat = this.db.prepare(`
      INSERT OR REPLACE INTO address_stats(address, balance_sats, received_sats, sent_sats, tx_count)
      VALUES (?, ?, ?, ?, ?)
    `);
    const insertAddrUndo = this.db.prepare('INSERT INTO address_stats_undo(height, address, prev_json) VALUES (?, ?, ?)');
    const getMeta = this.db.prepare('SELECT value FROM meta WHERE key = ?');
    const setMeta = this.db.prepare('INSERT OR REPLACE INTO meta(key, value) VALUES (?, ?)');

    const apply = this.db.transaction(() => {
      let totalVolume = 0n;
      let totalFees = 0n;
      let minerAddress: string | null = null;
      let blockAssetTxCount = 0;
      const savedUndo = new Set<string>();

      const recordAddrUndo = (address: string) => {
        if (savedUndo.has(address)) return;
        savedUndo.add(address);
        const prev = getAddrStat.get(address) as AddressStatRow | undefined;
        insertAddrUndo.run(block.height, address, prev ? JSON.stringify(prev) : null);
      };

      for (const tx of block.tx) {
        const isCoinbase = tx.vin.length > 0 && Boolean(tx.vin[0]?.coinbase);
        let assetLabel: string | null = null;
        let decodedAsset: ReturnType<typeof decodeAssetOpReturnHex> = null;
        for (const o of tx.vout) {
          const decoded = decodeAssetOpReturnHex(o.scriptPubKey.hex);
          if (decoded) {
            decodedAsset = decoded;
            assetLabel = decoded.label;
            break;
          }
        }
        if (assetLabel) blockAssetTxCount += 1;

        if (decodedAsset) {
          const outAddr = (n: number): string | null => {
            const v = tx.vout.find((o) => o.n === n) ?? tx.vout[n];
            return v ? extractAddress(v) : null;
          };
          const prevOwner = (id: string): string | null => {
            const row = getLastNftOwner.get(id) as { to_address: string | null } | undefined;
            return row?.to_address ?? null;
          };
          const op = decodedAsset.opcode;
          if (op === 0x11) {
            insertNftHistory.run(
              tx.txid,
              tx.txid,
              block.height,
              block.time,
              op,
              decodedAsset.label,
              null,
              outAddr(1),
              null,
              decodedAsset.uri ?? null,
            );
          } else if (op === 0x12 && decodedAsset.nftId) {
            insertNftHistory.run(
              decodedAsset.nftId,
              tx.txid,
              block.height,
              block.time,
              op,
              decodedAsset.label,
              prevOwner(decodedAsset.nftId),
              outAddr(1),
              null,
              null,
            );
          } else if (op === 0x13 && decodedAsset.nftId) {
            insertNftHistory.run(
              decodedAsset.nftId,
              tx.txid,
              block.height,
              block.time,
              op,
              decodedAsset.label,
              prevOwner(decodedAsset.nftId),
              null,
              null,
              null,
            );
          } else if (op === 0x14 && decodedAsset.nftId) {
            const owner = outAddr(1);
            insertNftHistory.run(
              decodedAsset.nftId,
              tx.txid,
              block.height,
              block.time,
              op,
              decodedAsset.label,
              owner,
              owner,
              null,
              decodedAsset.uri ?? null,
            );
          } else if (op === 0x20 && decodedAsset.nftId) {
            const seller = outAddr(1);
            insertNftHistory.run(
              decodedAsset.nftId,
              tx.txid,
              block.height,
              block.time,
              op,
              decodedAsset.label,
              seller,
              seller,
              decodedAsset.priceSats ?? null,
              null,
            );
          } else if (op === 0x21 && decodedAsset.nftId) {
            const seller = outAddr(1);
            insertNftHistory.run(
              decodedAsset.nftId,
              tx.txid,
              block.height,
              block.time,
              op,
              decodedAsset.label,
              seller,
              seller,
              null,
              null,
            );
          } else if (op === 0x23 && decodedAsset.nftId) {
            const paymentOut = tx.vout.find((o) => o.n === 2) ?? tx.vout[2];
            const seller = paymentOut ? extractAddress(paymentOut) : prevOwner(decodedAsset.nftId);
            const paidSats = paymentOut ? pudimFloatToSats(paymentOut.value).toString() : null;
            insertNftHistory.run(
              decodedAsset.nftId,
              tx.txid,
              block.height,
              block.time,
              op,
              decodedAsset.label,
              seller,
              outAddr(1),
              paidSats,
              null,
            );
          } else if (op === 0x22 && decodedAsset.nftIds) {
            decodedAsset.nftIds.forEach((id, i) => {
              insertNftHistory.run(
                id,
                tx.txid,
                block.height,
                block.time,
                op,
                decodedAsset.label,
                prevOwner(id),
                outAddr(1 + i),
                null,
                null,
              );
            });
          }
        }

        const deltas = new Map<string, bigint>();
        const recvByAddr = new Map<string, bigint>();
        const sentByAddr = new Map<string, bigint>();
        let txInTotal = 0n;
        let txOutTotal = 0n;
        let allInputsFound = true;

        for (const vin of tx.vin) {
          if (vin.coinbase || !vin.txid || vin.vout === undefined) continue;
          const prev = findUtxo.get(vin.txid, vin.vout) as { address: string | null; value_sats: string } | undefined;
          if (prev) {
            markSpent.run(tx.txid, block.height, vin.txid, vin.vout);
            const val = BigInt(prev.value_sats);
            txInTotal += val;
            if (prev.address) {
              deltas.set(prev.address, (deltas.get(prev.address) ?? 0n) - val);
              sentByAddr.set(prev.address, (sentByAddr.get(prev.address) ?? 0n) + val);
            }
          } else {
            allInputsFound = false;
          }
        }

        for (const vout of tx.vout) {
          const addr = extractAddress(vout);
          const sats = pudimFloatToSats(vout.value);
          txOutTotal += sats;
          totalVolume += sats;
          if (isCoinbase && !minerAddress && addr) minerAddress = addr;
          insertUtxo.run(tx.txid, vout.n, addr, sats.toString(), block.height);
          if (addr) {
            deltas.set(addr, (deltas.get(addr) ?? 0n) + sats);
            recvByAddr.set(addr, (recvByAddr.get(addr) ?? 0n) + sats);
          }
        }

        if (!isCoinbase && allInputsFound && txInTotal >= txOutTotal) {
          totalFees += txInTotal - txOutTotal;
        }

        for (const [addr, delta] of deltas) {
          insertHistory.run(tx.txid, addr, block.height, block.time, delta.toString(), assetLabel);
          recordAddrUndo(addr);
          const cur = (getAddrStat.get(addr) as AddressStatRow | undefined) ?? {
            address: addr,
            balance_sats: '0',
            received_sats: '0',
            sent_sats: '0',
            tx_count: 0,
          };
          const nextBal = BigInt(cur.balance_sats) + delta;
          const nextRecv = BigInt(cur.received_sats) + (recvByAddr.get(addr) ?? 0n);
          const nextSent = BigInt(cur.sent_sats) + (sentByAddr.get(addr) ?? 0n);
          upsertAddrStat.run(
            addr,
            (nextBal > 0n ? nextBal : 0n).toString(),
            nextRecv.toString(),
            nextSent.toString(),
            cur.tx_count + 1,
          );
        }
      }

      insertBlock.run(
        block.height,
        block.hash,
        block.time,
        block.size,
        block.weight,
        block.tx.length,
        block.difficulty,
        totalVolume.toString(),
        totalFees.toString(),
        minerAddress,
      );

      if (blockAssetTxCount > 0) {
        const cur = Number((getMeta.get('asset_tx_count') as { value: string } | undefined)?.value ?? '0');
        setMeta.run('asset_tx_count', String(cur + blockAssetTxCount));
      }
    });
    apply();
  }

  getBlocksCount(): number {
    const row = this.db.prepare('SELECT COUNT(*) as total FROM blocks').get() as { total: number };
    return Number(row.total ?? 0);
  }

  getLatestBlocks(limit = 20, offset = 0): BlockSummary[] {
    const rows = this.db
      .prepare('SELECT * FROM blocks ORDER BY height DESC LIMIT ? OFFSET ?')
      .all(limit, offset) as BlockRow[];
    return rows.map((r) => ({
      height: r.height,
      hash: r.hash,
      time: r.time,
      size: r.size,
      weight: r.weight,
      txCount: r.tx_count,
      difficulty: r.difficulty,
      totalVolumeSats: r.total_volume_sats,
      totalFeesSats: r.total_fees_sats,
      minerAddress: r.miner_address,
    }));
  }

  getChartPoints(limit = 120): ChartPoint[] {
    const rows = this.db
      .prepare('SELECT height, time, difficulty FROM blocks ORDER BY height DESC LIMIT ?')
      .all(limit) as Array<{ height: number; time: number; difficulty: number }>;
    return rows.reverse().map((r) => ({
      height: r.height,
      timestamp: r.time,
      difficulty: r.difficulty,
      hashrate: difficultyToHashrate(r.difficulty),
    }));
  }

  getCirculatingSupplySats(): string {
    const row = this.db.prepare("SELECT COALESCE(SUM(CAST(balance_sats AS INTEGER)), 0) as total FROM address_stats").get() as {
      total: number | bigint;
    };
    return BigInt(row.total ?? 0).toString();
  }

  getAssetTxCount(): number {
    const row = this.db.prepare("SELECT value FROM meta WHERE key = 'asset_tx_count'").get() as { value: string } | undefined;
    return Number(row?.value ?? '0');
  }

  getRichListCount(): number {
    const row = this.db
      .prepare('SELECT COUNT(*) as total FROM address_stats WHERE CAST(balance_sats AS INTEGER) > 0')
      .get() as { total: number };
    return Number(row.total ?? 0);
  }

  getRichList(limit = 25, offset = 0): Array<{ rank: number; address: string; balanceSats: string }> {
    const rows = this.db
      .prepare(
        'SELECT address, balance_sats FROM address_stats WHERE CAST(balance_sats AS INTEGER) > 0 ORDER BY CAST(balance_sats AS INTEGER) DESC LIMIT ? OFFSET ?',
      )
      .all(limit, offset) as Array<{ address: string; balance_sats: string }>;
    return rows.map((r, i) => ({ rank: offset + i + 1, address: r.address, balanceSats: r.balance_sats }));
  }

  getAddressStats(address: string): (AddressStatRow & { rank: number | null }) | null {
    const row = this.db.prepare('SELECT * FROM address_stats WHERE address = ?').get(address) as AddressStatRow | undefined;
    if (!row) return null;
    const rankRow = this.db
      .prepare(
        'SELECT COUNT(*) + 1 as rank FROM address_stats WHERE CAST(balance_sats AS INTEGER) > CAST(? AS INTEGER)',
      )
      .get(row.balance_sats) as { rank: number };
    return { ...row, rank: BigInt(row.balance_sats) > 0n ? rankRow.rank : null };
  }

  getAddressHistoryCount(address: string): number {
    const row = this.db
      .prepare('SELECT COUNT(*) as total FROM tx_history WHERE address = ?')
      .get(address) as { total: number };
    return Number(row.total ?? 0);
  }

  getAddressHistory(address: string, limit = 25, offset = 0): HistoryRow[] {
    return this.db
      .prepare(
        'SELECT txid, height, timestamp, amount_delta_sats, asset_label FROM tx_history WHERE address = ? ORDER BY height DESC, rowid DESC LIMIT ? OFFSET ?',
      )
      .all(address, limit, offset) as HistoryRow[];
  }

  getNftHistoryCount(nftId: string): number {
    const row = this.db
      .prepare('SELECT COUNT(*) as total FROM nft_history WHERE nft_id = ?')
      .get(nftId.toLowerCase()) as { total: number };
    return Number(row.total ?? 0);
  }

  getNftHistory(nftId: string, limit = 25, offset = 0): NftHistoryRow[] {
    return this.db
      .prepare('SELECT * FROM nft_history WHERE nft_id = ? ORDER BY height DESC, rowid DESC LIMIT ? OFFSET ?')
      .all(nftId.toLowerCase(), limit, offset) as NftHistoryRow[];
  }

  getTxBlockInfo(txid: string): { height: number; hash: string } | null {
    const row = this.db
      .prepare('SELECT b.height, b.hash FROM tx_history h JOIN blocks b ON b.height = h.height WHERE h.txid = ? LIMIT 1')
      .get(txid) as { height: number; hash: string } | undefined;
    return row ?? null;
  }

  getBlockSummaryByHash(hash: string): BlockRow | null {
    const row = this.db.prepare('SELECT * FROM blocks WHERE hash = ?').get(hash) as BlockRow | undefined;
    return row ?? null;
  }

  getUtxoInfo(txid: string, vout: number): { address: string | null; value_sats: string } | null {
    const row = this.db.prepare('SELECT address, value_sats FROM utxos WHERE txid = ? AND vout = ?').get(txid, vout) as
      | { address: string | null; value_sats: string }
      | undefined;
    return row ?? null;
  }

  searchBlocks(query: string, limit = 15): BlockRow[] {
    const clean = query.replace(/^#/, '').trim().toLowerCase();
    if (!clean) return [];
    if (/^\d+$/.test(clean)) {
      return this.db
        .prepare(
          'SELECT * FROM blocks WHERE CAST(height AS TEXT) LIKE ? ORDER BY CASE WHEN CAST(height AS TEXT) = ? THEN 0 ELSE 1 END, height DESC LIMIT ?',
        )
        .all(`${clean}%`, clean, limit) as BlockRow[];
    }
    if (/^[0-9a-f]{4,64}$/.test(clean)) {
      return this.db
        .prepare('SELECT * FROM blocks WHERE hash LIKE ? ORDER BY height DESC LIMIT ?')
        .all(`${clean}%`, limit) as BlockRow[];
    }
    return [];
  }

  searchTxs(
    query: string,
    limit = 15,
  ): Array<{ txid: string; height: number; timestamp: number; asset_label: string | null }> {
    const clean = query.trim().toLowerCase();
    if (!clean) return [];
    if (/^[0-9a-f]{4,64}$/.test(clean)) {
      return this.db
        .prepare(
          'SELECT txid, MAX(height) as height, MAX(timestamp) as timestamp, MAX(asset_label) as asset_label FROM tx_history WHERE txid LIKE ? GROUP BY txid ORDER BY height DESC LIMIT ?',
        )
        .all(`${clean}%`, limit) as Array<{
        txid: string;
        height: number;
        timestamp: number;
        asset_label: string | null;
      }>;
    }
    if (clean.length >= 3) {
      return this.db
        .prepare(
          'SELECT txid, MAX(height) as height, MAX(timestamp) as timestamp, MAX(asset_label) as asset_label FROM tx_history WHERE asset_label IS NOT NULL AND LOWER(asset_label) LIKE ? GROUP BY txid ORDER BY height DESC LIMIT ?',
        )
        .all(`%${clean}%`, limit) as Array<{
        txid: string;
        height: number;
        timestamp: number;
        asset_label: string | null;
      }>;
    }
    return [];
  }

  searchAddresses(query: string, limit = 15): AddressStatRow[] {
    const clean = query.trim();
    if (clean.length < 4 || /\s/.test(clean)) return [];
    return this.db
      .prepare(
        'SELECT * FROM address_stats WHERE LOWER(address) LIKE ? ORDER BY CAST(balance_sats AS INTEGER) DESC LIMIT ?',
      )
      .all(`%${clean.toLowerCase()}%`, limit) as AddressStatRow[];
  }

  getAssetTxs(
    limit = 300,
  ): Array<{ txid: string; height: number; timestamp: number; asset_label: string }> {
    return this.db
      .prepare(
        'SELECT txid, MAX(height) as height, MAX(timestamp) as timestamp, MAX(asset_label) as asset_label FROM tx_history WHERE asset_label IS NOT NULL GROUP BY txid ORDER BY height DESC LIMIT ?',
      )
      .all(limit) as Array<{ txid: string; height: number; timestamp: number; asset_label: string }>;
  }
}
