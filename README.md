# Pudimcoin Explorer

Block explorer leve e em tempo real para a rede **Pudimcoin**, combinando o visual enxuto do `ltc-rpc-explorer` com gráficos de hashrate e dificuldade inspirados no `eIquidus` e suporte nativo aos recursos `PDM\0` (`@handle`, NFTs, Marketplace, Trocas `ASSET_TRADE` e bio on-chain).

## Subir com Docker (1 comando)

```bash
cp .env.example .env
# Edite PUDIM_NETWORK, PUDIM_RPC_URL, PUDIM_RPC_USER e PUDIM_RPC_PASS
docker compose up -d --build
```

Por padrão a interface fica disponível em `http://localhost:8095`.

## Recursos

- Busca única por altura/hash de bloco, TXID, endereço ou `@handle`
- Resumo da rede, **Network Hashrate** e **Network Difficulty** com gráficos interativos
- Blocos em tempo real via SSE (`GET /api/events`)
- Página de transação estilo **Entradas → Saídas** com decodificação de ações `PDM\0`
- Página de endereço / `@handle` com saldo, bio on-chain, histórico e grade de NFTs
- **Rich List (Top 100)**, diretório de `@handles`, galeria de **NFTs / Marketplace**, **Mempool** e **Peers**
- Proxy de mídia anti-SSRF com fallback de gateways IPFS (`/api/media`)
