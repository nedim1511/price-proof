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
  gapMarkers: number[];
  yTicks: Array<{ y: number; label: string }>;
  txBoundaryX: number;
  txLabelX: number;
  usedCloseY: number | null;
  lookAheadCloseY: number | null;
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

    const priorChrono = [...priorDesc.slice(0, 8)].reverse();
    const selectedLatestEpoch = priorDesc[0].candleStartEpoch;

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
        ? 'EXCLUDED CONTAINING CANDLE'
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

    // Mark gaps > 60s between adjacent non-empty candles so readers never confuse compressed slots with contiguous minutes
    const gapMarkers: number[] = [];
    for (let i = 1; i < candles.length; i++) {
      const prevEnd = candles[i - 1].candle.candleCloseEpoch;
      const currStart = candles[i].candle.candleStartEpoch;
      if (currStart > prevEnd) {
        gapMarkers.push((candles[i - 1].xCenter + candles[i].xCenter) / 2);
      }
    }

    const priorCount = priorChrono.length;
    let txBoundaryX = this.padLeft + slotW * priorCount;
    if (selectedLookAhead) {
      // Position TX line inside the containing candle slot proportional to seconds into that minute
      const fracIntoMinute = Math.min(
        0.82,
        Math.max(0.18, (this.workpaper.tx.blockTime - selectedLookAhead.candleStartEpoch) / 60)
      );
      txBoundaryX = this.padLeft + slotW * (priorCount + fracIntoMinute);
    }

    const txLabelX = Math.min(this.svgWidth - 52, Math.max(this.padLeft + 46, txBoundaryX));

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
      ? 'CONTAINING 1M'
      : rejectedCount > 0
        ? `POST-TX (${rejectedCount} rej.)`
        : 'POST-TX';

    return {
      candles,
      gapMarkers,
      yTicks,
      txBoundaryX,
      txLabelX,
      usedCloseY,
      lookAheadCloseY,
      hasLookAheadBar: Boolean(selectedLookAhead),
      postTxLabel,
    };
  }
}
