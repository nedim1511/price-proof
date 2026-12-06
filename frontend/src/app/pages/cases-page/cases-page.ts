import { CommonModule } from '@angular/common';
import { Component, DestroyRef, OnInit, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { EDGE_CASE_PROBES, FALLBACK_EXAMPLES } from '../../data/examples.data';
import { CuratedExampleCase } from '../../models/workpaper.models';
import { PriceproofsApiService } from '../../services/priceproofs-api.service';

@Component({
  selector: 'app-cases-page',
  standalone: true,
  imports: [CommonModule, RouterLink],
  templateUrl: './cases-page.html',
  styleUrl: './cases-page.css',
})
export class CasesPageComponent implements OnInit {
  private readonly api = inject(PriceproofsApiService);
  private readonly destroyRef = inject(DestroyRef);

  readonly examples = signal<CuratedExampleCase[]>(FALLBACK_EXAMPLES);
  readonly probes = EDGE_CASE_PROBES;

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
          // Keep static fallback metadata
        },
      });
  }
}
