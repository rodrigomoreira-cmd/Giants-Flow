const Redis = require('ioredis');
require('dotenv').config();

const isProd = String(process.env.NODE_ENV || '').toLowerCase() === 'production';
const redisUrl = String(process.env.REDIS_URL || '').trim();
const redisHost = String(process.env.REDIS_HOST || '').trim();

let redisClient = null;

if (!isProd || redisUrl || redisHost) {
  redisClient = redisUrl
    ? new Redis(redisUrl, {
        maxRetriesPerRequest: 3,
        retryStrategy(times) {
          if (times > 5) return null;
          return Math.min(times * 100, 2000);
        },
        lazyConnect: true
      })
    : new Redis({
        host: redisHost || 'redis',
        port: Number(process.env.REDIS_PORT) || 6379,
        maxRetriesPerRequest: 3,
        retryStrategy(times) {
          if (times > 5) return null;
          return Math.min(times * 100, 2000);
        },
        lazyConnect: true
      });

  redisClient.on('connect', () => {
    console.log('🟢 Redis conectado com sucesso!');
  });

  redisClient.on('error', (err) => {
    console.warn('⚠️ Aviso Redis:', err.message);
  });
}

module.exports = { redisClient };
