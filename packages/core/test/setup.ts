import '@testing-library/jest-dom/vitest';
import { afterEach } from 'vitest';
import { resetTooltipCoordination } from '../src/internal/tooltip-coordination';

// "One tooltip-like overlay at a time" is module state: a tooltip or a hint left shown by a test, or the skip window of
// one that went, must not reach the next test (its first hint would open with no delay).
afterEach(() => resetTooltipCoordination());
