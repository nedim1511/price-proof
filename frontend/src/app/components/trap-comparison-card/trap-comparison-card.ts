import { CommonModule } from '@angular/common';
import { Component, Input } from '@angular/core';
import { ValuationWorkpaper } from '../../models/workpaper.models';
import { CandleTimelineChartComponent } from '../candle-timeline-chart/candle-timeline-chart';
import {
  formatDurationSeconds,
  formatSignedPct,
  formatUsdCompact,
  formatUsdPrice,
  formatUsdValue,
  formatUtcReadable,
  shortAddress,
} from '../../utils/formatters';

@Component({
  selector: 'app-trap-comparison-card',
  standalone: true,
  imports: [CommonModule, CandleTimelineChartComponent],
  templateUrl: './trap-comparison-card.html',
  styleUrl: './trap-comparison-card.css',
})
export class TrapComparisonCardComponent {
  @Input({ required: true }) workpaper!: ValuationWorkpaper;

  protected readonly formatUsdPrice = formatUsdPrice;
  protected readonly formatUsdValue = formatUsdValue;
  protected readonly formatUsdCompact = formatUsdCompact;
  protected readonly formatDurationSeconds = formatDurationSeconds;
  protected readonly formatUtcReadable = formatUtcReadable;
  protected readonly formatSignedPct = formatSignedPct;
  protected readonly shortAddress = shortAddress;

  get hasTrap(): boolean {
    return this.workpaper.naiveComparison.trapType !== 'NONE';
  }

  get hasPostTxPoolTrap(): boolean {
    const t = this.workpaper.naiveComparison.trapType;
    return t === 'POST_TX_POOL' || t === 'POST_TX_POOL_AND_LOOK_AHEAD';
  }

  get hasUnknownCreationTrap(): boolean {
    return this.workpaper.naiveComparison.trapType === 'UNKNOWN_POOL_CREATION';
  }

  get hasLookAheadTrap(): boolean {
    const t = this.workpaper.naiveComparison.trapType;
    return t === 'LOOK_AHEAD_CANDLE' || t === 'POST_TX_POOL_AND_LOOK_AHEAD';
  }

  get timelineTxLabel(): string {
    const r = this.workpaper.receipt;
    if (r.eventType === 'SWAP') return '2. On-Chain Swap';
    if (r.eventType === 'RECEIPT' || (r.eventType === 'NATIVE_SOL_TRANSFER' && r.direction === 'IN')) {
      return '2. On-Chain Receipt';
    }
    return '2. On-Chain Transaction';
  }

  get comparisonValueLabel(): string {
    const r = this.workpaper.receipt;
    if (r.eventType === 'SWAP' || r.eventType === 'EXCHANGE') {
      return r.direction === 'OUT' ? 'Pre-Tx Outgoing Leg Value' : 'Pre-Tx Incoming Leg Value';
    }
    if (r.eventType === 'WRAP') return 'Pre-Tx Wrapped Value';
    if (r.direction === 'OUT') return 'Pre-Tx Outgoing Transfer Value';
    return 'Pre-Tx Receipt Value';
  }

  get trapHeadline(): string {
    if (!this.workpaper.naiveComparison.naivePoolName) {
      return 'No Tracked DEX Pools Discovered';
    }
    switch (this.workpaper.naiveComparison.trapType) {
      case 'POST_TX_POOL_AND_LOOK_AHEAD':
        return 'Dual Timing Trap Avoided: Post-Tx Pool + Containing Candle';
      case 'POST_TX_POOL':
        return 'Post-Transaction Pool Creation Trap Avoided';
      case 'UNKNOWN_POOL_CREATION':
        return 'Top Pool Excluded: Missing Creation Timestamp';
      case 'LOOK_AHEAD_CANDLE':
        return 'Containing Look-Ahead Candle Excluded';
      default:
        return this.workpaper.evidence.status === 'UNRESOLVED'
          ? 'Pre-Transfer Pool & Candle Check (Unresolved)'
          : 'Pre-Transfer Pool & Candle Check';
    }
  }
}
