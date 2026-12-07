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

  app.set('trust proxy', config.trustProxy);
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
    validate: { xForwardedForHeader: false },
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
      service: 'priceproofs-backend',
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
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), config.requestDeadlineMs);
    const onClose = () => {
      if (!res.writableEnded) controller.abort();
    };
    res.on('close', onClose);

    try {
      if (typeof req.body !== 'object' || req.body === null || Array.isArray(req.body)) {
        throw new EvaluationError(
          'INVALID_INPUT',
          'Request body must be a JSON object containing { signature, recipientWallet?, mint?, assetKind? }.',
          400
        );
      }
      const { signature, recipientWallet, mint, assetKind } = req.body as Record<string, unknown>;
      const result = await evaluateService.evaluate(
        signature,
        recipientWallet,
        controller.signal,
        mint,
        assetKind
      );
      if (!res.writableEnded) {
        res.json(result);
      }
    } catch (err) {
      next(err);
    } finally {
      clearTimeout(timer);
      res.off('close', onClose);
    }
  });

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (res.headersSent) return;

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

    const bodyErr = err as { type?: string; status?: number; message?: string } | null;
    if (bodyErr?.type === 'entity.parse.failed') {
      res.status(400).json({
        error: {
          code: 'INVALID_INPUT',
          message: 'Malformed JSON request body.',
        },
      });
      return;
    }

    if (bodyErr?.type === 'entity.too.large') {
      res.status(413).json({
        error: {
          code: 'INVALID_INPUT',
          message: 'Request payload exceeds the 32KB limit.',
        },
      });
      return;
    }

    if (bodyErr?.message === 'Origin not allowed by CORS') {
      res.status(403).json({
        error: {
          code: 'INVALID_INPUT',
          message: 'Request origin is not permitted by CORS policy.',
        },
      });
      return;
    }

    const safeMessage = sanitizeSecretError(err, [
      config.solanaRpcUrl,
      config.coingeckoApiKey,
    ]);
    console.error('[priceproofs-backend] Unhandled error:', safeMessage);
    res.status(500).json({
      error: {
        code: 'UPSTREAM_ERROR',
        message: 'Unexpected server error while evaluating transaction.',
      },
    });
  });

  return app;
}
