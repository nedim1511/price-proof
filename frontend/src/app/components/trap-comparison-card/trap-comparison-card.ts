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

  get hasLookAheadTrap(): boolean {
    const t = this.workpaper.naiveComparison.trapType;
    return t === 'LOOK_AHEAD_CANDLE' || t === 'POST_TX_POOL_AND_LOOK_AHEAD';
  }

  get trapHeadline(): string {
    switch (this.workpaper.naiveComparison.trapType) {
      case 'POST_TX_POOL_AND_LOOK_AHEAD':
        return 'Dual Pricing Trap Avoided: Post-Tx Pool Creation + Look-Ahead Candle Leakage';
      case 'POST_TX_POOL':
        return 'Post-Transaction Pool Creation Trap Avoided';
      case 'LOOK_AHEAD_CANDLE':
        return 'Look-Ahead Candle Leakage Avoided';
      default:
        return 'Pre-Transfer Pool & Completed Candle Verification';
    }
  }
}
