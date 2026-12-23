import { NetworkIdSchema } from '@pudimcoin-explorer/shared';
import { z } from 'zod';

const EnvSchema = z.object({
  PORT: z.coerce.number().int().min(1).max(65535).default(3002),
  HOST: z.string().default('0.0.0.0'),
  PUDIM_NETWORK: NetworkIdSchema.default('mainnet'),
  PUDIM_RPC_URL: z.string().url().default('http://127.0.0.1:8332'),
  PUDIM_RPC_USER: z.string().min(1),
  PUDIM_RPC_PASS: z.string().min(1),
  SQLITE_PATH: z.string().default('./data/explorer-index.db'),
  CORS_ORIGIN: z.string().default('http://localhost:8095'),
  INDEXER_INTERVAL_MS: z.coerce.number().int().min(500).max(60000).default(3000),
  RATE_LIMIT_MAX: z.coerce.number().int().min(10).max(10000).default(180),
  MAX_SSE_CONNECTIONS: z.coerce.number().int().min(10).max(5000).default(500),
});

export type AppEnv = z.infer<typeof EnvSchema>;

export function loadEnv(): AppEnv {
  return EnvSchema.parse(process.env);
}
