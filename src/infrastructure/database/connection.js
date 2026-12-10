// src/infrastructure/database/connection.js
const { Pool } = require('pg');
const { AsyncLocalStorage } = require('async_hooks');
require('dotenv').config();

const connectionString = (process.env.DATABASE_URL || '').trim();

if (!connectionString && !process.env.DB_PASSWORD) {
  console.error('❌ [FATAL] Defina DATABASE_URL ou DB_PASSWORD nas variáveis de ambiente.');
  process.exit(1);
}

const isRemoto =
  connectionString.includes('supabase.co') ||
  connectionString.includes('pooler.supabase.com') ||
  process.env.DB_SSL === 'true';

const poolConfig = connectionString
  ? {
      connectionString,
      ssl: isRemoto ? { rejectUnauthorized: false } : false,
      max: Number(process.env.DB_POOL_MAX) || 10,
      idleTimeoutMillis: 30000,
      connectionTimeoutMillis: 8000,
    }
  : {
      host: process.env.DB_HOST || 'postgres',
      port: Number(process.env.DB_PORT) || 5432,
      user: process.env.DB_USER || 'app_evento_user',
      password: process.env.DB_PASSWORD,
      database: process.env.DB_DATABASE || process.env.DB_NAME || 'evento_operacao',
      max: Number(process.env.DB_POOL_MAX) || 10,
      idleTimeoutMillis: 30000,
      connectionTimeoutMillis: 5000,
    };

const rlsStorage = new AsyncLocalStorage();
const pool = new Pool(poolConfig);

pool.on('error', (err) => {
  console.error('🔴 Erro inesperado no Pool do PostgreSQL:', err.message);
});

function resolverContextoRLS(store) {
  if (!store) return { userId: '', userRole: 'SYSTEM' };
  return {
    userId: store.userId ? String(store.userId) : '',
    userRole: String(store.userRole || (store.userId ? 'USER' : 'ANON')).toUpperCase(),
  };
}

function wrapClient(client) {
  const originalRelease = client.release.bind(client);

  client.release = function (err) {
    client
      .query("SELECT set_config('app.current_user_id', '', false), set_config('app.user_role', '', false)")
      .catch(() => {})
      .finally(() => originalRelease(err));
  };

  return client;
}

const originalConnect = pool.connect.bind(pool);

pool.connect = function (callback) {
  const ctx = resolverContextoRLS(rlsStorage.getStore());

  if (typeof callback === 'function') {
    return originalConnect((err, client, release) => {
      if (err) return callback(err);
      wrapClient(client);
      client.query(
        "SELECT set_config('app.current_user_id', $1, false), set_config('app.user_role', $2, false)",
        [ctx.userId, ctx.userRole],
        (rlsErr) => {
          if (rlsErr) console.warn('⚠️ Falha ao setar contexto RLS:', rlsErr.message);
          callback(null, client, client.release);
        }
      );
    });
  }

  return originalConnect().then(async (client) => {
    wrapClient(client);
    try {
      await client.query(
        "SELECT set_config('app.current_user_id', $1, false), set_config('app.user_role', $2, false)",
        [ctx.userId, ctx.userRole]
      );
    } catch (err) {
      console.warn('⚠️ Falha ao setar contexto RLS:', err.message);
    }
    return client;
  });
};

module.exports = { pool, rlsStorage };

pool
  .query('ALTER TABLE fichas ADD COLUMN IF NOT EXISTS atendimento_sem_almoco BOOLEAN DEFAULT false')
  .catch(() => {});
