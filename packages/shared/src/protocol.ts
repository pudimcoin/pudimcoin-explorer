export const COIN_SATS = 100_000_000n;
export const MAX_MONEY_SATS = 11_511_900n * COIN_SATS;
export const ASSET_MAGIC = new Uint8Array([0x50, 0x44, 0x4d, 0x00]);
export const ASSET_UTXO_VALUE = 10_000n;

export const ASSET_OPCODES = {
  NONE: 0x00,
  HANDLE_REGISTER: 0x01,
  HANDLE_TRANSFER: 0x02,
  HANDLE_BURN: 0x03,
  HANDLE_ACCEPT: 0x04,
  HANDLE_REJECT: 0x05,
  HANDLE_CANCEL: 0x06,
  COLLECTION_CREATE: 0x10,
  NFT_MINT: 0x11,
  NFT_TRANSFER: 0x12,
  NFT_BURN: 0x13,
  NFT_UPDATE_URI: 0x14,
  MARKET_LIST: 0x20,
  MARKET_CANCEL: 0x21,
  ASSET_TRADE: 0x22,
  MARKET_BUY: 0x23,
  PROFILE_SET_BIO: 0x30,
} as const;

function hexToBytes(hex: string): Uint8Array | null {
  if (hex.length % 2 !== 0 || !/^[0-9a-fA-F]*$/.test(hex)) return null;
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i += 1) {
    out[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function bytesToHex(bytes: Uint8Array): string {
  let out = '';
  for (const b of bytes) out += b.toString(16).padStart(2, '0');
  return out;
}

function uint256LEToHex(le: Uint8Array): string {
  return bytesToHex(new Uint8Array(le).reverse());
}

function readString8(data: Uint8Array, pos: number): { value: string; next: number } | null {
  const len = data[pos];
  if (len === undefined || pos + 1 + len > data.length) return null;
  return { value: new TextDecoder().decode(data.subarray(pos + 1, pos + 1 + len)), next: pos + 1 + len };
}

function readUint64LE(data: Uint8Array, pos: number): { value: bigint; next: number } | null {
  if (pos + 8 > data.length) return null;
  let value = 0n;
  for (let i = 7; i >= 0; i -= 1) {
    value = (value << 8n) | BigInt(data[pos + i] ?? 0);
  }
  return { value, next: pos + 8 };
}

function extractAssetPayloadData(scriptPubKeyHex: string): Uint8Array | null {
  const bytes = hexToBytes(scriptPubKeyHex);
  if (!bytes || bytes.length < 8 || bytes[0] !== 0x6a) return null;
  let offset = 1;
  const pushOp = bytes[offset++];
  if (pushOp === undefined) return null;
  let dataLen = 0;
  if (pushOp <= 75) {
    dataLen = pushOp;
  } else if (pushOp === 0x4c) {
    dataLen = bytes[offset++] ?? 0;
  } else if (pushOp === 0x4d) {
    dataLen = (bytes[offset++] ?? 0) | ((bytes[offset++] ?? 0) << 8);
  } else {
    return null;
  }
  if (offset + dataLen > bytes.length || dataLen < 6) return null;
  const data = bytes.subarray(offset, offset + dataLen);
  if (
    data[0] !== ASSET_MAGIC[0] ||
    data[1] !== ASSET_MAGIC[1] ||
    data[2] !== ASSET_MAGIC[2] ||
    data[3] !== ASSET_MAGIC[3]
  ) {
    return null;
  }
  return data;
}

export interface DecodedAssetDetails {
  opcode: number;
  label: string;
  handle?: string;
  name?: string;
  description?: string;
  uri?: string;
  collectionId?: string;
  nftId?: string;
  nftIds?: string[];
  priceSats?: string;
  restricted?: boolean;
  bio?: string;
}

export function decodeAssetOpReturnHex(scriptPubKeyHex: string): DecodedAssetDetails | null {
  const data = extractAssetPayloadData(scriptPubKeyHex);
  if (!data) return null;
  const opcode = data[5] ?? 0;

  if (
    opcode === ASSET_OPCODES.HANDLE_REGISTER ||
    opcode === ASSET_OPCODES.HANDLE_TRANSFER ||
    opcode === ASSET_OPCODES.HANDLE_BURN ||
    opcode === ASSET_OPCODES.HANDLE_ACCEPT ||
    opcode === ASSET_OPCODES.HANDLE_REJECT ||
    opcode === ASSET_OPCODES.HANDLE_CANCEL
  ) {
    const h = readString8(data, 6);
    if (!h) return null;
    const labels: Record<number, string> = {
      [ASSET_OPCODES.HANDLE_REGISTER]: 'Handle registrado',
      [ASSET_OPCODES.HANDLE_TRANSFER]: 'Transferência de handle proposta',
      [ASSET_OPCODES.HANDLE_BURN]: 'Handle queimado',
      [ASSET_OPCODES.HANDLE_ACCEPT]: 'Transferência de handle aceita',
      [ASSET_OPCODES.HANDLE_REJECT]: 'Transferência de handle recusada',
      [ASSET_OPCODES.HANDLE_CANCEL]: 'Transferência de handle cancelada',
    };
    return { opcode, label: labels[opcode] ?? 'Ação de handle', handle: `@${h.value}` };
  }

  if (opcode === ASSET_OPCODES.COLLECTION_CREATE) {
    const name = readString8(data, 6);
    const desc = name ? readString8(data, name.next) : null;
    return { opcode, label: 'Coleção criada', name: name?.value, description: desc?.value };
  }

  if (opcode === ASSET_OPCODES.NFT_MINT) {
    const hasCol = data[6] === 1;
    const collectionId = hasCol && data.length >= 39 ? uint256LEToHex(data.subarray(7, 39)) : undefined;
    const pos = hasCol ? 7 + 32 : 7;
    const name = readString8(data, pos);
    const desc = name ? readString8(data, name.next) : null;
    const uri = desc ? readString8(data, desc.next) : null;
    return {
      opcode,
      label: 'NFT criado',
      collectionId,
      name: name?.value,
      description: desc?.value,
      uri: uri?.value,
    };
  }

  if (opcode === ASSET_OPCODES.NFT_TRANSFER || opcode === ASSET_OPCODES.NFT_BURN) {
    if (data.length < 38) return null;
    return {
      opcode,
      label: opcode === ASSET_OPCODES.NFT_TRANSFER ? 'NFT transferido' : 'NFT queimado',
      nftId: uint256LEToHex(data.subarray(6, 38)),
    };
  }

  if (opcode === ASSET_OPCODES.NFT_UPDATE_URI) {
    if (data.length < 39) return null;
    const nftId = uint256LEToHex(data.subarray(6, 38));
    const uri = readString8(data, 38);
    return { opcode, label: 'Link de NFT atualizado', nftId, uri: uri?.value };
  }

  if (opcode === ASSET_OPCODES.MARKET_LIST) {
    if (data.length < 47) return null;
    const nftId = uint256LEToHex(data.subarray(6, 38));
    const price = readUint64LE(data, 38);
    const buyerCount = price ? (data[price.next] ?? 0) : 0;
    return {
      opcode,
      label: 'NFT anunciado no Marketplace',
      nftId,
      priceSats: price?.value.toString(),
      restricted: buyerCount > 0,
    };
  }

  if (opcode === ASSET_OPCODES.MARKET_CANCEL || opcode === ASSET_OPCODES.MARKET_BUY) {
    if (data.length < 38) return null;
    return {
      opcode,
      label: opcode === ASSET_OPCODES.MARKET_BUY ? 'NFT comprado no Marketplace' : 'Anúncio de NFT cancelado',
      nftId: uint256LEToHex(data.subarray(6, 38)),
    };
  }

  if (opcode === ASSET_OPCODES.ASSET_TRADE) {
    if (data.length < 7) return null;
    const cnt = data[6] ?? 0;
    if (cnt === 0 || cnt > 10) return null;
    let pos = 7;
    const nftIds: string[] = [];
    for (let i = 0; i < cnt; i += 1) {
      if (pos + 32 > data.length) return null;
      nftIds.push(uint256LEToHex(data.subarray(pos, pos + 32)));
      pos += 32;
    }
    return { opcode, label: 'Troca atômica de NFTs', nftIds };
  }

  if (opcode === ASSET_OPCODES.PROFILE_SET_BIO) {
    const bio = readString8(data, 6);
    if (!bio) return null;
    return { opcode, label: 'Bio do perfil atualizada', bio: bio.value };
  }

  return { opcode, label: 'Ação de ativo' };
}
