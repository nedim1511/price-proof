import { HttpErrorResponse } from '@angular/common/http';
import { CommonModule } from '@angular/common';
import { Component, DestroyRef, OnInit, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { Subscription, combineLatest } from 'rxjs';
import { WorkpaperViewComponent } from '../../components/workpaper-view/workpaper-view';
import { FALLBACK_EXAMPLES } from '../../data/examples.data';
import {
  ApiErrorResponse,
  AssetKind,
  CuratedExampleCase,
  RecipientSelectionResponse,
  ValuationWorkpaper,
} from '../../models/workpaper.models';
import { PriceproofsApiService } from '../../services/priceproofs-api.service';
import { formatTokenUi, shortAddress } from '../../utils/formatters';

@Component({
  selector: 'app-evaluate-page',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink, WorkpaperViewComponent],
  templateUrl: './evaluate-page.html',
  styleUrl: './evaluate-page.css',
})
export class EvaluatePageComponent implements OnInit {
  private readonly api = inject(PriceproofsApiService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  private activeEvalSub: Subscription | null = null;

  readonly examples = signal<CuratedExampleCase[]>(FALLBACK_EXAMPLES);
  readonly activeCase = signal<CuratedExampleCase | null>(null);

  signatureInput = '';
  walletInput = '';
  mintInput = '';
  assetKindInput: AssetKind | undefined = undefined;
  formError = '';

  readonly loading = signal<boolean>(false);
  readonly workpaper = signal<ValuationWorkpaper | null>(null);
  readonly selectionPrompt = signal<RecipientSelectionResponse | null>(null);
  readonly errorState = signal<{ code: string; message: string } | null>(null);

  protected readonly formatTokenUi = formatTokenUi;
  protected readonly shortAddress = shortAddress;

  get hasActiveResult(): boolean {
    return (
      this.loading() ||
      this.workpaper() !== null ||
      this.selectionPrompt() !== null ||
      this.errorState() !== null
    );
  }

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
          // Keep fallback examples
        },
      });

    combineLatest([this.route.paramMap, this.route.queryParamMap])
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(([params, query]) => {
        const slug = params.get('slug');
        const querySig = query.get('sig');
        const queryWallet = query.get('wallet') ?? '';
        const queryMint = query.get('mint') ?? '';
        const rawKind = query.get('kind');
        const queryKind: AssetKind | undefined =
          rawKind === 'native' || rawKind === 'spl' ? rawKind : undefined;

        if (slug) {
          const matched =
            this.examples().find((e) => e.slug === slug) ??
            FALLBACK_EXAMPLES.find((e) => e.slug === slug);
          if (matched) {
            this.activeCase.set(matched);
            this.signatureInput = matched.signature;
            this.walletInput = matched.recipientWallet;
            this.mintInput = '';
            this.assetKindInput = undefined;
            this.formError = '';
            this.runEvaluation(matched.signature, matched.recipientWallet);
            return;
          }
        }

        if (querySig) {
          this.activeCase.set(null);
          this.signatureInput = querySig;
          this.walletInput = queryWallet;
          this.mintInput = queryMint;
          this.assetKindInput = queryKind;
          this.formError = '';
          this.runEvaluation(querySig, queryWallet, queryMint, queryKind);
          return;
        }

        // Clean idle evaluator state (one focused form per screen)
        this.resetToForm();
      });
  }

  onSubmit(): void {
    const sig = this.signatureInput.trim();
    const wallet = this.walletInput.trim();
    if (!sig) {
      this.formError = 'Paste a Solana transaction signature to evaluate.';
      return;
    }
    this.formError = '';
    this.router.navigate(['/app/evaluate'], {
      queryParams: wallet ? { sig, wallet } : { sig },
    });
  }

  selectRecipientChoice(
    signature: string,
    wallet: string,
    mint?: string,
    assetKind?: AssetKind
  ): void {
    const queryParams: Record<string, string> = { sig: signature, wallet };
    if (mint) queryParams['mint'] = mint;
    if (assetKind) queryParams['kind'] = assetKind;
    this.router.navigate(['/app/evaluate'], { queryParams });
  }

  onSwitchLeg(leg: { wallet: string; mint: string; assetKind?: AssetKind }): void {
    const sig = this.workpaper()?.tx.signature ?? this.signatureInput.trim();
    if (!sig) return;
    const queryParams: Record<string, string> = { sig, wallet: leg.wallet, mint: leg.mint };
    if (leg.assetKind) queryParams['kind'] = leg.assetKind;
    this.router.navigate(['/app/evaluate'], { queryParams });
  }

  startNewEvaluation(): void {
    this.router.navigate(['/app/evaluate']);
  }

  retryCurrent(): void {
    const sig = this.signatureInput.trim();
    if (sig) {
      this.runEvaluation(
        sig,
        this.walletInput.trim() || undefined,
        this.mintInput.trim() || undefined,
        this.assetKindInput
      );
    } else {
      this.startNewEvaluation();
    }
  }

  private resetToForm(): void {
    this.activeEvalSub?.unsubscribe();
    this.loading.set(false);
    this.activeCase.set(null);
    this.workpaper.set(null);
    this.selectionPrompt.set(null);
    this.errorState.set(null);
    this.signatureInput = '';
    this.walletInput = '';
    this.mintInput = '';
    this.assetKindInput = undefined;
    this.formError = '';
  }

  private runEvaluation(
    signature: string,
    recipientWallet?: string,
    mint?: string,
    assetKind?: AssetKind
  ): void {
    this.activeEvalSub?.unsubscribe();
    this.loading.set(true);
    this.errorState.set(null);
    this.selectionPrompt.set(null);
    this.workpaper.set(null);

    this.activeEvalSub = this.api
      .evaluate(signature, recipientWallet, mint, assetKind)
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
