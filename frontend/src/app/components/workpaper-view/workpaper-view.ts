import { CommonModule } from '@angular/common';
import { Component, Input, signal } from '@angular/core';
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

@Component({
  selector: 'app-workpaper-view',
  standalone: true,
  imports: [CommonModule, TrapComparisonCardComponent],
  templateUrl: './workpaper-view.html',
  styleUrl: './workpaper-view.css',
})
export class WorkpaperViewComponent {
  @Input({ required: true }) workpaper!: ValuationWorkpaper;

  readonly activeTab = signal<'rejected' | 'eligible' | 'candles'>('rejected');
  readonly inspectorExpanded = signal<boolean>(false);
  readonly copied = signal<boolean>(false);

  protected readonly formatUsdPrice = formatUsdPrice;
  protected readonly formatUsdValue = formatUsdValue;
  protected readonly formatUsdCompact = formatUsdCompact;
  protected readonly formatTokenUi = formatTokenUi;
  protected readonly formatDurationSeconds = formatDurationSeconds;
  protected readonly formatUtcReadable = formatUtcReadable;
  protected readonly shortAddress = shortAddress;

  printWorkpaper(): void {
    window.print();
  }

  async copyPermalink(): Promise<void> {
    const url = new URL(window.location.origin + '/');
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

  toggleInspector(tab?: 'rejected' | 'eligible' | 'candles'): void {
    if (tab) {
      if (this.inspectorExpanded() && this.activeTab() === tab) {
        this.inspectorExpanded.set(false);
      } else {
        this.activeTab.set(tab);
        this.inspectorExpanded.set(true);
      }
      return;
    }
    this.inspectorExpanded.update((v) => !v);
  }
}
