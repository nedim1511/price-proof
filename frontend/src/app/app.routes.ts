import { Routes } from '@angular/router';
import { AppShellComponent } from './layout/app-shell/app-shell';
import { CasesPageComponent } from './pages/cases-page/cases-page';
import { EvaluatePageComponent } from './pages/evaluate-page/evaluate-page';
import { LandingPageComponent } from './pages/landing-page/landing-page';
import { MethodologyPageComponent } from './pages/methodology-page/methodology-page';

export const routes: Routes = [
  { path: '', component: LandingPageComponent, pathMatch: 'full' },
  {
    path: 'app',
    component: AppShellComponent,
    children: [
      { path: '', redirectTo: 'evaluate', pathMatch: 'full' },
      { path: 'evaluate', component: EvaluatePageComponent },
      { path: 'cases', component: CasesPageComponent },
      { path: 'cases/:slug', component: EvaluatePageComponent },
      { path: 'methodology', component: MethodologyPageComponent },
    ],
  },
  // Preserve backward compatibility for legacy /case/:slug links
  { path: 'case/:slug', redirectTo: 'app/cases/:slug', pathMatch: 'full' },
  { path: '**', redirectTo: '' },
];
