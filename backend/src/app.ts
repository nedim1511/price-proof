import cors from 'cors';
import express, { NextFunction, Request, Response } from 'express';
import rateLimit from 'express-rate-limit';
import helmet from 'helmet';
import { TtlCache } from './cache.js';
import { CoinGeckoProClient, MarketDataClient } from './coingeckoClient.js';
import { AppConfig } from './config.js';
import { EvaluateService } from './evaluateService.js';
import { CURATED_EXAMPLES, findExampleBySlug } from './examples.js';
import { SolanaRpcClient } from './solanaRpc.js';
import { EvaluateSuccessResponse, EvaluationError } from './types.js';
import { sanitizeSecretError } from './validation.js';

export interface AppDependencies {
  config: AppConfig;
  evaluateService?: EvaluateService;
}

export function createApp(deps: AppDependencies): express.Express {
  const { config } = deps;
  const app = express();

  app.set('trust proxy', 1);
  app.use(helmet());
  app.use(express.json({ limit: '32kb' }));
  app.use(
    cors({
      origin: (origin, callback) => {
        if (!origin) return callback(null, true);
        if (config.frontendOrigins.includes(origin)) return callback(null, true);
        return callback(new Error('Origin not allowed by CORS'));
      },
      methods: ['GET', 'POST', 'OPTIONS'],
    })
  );

  const evaluateService =
    deps.evaluateService ??
    new EvaluateService(
      new SolanaRpcClient(config.solanaRpcUrl),
      new CoinGeckoProClient(config.coingeckoApiKey) as MarketDataClient,
      new TtlCache<EvaluateSuccessResponse>(config.cacheTtlMs, config.cacheMaxEntries)
    );

  const evaluateLimiter = rateLimit({
    windowMs: config.rateLimitWindowMs,
    max: config.rateLimitMaxPerWindow,
    standardHeaders: true,
    legacyHeaders: false,
    handler: (_req, res) => {
      res.status(429).json({
        error: {
          code: 'RATE_LIMITED',
          message: 'Too many valuation requests from this IP. Please wait a minute before retrying.',
        },
      });
    },
  });

  app.get('/health', (_req, res) => {
    res.json({
      ok: true,
      service: 'priceproof-backend',
      methodVersion: '1.0',
      timestampUtc: new Date().toISOString(),
    });
  });

  app.get('/api/examples', (_req, res) => {
    res.json({
      examples: CURATED_EXAMPLES,
    });
  });

  app.get('/api/examples/:slug', (req, res) => {
    const found = findExampleBySlug(req.params.slug);
    if (!found) {
      res.status(404).json({
        error: {
          code: 'INVALID_INPUT',
          message: `Unknown example case slug: ${req.params.slug}`,
        },
      });
      return;
    }
    res.json({ example: found });
  });

  app.post('/api/evaluate', evaluateLimiter, async (req, res, next) => {
    try {
      const { signature, recipientWallet } = req.body ?? {};
      const result = await evaluateService.evaluate(signature, recipientWallet);
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof EvaluationError) {
      res.status(err.httpStatus).json({
        error: {
          code: err.code,
          message: err.message,
          details: err.details,
        },
      });
      return;
    }

    const safeMessage = sanitizeSecretError(err, [
      config.solanaRpcUrl,
      config.coingeckoApiKey,
    ]);
    console.error('[priceproof-backend] Unhandled error:', safeMessage);
    res.status(500).json({
      error: {
        code: 'UPSTREAM_ERROR',
        message: 'Unexpected server error while evaluating transaction.',
      },
    });
  });

  return app;
}
