export type ValuationStatus = 'OBSERVED' | 'THIN_MARKET' | 'UNRESOLVED';

export type EvaluationErrorCode =
  | 'INVALID_INPUT'
  | 'FAILED_TRANSACTION'
  | 'UNAVAILABLE_IN_RPC'
  | 'MISSING_BLOCK_TIME'
  | 'UNSUPPORTED_SHAPE'
  | 'UPSTREAM_ERROR'
  | 'RATE_LIMITED';

export class EvaluationError extends Error {
  public readonly code: EvaluationErrorCode;
  public readonly httpStatus: number;
  public readonly details?: Record<string, unknown>;

  constructor(
    code: EvaluationErrorCode,
    message: string,
    httpStatus = 400,
    details?: Record<string, unknown>
  ) {
    super(message);
    this.name = 'EvaluationError';
    this.code = code;
    this.httpStatus = httpStatus;
    this.details = details;
  }
}

export interface TxSummary {
  signature: string;
  blockTime: number;
  blockTimeUtc: string;
  slot: number;
  status: 'SUCCESS';
  solscanUrl: string;
}

export type TokenProgramLabel = 'SPL Token' | 'Token-2022' | 'Native SOL' | 'Unknown';

export type TransactionEventType =
  | 'RECEIPT'
  | 'SWAP'
  | 'EXCHANGE'
  | 'TRANSFER_OUT'
  | 'NATIVE_SOL_TRANSFER'
  | 'WRAP';

export type LegDirection = 'IN' | 'OUT';
export type AssetKind = 'spl' | 'native';

export interface RelatedLeg {
  wallet: string;
  mint: string;
  decimals: number;
  amountUi: string;
  signedDeltaRaw: string;
  direction: LegDirection;
  tokenProgram: TokenProgramLabel;
  isNativeSol: boolean;
  assetKind: AssetKind;
}

export interface RecipientChoice {
  recipientWallet: string;
  mint: string;
  decimals: number;
  netAmountUi: string;
  balanceDeltaRaw: string;
  tokenProgram: TokenProgramLabel;
  direction: LegDirection;
  isSigner: boolean;
  isNativeSol: boolean;
  assetKind: AssetKind;
  roleLabel: string;
  hasOutgoingSplDelta: boolean;
  isWrappedSol: boolean;
  selectable: boolean;
  ineligibleReason?: string;
}

export interface ReceiptSummary {
  recipientWallet: string;
  mint: string;
  pricingMint?: string;
  symbol: string | null;
  name: string | null;
  decimals: number;
  netAmountUi: string;
  balanceDeltaRaw: string;
  tokenProgram: TokenProgramLabel;
  nativeSolDeltaLamports: string | null;
  autoSelectedRecipient: boolean;
  eventType: TransactionEventType;
  direction: LegDirection;
  assetKind: AssetKind;
  counterpartySummary: string | null;
  otherLegs: RelatedLeg[];
}

export type PoolRejectionKind = 'POST_TX' | 'UNKNOWN_CREATION';

export interface PoolCandidateRecord {
  address: string;
  name: string;
  dex: string;
  poolCreatedAtUtc: string | null;
  poolCreatedAtEpoch: number | null;
  poolCreatedAtMs: number | null;
  currentRank: number;
  baseTokenAddress: string;
  quoteTokenAddress: string;
  targetRole: 'base' | 'quote';
  currentReserveUsd: number | null;
  currentVolume24hUsd: number | null;
  currentTokenPriceUsd: number | null;
  rejectionKind?: PoolRejectionKind;
  rejectionReason?: string;
  probedOhlcv?: boolean;
  probeError?: boolean;
  denominationUnconfirmed?: boolean;
  validPriorCandlesCount?: number;
  excludedLookAheadCandlesCount?: number;
  preTxWindowVolumeUsd?: number;
  latestValidCloseUsd?: number | null;
  latestValidCandleCloseUtc?: string | null;
  candleAgeSeconds?: number | null;
}

export interface PoolDiscoverySummary {
  pagesChecked: number;
  maxPagesLimit: number;
  discoveryTruncated: boolean;
  totalPoolsChecked: number;
  rejectedPostTxCount: number;
  rejectedUnknownCreationCount: number;
  rejectedPostTxPools: PoolCandidateRecord[];
  eligiblePreTxPoolsCount: number;
  probedPreTxPoolsCount: number;
  unprobedEligiblePoolsCount: number;
  eligiblePreTxPools: PoolCandidateRecord[];
}

export interface CandleRecord {
  candleStartEpoch: number;
  candleStartUtc: string;
  candleCloseEpoch: number;
  candleCloseUtc: string;
  openUsd: number;
  highUsd: number;
  lowUsd: number;
  closeUsd: number;
  volumeUsd: number;
  isLookAhead: boolean;
}

export type TrapType =
  | 'POST_TX_POOL'
  | 'UNKNOWN_POOL_CREATION'
  | 'LOOK_AHEAD_CANDLE'
  | 'POST_TX_POOL_AND_LOOK_AHEAD'
  | 'NONE';

export interface NaiveComparison {
  trapType: TrapType;
  naivePoolAddress: string | null;
  naivePoolName: string | null;
  naivePoolDex: string | null;
  naivePoolCreatedAtUtc: string | null;
  naivePoolCurrentSpotUsd: number | null;
  naivePoolPreTxCandlesCount: number | null;
  failureReason: string | null;
  excludedLookAheadCandles: Array<
    CandleRecord & { poolAddress: string; poolName: string; dex: string }
  >;
  naiveLookAheadPoolAddress: string | null;
  naiveLookAheadPoolName: string | null;
  naiveLookAheadPoolDex: string | null;
  naiveHistoricalPriceUsd: number | null;
  naiveHistoricalValueUsd: number | null;
  naiveCandleStartUtc: string | null;
  naiveCandleCloseUtc: string | null;
  deltaUsdPerToken: number | null;
  deltaTotalValueUsd: number | null;
  deltaPct: number | null;
  deltaSuppressedReason: string | null;
}

export type EvidenceFlagCode =
  | 'STALE_CANDLE_OVER_60M'
  | 'CANDLE_EXCEEDED_24H_CAP'
  | 'LOW_PRE_TX_VOLUME_UNDER_25_USD'
  | 'MULTI_POOL_SPREAD_OVER_10_PCT'
  | 'NO_ELIGIBLE_PRE_TX_POOL'
  | 'NO_PRIOR_COMPLETED_CANDLE'
  | 'LOOK_AHEAD_CANDLE_EXCLUDED'
  | 'POST_TX_POOLS_REJECTED'
  | 'UNKNOWN_CREATION_POOLS_REJECTED'
  | 'POOL_DISCOVERY_TRUNCATED'
  | 'UNPROBED_ELIGIBLE_POOLS'
  | 'OHLCV_PROBE_PARTIAL_FAILURE'
  | 'CANDLE_DENOMINATION_UNCONFIRMED'
  | 'TARGET_IS_QUOTE_TOKEN'
  | 'NATIVE_SOL_OUTFLOW_PRESENT'
  | 'TOKEN_2022_PROGRAM'
  | 'SWAP_LEG_VALUATION'
  | 'EXCHANGE_LEG_VALUATION'
  | 'OUTGOING_LEG_VALUATION'
  | 'NATIVE_SOL_VALUATION'
  | 'NATIVE_SOL_NET_DELTA_APPROX';

export interface EvidenceFlag {
  code: EvidenceFlagCode;
  severity: 'info' | 'warning' | 'critical';
  message: string;
}

export interface ValuationEvidence {
  status: ValuationStatus;
  statusReason: string;
  selectedPool: string | null;
  selectedPoolName: string | null;
  dex: string | null;
  poolCreatedAtUtc: string | null;
  candleStartUtc: string | null;
  candleCloseUtc: string | null;
  candleAgeSeconds: number | null;
  openPriceUsd: number | null;
  highPriceUsd: number | null;
  lowPriceUsd: number | null;
  closePriceUsd: number | null;
  candleVolumeUsd: number | null;
  preTxWindowVolumeUsd: number | null;
  preTxWindowBasis: '60m' | 'prior_candles' | null;
  totalValueUsd: number | null;
  comparablePoolsCount: number;
  multiPoolSpreadPct: number | null;
  recentPriorCandles: CandleRecord[];
  flags: EvidenceFlag[];
}

export interface WorkpaperMeta {
  methodVersion: '1.0';
  retrievedAtUtc: string;
  cached: boolean;
  attribution: 'Data provided by CoinGecko';
  attributionUrl: 'https://www.coingecko.com/en/api';
  disclaimer: string;
}

export interface ValuationWorkpaper {
  kind: 'WORKPAPER';
  tx: TxSummary;
  receipt: ReceiptSummary;
  poolDiscovery: PoolDiscoverySummary;
  naiveComparison: NaiveComparison;
  evidence: ValuationEvidence;
  meta: WorkpaperMeta;
}

export interface RecipientSelectionResponse {
  kind: 'RECIPIENT_SELECTION_REQUIRED';
  tx: TxSummary;
  recipientChoices: RecipientChoice[];
  message: string;
}

export type EvaluateSuccessResponse = ValuationWorkpaper | RecipientSelectionResponse;

export interface CuratedExampleCase {
  slug: string;
  routePath: string;
  badge: string;
  title: string;
  subtitle: string;
  expectedStatus: ValuationStatus;
  signature: string;
  recipientWallet: string;
  highlightSummary: string;
}
