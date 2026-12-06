import { CommonModule } from '@angular/common';
import { Component, Input, OnChanges, signal } from '@angular/core';
import { ValuationWorkpaper } from '../../models/workpaper.models';
import {
  formatDurationSeconds,
  formatTokenUi,
  formatUsdCompact,
  formatUsdPrice,
  formatUsdValue,
  formatUtcReadable,
  shortAddress,
} from '../../utils/formatters';
import { TrapComparisonCardComponent } from '../trap-comparison-card/trap-comparison-card';

export type WorkpaperSection = 'summary' | 'trap' | 'data';

@Component({
  selector: 'app-workpaper-view',
  standalone: true,
  imports: [CommonModule, TrapComparisonCardComponent],
  templateUrl: './workpaper-view.html',
  styleUrl: './workpaper-view.css',
})
export class WorkpaperViewComponent implements OnChanges {
  @Input({ required: true }) workpaper!: ValuationWorkpaper;
  @Input() breadcrumb = 'Evaluate / Workpaper';

  readonly activeSection = signal<WorkpaperSection>('summary');
  readonly activeDataTab = signal<'rejected' | 'eligible' | 'candles'>('rejected');
  readonly copied = signal<boolean>(false);

  protected readonly formatUsdPrice = formatUsdPrice;
  protected readonly formatUsdValue = formatUsdValue;
  protected readonly formatUsdCompact = formatUsdCompact;
  protected readonly formatTokenUi = formatTokenUi;
  protected readonly formatDurationSeconds = formatDurationSeconds;
  protected readonly formatUtcReadable = formatUtcReadable;
  protected readonly shortAddress = shortAddress;

  ngOnChanges(): void {
    // Reset to clean Summary screen when switching transactions/cases
    this.activeSection.set('summary');
    if (this.workpaper?.poolDiscovery.rejectedPostTxCount === 0 && this.workpaper.poolDiscovery.eligiblePreTxPoolsCount > 0) {
      this.activeDataTab.set('eligible');
    } else {
      this.activeDataTab.set('rejected');
    }
  }

  get statusLabel(): string {
    switch (this.workpaper.evidence.status) {
      case 'OBSERVED':
        return 'Observed';
      case 'THIN_MARKET':
        return 'Thin Market';
      default:
        return 'Unresolved';
    }
  }

  setSection(section: WorkpaperSection): void {
    this.activeSection.set(section);
  }

  setDataTab(tab: 'rejected' | 'eligible' | 'candles'): void {
    this.activeDataTab.set(tab);
  }

  printWorkpaper(): void {
    window.print();
  }

  async copyPermalink(): Promise<void> {
    const url = new URL(window.location.origin + '/app/evaluate');
    url.searchParams.set('sig', this.workpaper.tx.signature);
    url.searchParams.set('wallet', this.workpaper.receipt.recipientWallet);
    try {
      await navigator.clipboard.writeText(url.toString());
      this.copied.set(true);
      setTimeout(() => this.copied.set(false), 2000);
    } catch {
      // Clipboard may be unavailable in restricted contexts
    }
  }
}
