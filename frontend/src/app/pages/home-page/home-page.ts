import { HttpErrorResponse } from '@angular/common/http';
import { CommonModule } from '@angular/common';
import { Component, DestroyRef, OnInit, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { Subscription, combineLatest } from 'rxjs';
import { WorkpaperViewComponent } from '../../components/workpaper-view/workpaper-view';
import {
  ApiErrorResponse,
  CuratedExampleCase,
  RecipientSelectionResponse,
  ValuationWorkpaper,
} from '../../models/workpaper.models';
import { PriceproofsApiService } from '../../services/priceproofs-api.service';
import { formatTokenUi, shortAddress } from '../../utils/formatters';

interface QuickTryChip {
  label: string;
  tag: string;
  signature: string;
  recipientWallet?: string;
  slug?: string;
}

const FALLBACK_EXAMPLES: CuratedExampleCase[] = [
  {
    slug: 'pool-creation-trap',
    routePath: '/case/pool-creation-trap',
    badge: 'Case 1 · Pool Creation Trap',
    title: 'GIGA Apr 25 — Post-Tx Top Pool Rejected',
    subtitle:
      "A younger Raydium GIGA/SOL pool post-dates this April 25 receipt; PriceProofs rejects post-tx pools and resolves the prior Meteora GIGA/USDC candle.",
    expectedStatus: 'OBSERVED',
    signature:
      '3K1VREYWhSpXx6vquSqpbpFEERRaKcWtza1uAY9zVWPVXW6CJazRyUFsJGySSnnzhLVjtjKEvMXXMQXZt8hYr7dj',
    recipientWallet: '4QXXp184iMKjL1ZTLrGtjMFvR2n2YhpUS1WypmzGaYB3',
    highlightSummary:
      'Post-tx pools filtered by pool_created_at <= blockTime · Resolves prior Meteora GIGA/USDC 1m close ($0.0018362)',
  },
  {
    slug: 'long-tail-dex',
    routePath: '/case/long-tail-dex',
    badge: 'Case 2 · Long-Tail Pump.fun + Look-Ahead',
    title: 'JIMMY (Token-2022) — Containing Candle Excluded',
    subtitle:
      'Long-tail Pump.fun Token-2022 receipt whose containing 1-minute candle crosses blockTime; PriceProofs enforces candleStart + 60 <= blockTime.',
    expectedStatus: 'OBSERVED',
    signature:
      '4m7qUEwzjkP8WDebNLs6sYe3gbaBTbAPWwEAbJCeuH2jSjNRcj4hXm4zLC8sKNeQpogzpGDyBZE8Ctd8aQhXM2WS',
    recipientWallet: 'GLxFDT4P67Kykhushnu9aycUotmQhYqrZd8zY2RgGXQU',
    highlightSummary:
      'Token-2022 settled delta · Containing minute candle excluded vs strictly completed prior close',
  },
  {
    slug: 'unresolved-receipt',
    routePath: '/case/unresolved-receipt',
    badge: 'Case 3 · Honest Abstention',
    title: 'OKKZ Pre-Pool — UNRESOLVED (Blank Price)',
    subtitle:
      'Received before the token’s tracked DEX pool existed; PriceProofs rejects post-tx pools and leaves price and USD value blank rather than fabricating $0.',
    expectedStatus: 'UNRESOLVED',
    signature:
      '5Lzs8ZmP8MXEyhx2fZoqzf1efFmhPzKVpv4gNoJr2xztpj5gua8N4KHqa9UCa67PyBvkF7FFCvGjiht7EJxjvUhj',
    recipientWallet: '4MrU2H1wu3gb4ho7ipZ86wWMXg9wKrgp86W83Mfmz3uW',
    highlightSummary:
      'Zero eligible pre-tx pools at blockTime · Price & USD value intentionally left blank',
  },
];

@Component({
  selector: 'app-home-page',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink, WorkpaperViewComponent],
  templateUrl: './home-page.html',
  styleUrl: './home-page.css',
})
export class HomePageComponent implements OnInit {
  private readonly api = inject(PriceproofsApiService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  private activeEvalSub: Subscription | null = null;

  readonly examples = signal<CuratedExampleCase[]>(FALLBACK_EXAMPLES);
  readonly activeSlug = signal<string | null>(null);

  signatureInput = '';
  walletInput = '';

  readonly loading = signal<boolean>(false);
  readonly workpaper = signal<ValuationWorkpaper | null>(null);
  readonly selectionPrompt = signal<RecipientSelectionResponse | null>(null);
  readonly errorState = signal<{ code: string; message: string } | null>(null);

  readonly extraChips: QuickTryChip[] = [
    {
      label: 'FLUXB (3% Fee)',
      tag: 'Token-2022 Transfer Fee',
      signature:
        '5DkvxVfzCw5GZEEbeF7w7haesJ7kATsobzgfB7FZWoE8mw5rYa4GGbdRLotiy86fpGbYabJTqskwn9HdcrqPCx7U',
      recipientWallet: '',
    },
    {
      label: 'ACT Dec 2025',
      tag: '1-Year Archival · 71 rejected',
      signature:
        '3oMYmcSEtnhMLw7CR6AaC8WfNcmCSS8PSYGqZePyX2P5ThNAZuGvCrvHiRzDhUhX9sJjYmtUSb3uaGmZ2GasvL5d',
      recipientWallet: '',
    },
    {
      label: 'BOME Apr 25',
      tag: 'THIN_MARKET · 82 rejected',
      signature:
        '3aVqUHYvx4Fp6NtYmYi5KgvrSvvMrkkW2Ww3EHgYS9qtKqjmkUoXNdJLGrQthXfCmac9Vfmez7cywcUHCot6JvWd',
      recipientWallet: '4SQfhJ4uAs8LJhgZerfbpH2vrmKrp3WJGJfSTq8qpqtx',
    },
    {
      label: 'Multi-Recipient Tx',
      tag: 'Auto-Prompt Picker',
      signature:
        '4tkkhk4V7cXbsEMdPjPZw9cq8NJ3kWKVYAN4PWUFmp6HTM3RW5eMgX8VtLtbqrhF4wnNZpMnu7C8KNKpfEDQDUU8',
      recipientWallet: '',
    },
  ];

  protected readonly formatTokenUi = formatTokenUi;
  protected readonly shortAddress = shortAddress;

  ngOnInit(): void {
    this.api
      .getExamples()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (list) => {
          if (list.length > 0) {
            this.examples.set(list);
          }
        },
        error: () => {
          // Keep fallback metadata if backend examples request fails transiently
        },
      });

    combineLatest([this.route.paramMap, this.route.queryParamMap])
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(([params, query]) => {
        const slug = params.get('slug');
        const querySig = query.get('sig');
        const queryWallet = query.get('wallet') ?? '';

        if (slug) {
          const matched =
            this.examples().find((e) => e.slug === slug) ??
            FALLBACK_EXAMPLES.find((e) => e.slug === slug);
          if (matched) {
            this.activeSlug.set(matched.slug);
            this.signatureInput = matched.signature;
            this.walletInput = matched.recipientWallet;
            this.runEvaluation(matched.signature, matched.recipientWallet);
            return;
          }
        }

        if (querySig) {
          this.activeSlug.set(null);
          this.signatureInput = querySig;
          this.walletInput = queryWallet;
          this.runEvaluation(querySig, queryWallet);
          return;
        }

        // Default `/` landing view: immediately evaluate Case 1 live so the side-by-side trap study is live on arrival
        const defaultCase = this.examples()[0] ?? FALLBACK_EXAMPLES[0];
        this.activeSlug.set(defaultCase.slug);
        this.signatureInput = defaultCase.signature;
        this.walletInput = defaultCase.recipientWallet;
        this.runEvaluation(defaultCase.signature, defaultCase.recipientWallet);
      });
  }

  onSubmit(): void {
    const sig = this.signatureInput.trim();
    const wallet = this.walletInput.trim();
    this.activeSlug.set(null);
    if (!sig) {
      this.errorState.set({
        code: 'INVALID_INPUT',
        message: 'Paste a Solana transaction signature to evaluate.',
      });
      return;
    }

    const currentSig = this.route.snapshot.queryParamMap.get('sig') ?? '';
    const currentWallet = this.route.snapshot.queryParamMap.get('wallet') ?? '';
    const isCaseRoute = this.route.snapshot.paramMap.has('slug');

    if (!isCaseRoute && currentSig === sig && currentWallet === wallet) {
      this.runEvaluation(sig, wallet);
      return;
    }

    this.router.navigate(['/'], {
      queryParams: wallet ? { sig, wallet } : { sig },
    });
  }

  loadChip(chip: QuickTryChip): void {
    this.activeSlug.set(chip.slug ?? null);
    this.signatureInput = chip.signature;
    this.walletInput = chip.recipientWallet ?? '';
    this.router.navigate(['/'], {
      queryParams: this.walletInput
        ? { sig: this.signatureInput, wallet: this.walletInput }
        : { sig: this.signatureInput },
    });
  }

  selectRecipientChoice(signature: string, wallet: string): void {
    this.signatureInput = signature;
    this.walletInput = wallet;
    this.activeSlug.set(null);
    this.router.navigate(['/'], {
      queryParams: { sig: signature, wallet },
    });
  }

  get activeExample(): CuratedExampleCase | null {
    const slug = this.activeSlug();
    if (!slug) return null;
    return this.examples().find((e) => e.slug === slug) ?? null;
  }

  clearForm(): void {
    this.activeEvalSub?.unsubscribe();
    this.loading.set(false);
    this.signatureInput = '';
    this.walletInput = '';
    this.activeSlug.set(null);
    this.workpaper.set(null);
    this.errorState.set(null);
    this.selectionPrompt.set(null);
  }

  private runEvaluation(signature: string, recipientWallet?: string): void {
    this.activeEvalSub?.unsubscribe();
    this.loading.set(true);
    this.errorState.set(null);
    this.selectionPrompt.set(null);

    this.activeEvalSub = this.api
      .evaluate(signature, recipientWallet)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
      next: (res) => {
        this.loading.set(false);
        if (res.kind === 'WORKPAPER') {
          this.workpaper.set(res);
          this.selectionPrompt.set(null);
        } else {
          this.workpaper.set(null);
          this.selectionPrompt.set(res);
        }
      },
      error: (err: unknown) => {
        this.loading.set(false);
        this.workpaper.set(null);
        this.selectionPrompt.set(null);
        if (err instanceof HttpErrorResponse) {
          const body = err.error as Partial<ApiErrorResponse> | null;
          if (body?.error?.code && body?.error?.message) {
            this.errorState.set({
              code: body.error.code,
              message: body.error.message,
            });
            return;
          }
          this.errorState.set({
            code: 'UPSTREAM_ERROR',
            message: `Request failed (HTTP ${err.status}). The valuation service is currently unreachable; please retry shortly.`,
          });
          return;
        }
        this.errorState.set({
          code: 'UPSTREAM_ERROR',
          message: 'Unexpected network error while evaluating transaction.',
        });
      },
    });
  }
}
