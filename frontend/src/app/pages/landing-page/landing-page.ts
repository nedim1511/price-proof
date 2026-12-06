import { CommonModule } from '@angular/common';
import { Component, OnInit, inject } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { FALLBACK_EXAMPLES } from '../../data/examples.data';

@Component({
  selector: 'app-landing-page',
  standalone: true,
  imports: [CommonModule, RouterLink],
  templateUrl: './landing-page.html',
  styleUrl: './landing-page.css',
})
export class LandingPageComponent implements OnInit {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);

  readonly examples = FALLBACK_EXAMPLES;

  ngOnInit(): void {
    const sig = this.route.snapshot.queryParamMap.get('sig');
    if (sig) {
      const wallet = this.route.snapshot.queryParamMap.get('wallet');
      this.router.navigate(['/app/evaluate'], {
        queryParams: wallet ? { sig, wallet } : { sig },
        replaceUrl: true,
      });
    }
  }
}
