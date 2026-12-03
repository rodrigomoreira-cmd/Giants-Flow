// src/infrastructure/database/connection.js
const { Pool } = require('pg');
const { AsyncLocalStorage } = require('async_hooks');
require('dotenv').config();

const hasDatabaseUrl = Boolean(String(process.env.DATABASE_URL || '').trim());
if (!hasDatabaseUrl && !process.env.DB_PASSWORD) {
  console.error('❌ ERRO FATAL: Defina DATABASE_URL ou DB_PASSWORD nas variáveis de ambiente.');
  process.exit(1);
}

let dbHostname = '';
try {
  if (hasDatabaseUrl) {
    dbHostname = new URL(process.env.DATABASE_URL).hostname;
  }
} catch (_) {}

const isLocalDb =
  !hasDatabaseUrl ||
  !dbHostname ||
  dbHostname === 'localhost' ||
  dbHostname === '127.0.0.1' ||
  !dbHostname.includes('.');

const useSsl =
  String(process.env.DB_SSL || '').toLowerCase() === 'true' || !isLocalDb;

const poolConfig = hasDatabaseUrl
  ? {
      connectionString: process.env.DATABASE_URL,
      max: Number(process.env.DB_POOL_MAX) || 5,
      idleTimeoutMillis: 30000,
      connectionTimeoutMillis: 10000,
      ...(useSsl ? { ssl: { rejectUnauthorized: false } } : {})
    }
  : {
      host: process.env.DB_HOST || 'localhost',
      port: Number(process.env.DB_PORT) || 5432,
      user: process.env.DB_USER || 'postgres',
      password: process.env.DB_PASSWORD,
      database: process.env.DB_NAME || 'evento_operacao',
      max: Number(process.env.DB_POOL_MAX) || 10,
      idleTimeoutMillis: 30000,
      connectionTimeoutMillis: 5000
    };

const pool = new Pool(poolConfig);
const rlsStorage = new AsyncLocalStorage();

function wrapClient(client) {
  if (client.__rlsWrapped) return client;
  client.__rlsWrapped = true;

  const originalRelease = client.release.bind(client);
  client.release = async (err) => {
    try {
      if (!err) {
        await client.query("RESET app.current_user_id; RESET app.user_role;");
      }
    } catch (_) {
      // Ignora erro caso a conexão já esteja encerrada
    }
    return originalRelease(err);
  };
  return client;
}

function resolverContextoRLS(store) {
  const userId = store?.userId != null ? String(store.userId) : '';
  const userRole = store?.userRole ? String(store.userRole).toUpperCase() : 'ANON';
  return { userId, userRole };
}

const originalConnect = pool.connect.bind(pool);

pool.connect = function(callback) {
  const ctx = resolverContextoRLS(rlsStorage.getStore());

  // 1. Suporte a Callback (usado internamente pelo pool.query no pg)
  if (typeof callback === 'function') {
    return originalConnect((err, client, release) => {
      if (err) return callback(err);

      wrapClient(client);

      client.query(
        "SELECT set_config('app.current_user_id', $1, false), set_config('app.user_role', $2, false)",
        [ctx.userId, ctx.userRole],
        (rlsErr) => {
          if (rlsErr) console.warn('⚠️ Falha ao setar contexto RLS na conexão:', rlsErr.message);
          callback(null, client, client.release);
        }
      );
    });
  }

  // 2. Suporte a Promise (usado diretamente com: const client = await pool.connect())
  return originalConnect().then(async (client) => {
    wrapClient(client);

    try {
      await client.query(
        "SELECT set_config('app.current_user_id', $1, false), set_config('app.user_role', $2, false)",
        [ctx.userId, ctx.userRole]
      );
    } catch (err) {
      console.warn('⚠️ Falha ao setar contexto RLS na conexão:', err.message);
    }

    return client;
  });
};

module.exports = { pool, rlsStorage };

// Garante coluna atendimento_sem_almoco em ambientes existentes e testes isolados
pool.query('ALTER TABLE fichas ADD COLUMN IF NOT EXISTS atendimento_sem_almoco BOOLEAN DEFAULT false').catch(() => {});
