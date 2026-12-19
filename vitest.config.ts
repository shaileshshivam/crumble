import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    setupFiles: ['./test/setup.js'],
    include: ['app/**/*.test.{js,ts}', 'src/**/*.test.{ts,tsx}'],
    coverage: {
      provider: 'v8',
      include: ['src/**', 'app/**'],
      exclude: ['**/*.test.*', 'src/test/**', 'src/main.tsx', 'src/theme-init.ts', 'src/**/*.d.ts'],
      reporter: ['text-summary', 'html'],
      // A floor, not a target: fails the run if coverage drops.
      thresholds: { statements: 85, branches: 78, functions: 75, lines: 85 }
    }
  }
});
