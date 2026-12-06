import { CommonModule } from '@angular/common';
import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';

@Component({
  selector: 'app-shell',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink, RouterLinkActive, RouterOutlet],
  templateUrl: './app-shell.html',
  styleUrl: './app-shell.css',
})
export class AppShellComponent {
  private readonly router = inject(Router);

  readonly sidebarOpen = signal<boolean>(false);
  quickSig = '';

  toggleSidebar(): void {
    this.sidebarOpen.update((v) => !v);
  }

  closeSidebar(): void {
    this.sidebarOpen.set(false);
  }

  onQuickSearch(): void {
    const sig = this.quickSig.trim();
    if (!sig) return;
    this.quickSig = '';
    this.closeSidebar();
    this.router.navigate(['/app/evaluate'], { queryParams: { sig } });
  }
}
