import { z } from 'zod';

export const NetworkIdSchema = z.enum(['mainnet', 'testnet', 'regtest']);
export const HexHashSchema = z.string().regex(/^[0-9a-fA-F]{64}$/);

export const StatsResponseSchema = z.object({
  network: NetworkIdSchema,
  nodeHeight: z.number().int().nonnegative(),
  indexedHeight: z.number().int().nonnegative(),
  synced: z.boolean(),
  difficulty: z.number().nonnegative(),
  networkHashrate: z.number().nonnegative(),
  mempoolTxCount: z.number().int().nonnegative(),
  mempoolBytes: z.number().int().nonnegative(),
  supplySats: z.string().regex(/^\d+$/),
  maxSupplySats: z.string().regex(/^\d+$/),
  peerCount: z.number().int().nonnegative(),
  handleCount: z.number().int().nonnegative(),
  nftCount: z.number().int().nonnegative(),
  listingCount: z.number().int().nonnegative(),
  assetTxCount: z.number().int().nonnegative(),
  version: z.string(),
});

export const ChartPointSchema = z.object({
  height: z.number().int().nonnegative(),
  timestamp: z.number().int().nonnegative(),
  difficulty: z.number().nonnegative(),
  hashrate: z.number().nonnegative(),
});

export const ChartsResponseSchema = z.object({
  points: z.array(ChartPointSchema),
});

export const BlockSummarySchema = z.object({
  height: z.number().int().nonnegative(),
  hash: HexHashSchema,
  time: z.number().int().nonnegative(),
  size: z.number().int().nonnegative(),
  weight: z.number().int().nonnegative(),
  txCount: z.number().int().nonnegative(),
  difficulty: z.number().nonnegative(),
  totalVolumeSats: z.string().regex(/^\d+$/),
  totalFeesSats: z.string().regex(/^\d+$/),
  minerAddress: z.string().nullable(),
});

export const BlocksListResponseSchema = z.object({
  blocks: z.array(BlockSummarySchema),
  totalHeight: z.number().int().nonnegative(),
  total: z.number().int().nonnegative(),
  limit: z.number().int().positive(),
  offset: z.number().int().nonnegative(),
});

export const TxIoSchema = z.object({
  index: z.number().int().nonnegative(),
  address: z.string().nullable(),
  handle: z.string().nullable(),
  valueSats: z.string().regex(/^\d+$/),
  scriptType: z.string(),
  txid: HexHashSchema.nullable().optional(),
  vout: z.number().int().nonnegative().nullable().optional(),
  coinbase: z.boolean().optional(),
  isOpReturn: z.boolean().optional(),
});

export const TxAssetInfoSchema = z.object({
  opcode: z.number().int().nonnegative(),
  label: z.string(),
  handle: z.string().nullable(),
  bio: z.string().nullable(),
  collectionId: z.string().nullable().optional(),
  collectionName: z.string().nullable(),
  priceSats: z.string().regex(/^\d+$/).nullable(),
  restricted: z.boolean(),
  uri: z.string().nullable(),
  nfts: z.array(
    z.object({
      nftId: HexHashSchema,
      name: z.string(),
      uri: z.string(),
      toAddress: z.string().nullable(),
    }),
  ),
});

export const TxDetailSchema = z.object({
  txid: HexHashSchema,
  blockHeight: z.number().int().nonnegative().nullable(),
  blockHash: HexHashSchema.nullable(),
  confirmations: z.number().int().nonnegative(),
  timestamp: z.number().int().nonnegative().nullable(),
  size: z.number().int().nonnegative(),
  vsize: z.number().int().nonnegative(),
  weight: z.number().int().nonnegative(),
  version: z.number().int(),
  isCoinbase: z.boolean(),
  feeSats: z.string().regex(/^\d+$/).nullable(),
  totalInputSats: z.string().regex(/^\d+$/),
  totalOutputSats: z.string().regex(/^\d+$/),
  inputs: z.array(TxIoSchema),
  outputs: z.array(TxIoSchema),
  asset: TxAssetInfoSchema.nullable(),
});

export const BlockDetailSchema = z.object({
  height: z.number().int().nonnegative(),
  hash: HexHashSchema,
  prevHash: HexHashSchema.nullable(),
  nextHash: HexHashSchema.nullable(),
  merkleRoot: HexHashSchema,
  time: z.number().int().nonnegative(),
  size: z.number().int().nonnegative(),
  weight: z.number().int().nonnegative(),
  bits: z.string(),
  nonce: z.number().int().nonnegative(),
  version: z.number().int(),
  difficulty: z.number().nonnegative(),
  txCount: z.number().int().nonnegative(),
  totalVolumeSats: z.string().regex(/^\d+$/),
  totalFeesSats: z.string().regex(/^\d+$/),
  confirmations: z.number().int().nonnegative(),
  txs: z.array(
    z.object({
      txid: HexHashSchema,
      isCoinbase: z.boolean(),
      inputCount: z.number().int().nonnegative(),
      outputCount: z.number().int().nonnegative(),
      totalOutputSats: z.string().regex(/^\d+$/),
      assetLabel: z.string().nullable(),
    }),
  ),
});

export const AddressHistoryItemSchema = z.object({
  txid: HexHashSchema,
  height: z.number().int().nonnegative().nullable(),
  timestamp: z.number().int().nonnegative().nullable(),
  confirmations: z.number().int().nonnegative(),
  amountDeltaSats: z.string().regex(/^-?\d+$/),
  assetLabel: z.string().nullable(),
});

export const NftPublicSchema = z.object({
  nftId: HexHashSchema,
  collectionId: z.string(),
  collectionName: z.string().nullable().optional(),
  name: z.string(),
  description: z.string(),
  uri: z.string(),
  contentHash: z.string(),
  ownerAddress: z.string(),
  ownerHandle: z.string().nullable(),
  creatorAddress: z.string(),
  creatorHandle: z.string().nullable(),
  listed: z.boolean(),
  listPriceSats: z.string().regex(/^\d+$/).nullable(),
  restricted: z.boolean(),
  mintedHeight: z.number().int().nonnegative(),
  updatedHeight: z.number().int().nonnegative(),
});

export const CollectionPublicSchema = z.object({
  collectionId: HexHashSchema,
  name: z.string(),
  description: z.string(),
  creatorAddress: z.string(),
  creatorHandle: z.string().nullable(),
  maxSupply: z.number().int().nonnegative(),
  mintedCount: z.number().int().nonnegative(),
  txid: HexHashSchema,
  createdHeight: z.number().int().nonnegative(),
  active: z.boolean(),
  listedCount: z.number().int().nonnegative(),
  floorPriceSats: z.string().regex(/^\d+$/).nullable(),
  previewUris: z.array(z.string()),
});

export const CollectionsResponseSchema = z.object({
  collections: z.array(CollectionPublicSchema),
  total: z.number().int().nonnegative(),
  limit: z.number().int().positive(),
  offset: z.number().int().nonnegative(),
});

export const NftHistoryItemSchema = z.object({
  txid: HexHashSchema,
  height: z.number().int().nonnegative(),
  timestamp: z.number().int().nonnegative(),
  confirmations: z.number().int().nonnegative(),
  opcode: z.number().int().nonnegative(),
  label: z.string(),
  fromAddress: z.string().nullable(),
  fromHandle: z.string().nullable(),
  toAddress: z.string().nullable(),
  toHandle: z.string().nullable(),
  priceSats: z.string().regex(/^\d+$/).nullable(),
  uri: z.string().nullable(),
});

export const NftDetailSchema = NftPublicSchema.extend({
  active: z.boolean(),
  txid: z.string(),
  vout: z.number().int().nonnegative(),
  sellerAddress: z.string().nullable(),
  sellerHandle: z.string().nullable(),
  listedHeight: z.number().int().nonnegative().nullable(),
  allowedBuyers: z.array(
    z.object({
      address: z.string(),
      handle: z.string().nullable(),
    }),
  ),
  collection: z
    .object({
      collectionId: HexHashSchema,
      name: z.string(),
      description: z.string(),
      maxSupply: z.number().int().nonnegative(),
      mintedCount: z.number().int().nonnegative(),
    })
    .nullable(),
  history: z.array(NftHistoryItemSchema),
  historyTotal: z.number().int().nonnegative(),
  historyLimit: z.number().int().positive(),
  historyOffset: z.number().int().nonnegative(),
});

export const CollectionDetailSchema = z.object({
  collection: CollectionPublicSchema,
  nfts: z.array(NftPublicSchema),
  nftsTotal: z.number().int().nonnegative(),
  limit: z.number().int().positive(),
  offset: z.number().int().nonnegative(),
});

export const AddressDetailSchema = z.object({
  address: z.string(),
  handle: z.string().nullable(),
  bio: z.string(),
  bioUpdatedHeight: z.number().int().nonnegative(),
  balanceSats: z.string().regex(/^\d+$/),
  receivedSats: z.string().regex(/^\d+$/),
  sentSats: z.string().regex(/^\d+$/),
  txCount: z.number().int().nonnegative(),
  rank: z.number().int().positive().nullable(),
  history: z.array(AddressHistoryItemSchema),
  historyTotal: z.number().int().nonnegative(),
  historyLimit: z.number().int().positive(),
  historyOffset: z.number().int().nonnegative(),
  nfts: z.array(NftPublicSchema),
});

export const RichListItemSchema = z.object({
  rank: z.number().int().positive(),
  address: z.string(),
  handle: z.string().nullable(),
  balanceSats: z.string().regex(/^\d+$/),
  sharePct: z.number().nonnegative(),
});

export const RichListResponseSchema = z.object({
  supplySats: z.string().regex(/^\d+$/),
  items: z.array(RichListItemSchema),
  total: z.number().int().nonnegative(),
  limit: z.number().int().positive(),
  offset: z.number().int().nonnegative(),
});

export const HandleListItemSchema = z.object({
  handle: z.string(),
  name: z.string(),
  address: z.string(),
  registeredHeight: z.number().int().nonnegative(),
  txid: HexHashSchema,
});

export const HandlesResponseSchema = z.object({
  handles: z.array(HandleListItemSchema),
  total: z.number().int().nonnegative(),
  limit: z.number().int().positive(),
  offset: z.number().int().nonnegative(),
});

export const NftsResponseSchema = z.object({
  nfts: z.array(NftPublicSchema),
  total: z.number().int().nonnegative(),
  limit: z.number().int().positive(),
  offset: z.number().int().nonnegative(),
});

export const MempoolItemSchema = z.object({
  txid: HexHashSchema,
  vsize: z.number().int().nonnegative(),
  feeSats: z.string().regex(/^\d+$/),
  time: z.number().int().nonnegative(),
  assetLabel: z.string().nullable(),
});

export const MempoolResponseSchema = z.object({
  count: z.number().int().nonnegative(),
  bytes: z.number().int().nonnegative(),
  items: z.array(MempoolItemSchema),
  limit: z.number().int().positive(),
  offset: z.number().int().nonnegative(),
});

export const PeerItemSchema = z.object({
  addr: z.string(),
  subver: z.string(),
  inbound: z.boolean(),
  syncedBlocks: z.number().int(),
  pingMs: z.number().nonnegative().nullable(),
});

export const PeersResponseSchema = z.object({
  peers: z.array(PeerItemSchema),
});

export const SearchResultKindSchema = z.enum(['block', 'tx', 'address', 'handle', 'nft', 'collection']);

export const SearchResultItemSchema = z.object({
  kind: SearchResultKindSchema,
  id: z.string(),
  title: z.string(),
  subtitle: z.string(),
  badge: z.string().nullable(),
  uri: z.string().nullable(),
  score: z.number(),
  height: z.number().int().nonnegative().nullable(),
  timestamp: z.number().int().nonnegative().nullable(),
});

export const SearchResponseSchema = z.object({
  query: z.string(),
  results: z.array(SearchResultItemSchema),
  counts: z.object({
    all: z.number().int().nonnegative(),
    block: z.number().int().nonnegative(),
    tx: z.number().int().nonnegative(),
    address: z.number().int().nonnegative(),
    handle: z.number().int().nonnegative(),
    nft: z.number().int().nonnegative(),
    collection: z.number().int().nonnegative(),
  }),
});

export type StatsResponse = z.infer<typeof StatsResponseSchema>;
export type ChartPoint = z.infer<typeof ChartPointSchema>;
export type ChartsResponse = z.infer<typeof ChartsResponseSchema>;
export type BlockSummary = z.infer<typeof BlockSummarySchema>;
export type BlocksListResponse = z.infer<typeof BlocksListResponseSchema>;
export type BlockDetail = z.infer<typeof BlockDetailSchema>;
export type TxDetail = z.infer<typeof TxDetailSchema>;
export type AddressDetail = z.infer<typeof AddressDetailSchema>;
export type NftPublic = z.infer<typeof NftPublicSchema>;
export type CollectionPublic = z.infer<typeof CollectionPublicSchema>;
export type CollectionsResponse = z.infer<typeof CollectionsResponseSchema>;
export type NftHistoryItem = z.infer<typeof NftHistoryItemSchema>;
export type NftDetail = z.infer<typeof NftDetailSchema>;
export type CollectionDetail = z.infer<typeof CollectionDetailSchema>;
export type RichListResponse = z.infer<typeof RichListResponseSchema>;
export type HandlesResponse = z.infer<typeof HandlesResponseSchema>;
export type NftsResponse = z.infer<typeof NftsResponseSchema>;
export type MempoolResponse = z.infer<typeof MempoolResponseSchema>;
export type PeersResponse = z.infer<typeof PeersResponseSchema>;
export type SearchResultKind = z.infer<typeof SearchResultKindSchema>;
export type SearchResultItem = z.infer<typeof SearchResultItemSchema>;
export type SearchResponse = z.infer<typeof SearchResponseSchema>;
