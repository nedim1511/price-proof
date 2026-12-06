import { Routes } from '@angular/router';
import { HomePageComponent } from './pages/home-page/home-page';

export const routes: Routes = [
  { path: '', component: HomePageComponent },
  { path: 'case/:slug', component: HomePageComponent },
  { path: '**', redirectTo: '' },
];
