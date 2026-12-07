import { CommonModule } from '@angular/common';
import { Component, EventEmitter, Input, OnChanges, Output, signal } from '@angular/core';
import { AssetKind, RelatedLeg, ValuationWorkpaper } from '../../models/workpaper.models';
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

const KNOWN_MINT_LABELS: Record<string, string> = {
  So11111111111111111111111111111111111111112: 'WSOL',
  '9pan9bMn5HatX4EJdBwg9VgCa7Uz5HL8N1m5D3NdXejP': 'WSOL',
  EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v: 'USDC',
  Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB: 'USDT',
};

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
  @Output() selectLeg = new EventEmitter<{ wallet: string; mint: string; assetKind?: AssetKind }>();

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

  get eventTypeBadge(): string | null {
    const r = this.workpaper.receipt;
    switch (r.eventType) {
      case 'SWAP':
        return r.direction === 'OUT' ? 'Swap · Out' : 'Swap · In';
      case 'EXCHANGE':
        return r.direction === 'OUT' ? 'Multi-Asset · Out' : 'Multi-Asset · In';
      case 'NATIVE_SOL_TRANSFER':
        return r.direction === 'OUT' ? 'Native SOL · Out' : 'Native SOL Transfer';
      case 'WRAP':
        return r.direction === 'IN' ? 'SOL → WSOL Wrap' : 'WSOL → SOL Unwrap';
      case 'TRANSFER_OUT':
        return 'Outgoing Transfer';
      default:
        return null;
    }
  }

  get valueKpiLabel(): string {
    const r = this.workpaper.receipt;
    if (r.eventType === 'SWAP') {
      return r.direction === 'OUT' ? 'Outgoing Swap Leg Value' : 'Incoming Swap Leg Value';
    }
    if (r.eventType === 'EXCHANGE') {
      return r.direction === 'OUT' ? 'Outgoing Leg Value' : 'Incoming Leg Value';
    }
    if (r.eventType === 'WRAP') return 'Wrapped Amount Value';
    if (r.direction === 'OUT') return 'Outgoing Transfer Value';
    return 'Total Receipt Value';
  }

  get amountKpiLabel(): string {
    return this.workpaper.receipt.direction === 'OUT'
      ? 'Net Disposed Amount'
      : 'Net Credited Amount';
  }

  get walletRowLabel(): string {
    const r = this.workpaper.receipt;
    if (r.eventType === 'SWAP') return 'Trader Wallet';
    if (r.eventType === 'EXCHANGE' || r.eventType === 'WRAP') return 'Wallet';
    if (r.direction === 'OUT') return 'Sender Wallet';
    return 'Recipient Wallet';
  }

  formatLegMintLabel(leg: RelatedLeg): string {
    if (leg.isNativeSol) return 'SOL';
    return KNOWN_MINT_LABELS[leg.mint] ?? shortAddress(leg.mint, 4, 4);
  }

  onSelectOtherLeg(leg: RelatedLeg): void {
    this.selectLeg.emit({ wallet: leg.wallet, mint: leg.mint, assetKind: leg.assetKind });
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
    const r = this.workpaper.receipt;
    if ((r.otherLegs && r.otherLegs.length > 0) || r.assetKind === 'native') {
      url.searchParams.set('mint', r.mint);
      url.searchParams.set('kind', r.assetKind);
    }
    try {
      await navigator.clipboard.writeText(url.toString());
      this.copied.set(true);
      setTimeout(() => this.copied.set(false), 2000);
    } catch {
      // Clipboard may be unavailable in restricted contexts
    }
  }
}
