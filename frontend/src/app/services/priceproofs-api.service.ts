import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, map } from 'rxjs';
import {
  CuratedExampleCase,
  EvaluateResponse,
} from '../models/workpaper.models';

@Injectable({ providedIn: 'root' })
export class PriceproofsApiService {
  private readonly http = inject(HttpClient);
  private readonly apiBase = '';

  getExamples(): Observable<CuratedExampleCase[]> {
    return this.http
      .get<{ examples: CuratedExampleCase[] }>(`${this.apiBase}/api/examples`)
      .pipe(map((res) => res.examples));
  }

  evaluate(signature: string, recipientWallet?: string): Observable<EvaluateResponse> {
    const body: { signature: string; recipientWallet?: string } = {
      signature: signature.trim(),
    };
    const trimmedWallet = recipientWallet?.trim();
    if (trimmedWallet) {
      body.recipientWallet = trimmedWallet;
    }
    return this.http.post<EvaluateResponse>(`${this.apiBase}/api/evaluate`, body);
  }
}
