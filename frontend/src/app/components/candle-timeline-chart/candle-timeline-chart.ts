import { CommonModule } from '@angular/common';
import { Component, Input } from '@angular/core';
import { CandleRecord, ValuationWorkpaper } from '../../models/workpaper.models';
import { formatUsdPrice, formatUsdValue } from '../../utils/formatters';

interface PlottedCandle {
  candle: CandleRecord;
  xCenter: number;
  bodyX: number;
  bodyW: number;
  wickTopY: number;
  wickBottomY: number;
  bodyTopY: number;
  bodyHeight: number;
  isSelectedPrior: boolean;
  isLookAhead: boolean;
  isUp: boolean;
  labelHhMm: string;
  tooltip: string;
}

interface ChartModel {
  candles: PlottedCandle[];
  yTicks: Array<{ y: number; label: string }>;
  txBoundaryX: number;
  usedCloseY: number | null;
  usedCloseLabel: string;
  lookAheadCloseY: number | null;
  lookAheadCloseLabel: string;
  hasLookAheadBar: boolean;
  postTxLabel: string;
}

@Component({
  selector: 'app-candle-timeline-chart',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './candle-timeline-chart.html',
  styleUrl: './candle-timeline-chart.css',
})
export class CandleTimelineChartComponent {
  @Input({ required: true }) workpaper!: ValuationWorkpaper;

  readonly svgWidth = 720;
  readonly svgHeight = 172;
  readonly padLeft = 82;
  readonly padRight = 32;
  readonly padTop = 26;
  readonly padBottom = 26;

  get model(): ChartModel | null {
    const selectedPool = this.workpaper.evidence.selectedPool;
    const priorDesc = this.workpaper.evidence.recentPriorCandles ?? [];
    if (priorDesc.length === 0) return null;

    // Show up to 8 most recent strictly prior candles in chronological order (oldest -> newest)
    const priorChrono = [...priorDesc.slice(0, 8)].reverse();
    const selectedLatestEpoch = priorDesc[0].candleStartEpoch;

    // Include excluded look-ahead candle from the selected pool if present
    const selectedLookAhead = this.workpaper.naiveComparison.excludedLookAheadCandles.find(
      (c) => c.poolAddress === selectedPool
    );

    const allBars: Array<{ candle: CandleRecord; isSelectedPrior: boolean; isLookAhead: boolean }> =
      priorChrono.map((c) => ({
        candle: c,
        isSelectedPrior: c.candleStartEpoch === selectedLatestEpoch,
        isLookAhead: false,
      }));

    if (selectedLookAhead) {
      allBars.push({
        candle: selectedLookAhead,
        isSelectedPrior: false,
        isLookAhead: true,
      });
    }

    const lows = allBars.map((b) => b.candle.lowUsd);
    const highs = allBars.map((b) => b.candle.highUsd);
    const rawMin = Math.min(...lows);
    const rawMax = Math.max(...highs);
    const span = rawMax - rawMin;
    const margin = span > 0 ? span * 0.16 : rawMax * 0.01 || 1e-6;
    const minP = Math.max(0, rawMin - margin);
    const maxP = rawMax + margin;
    const priceRange = maxP - minP || 1;

    const plotW = this.svgWidth - this.padLeft - this.padRight;
    const plotH = this.svgHeight - this.padTop - this.padBottom;
    const priceToY = (p: number): number =>
      this.padTop + ((maxP - p) / priceRange) * plotH;

    // Reserve right-hand zone for post-tx / look-ahead area even when no look-ahead candle exists
    const totalSlots = selectedLookAhead ? allBars.length : allBars.length + 1;
    const slotW = plotW / totalSlots;
    const bodyW = Math.min(28, Math.max(10, slotW * 0.42));

    const candles: PlottedCandle[] = allBars.map((item, idx) => {
      const c = item.candle;
      const xCenter = this.padLeft + slotW * (idx + 0.5);
      const yOpen = priceToY(c.openUsd);
      const yClose = priceToY(c.closeUsd);
      const yHigh = priceToY(c.highUsd);
      const yLow = priceToY(c.lowUsd);
      const bodyTopY = Math.min(yOpen, yClose);
      const bodyHeight = Math.max(3, Math.abs(yClose - yOpen));
      const hhmm = c.candleStartUtc.slice(11, 16);
      const role = item.isLookAhead
        ? 'EXCLUDED LOOK-AHEAD'
        : item.isSelectedPrior
          ? 'SELECTED PRIOR CANDLE'
          : 'PRIOR CANDLE';
      const tooltip =
        `${role} · ${c.candleStartUtc.slice(0, 19).replace('T', ' ')} UTC\n` +
        `O ${formatUsdPrice(c.openUsd)}  H ${formatUsdPrice(c.highUsd)}  L ${formatUsdPrice(c.lowUsd)}  C ${formatUsdPrice(c.closeUsd)}\n` +
        `Vol ${formatUsdValue(c.volumeUsd)}`;

      return {
        candle: c,
        xCenter,
        bodyX: xCenter - bodyW / 2,
        bodyW,
        wickTopY: yHigh,
        wickBottomY: yLow,
        bodyTopY,
        bodyHeight,
        isSelectedPrior: item.isSelectedPrior,
        isLookAhead: item.isLookAhead,
        isUp: c.closeUsd >= c.openUsd,
        labelHhMm: hhmm,
        tooltip,
      };
    });

    const priorCount = priorChrono.length;
    const txBoundaryX = this.padLeft + slotW * priorCount;

    const midP = (minP + maxP) / 2;
    const yTicks = [
      { y: priceToY(maxP), label: formatUsdPrice(maxP) },
      { y: priceToY(midP), label: formatUsdPrice(midP) },
      { y: priceToY(minP), label: formatUsdPrice(minP) },
    ];

    const usedClose = this.workpaper.evidence.closePriceUsd;
    const usedCloseY = usedClose !== null ? priceToY(usedClose) : null;
    const lookAheadCloseY = selectedLookAhead ? priceToY(selectedLookAhead.closeUsd) : null;

    const rejectedCount = this.workpaper.poolDiscovery.rejectedPostTxCount;
    const postTxLabel = selectedLookAhead
      ? 'LOOK-AHEAD'
      : rejectedCount > 0
        ? `POST-TX (${rejectedCount} rej.)`
        : 'POST-TX';

    return {
      candles,
      yTicks,
      txBoundaryX,
      usedCloseY,
      usedCloseLabel: usedClose !== null ? formatUsdPrice(usedClose) : '',
      lookAheadCloseY,
      lookAheadCloseLabel: selectedLookAhead ? formatUsdPrice(selectedLookAhead.closeUsd) : '',
      hasLookAheadBar: Boolean(selectedLookAhead),
      postTxLabel,
    };
  }
}
