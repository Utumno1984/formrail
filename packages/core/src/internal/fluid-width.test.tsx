import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Divider } from '../divider/Divider';
import { ProgressBar } from '../progress-bar/ProgressBar';
import { Skeleton } from '../skeleton/Skeleton';
import { fluidWidth } from './fluid-width';

describe('fluidWidth', () => {
  it.each([undefined, '', ' ', 'auto', ' auto ', '100%', '40%', 'calc(100% - 8px)', 'min(100%, 80px)'])('%j is fluid', (width) => {
    expect(fluidWidth(width)).toBe('');
  });
  it.each([0, 80, '80px', '10rem', '50vw', 'var(--auto)', 'max-content'])('%j is a width of its own', (width) => {
    expect(fluidWidth(width)).toBeUndefined();
  });
});

describe('data-rop-fluid', () => {
  const name = { 'aria-label': 'Progress', value: 40 };
  it.each([
    ['text skeleton', <Skeleton />],
    ['text skeleton, percentage', <Skeleton width="40%" />],
    ['text skeleton, percentage in style', <Skeleton style={{ width: '40%' }} />],
    ['text skeleton, max-width', <Skeleton style={{ maxWidth: 120 }} />],
    ['text skeleton, min-width', <Skeleton style={{ minWidth: 40 }} />],
    ['rect skeleton', <Skeleton variant="rect" />],
    ['rect skeleton, percentage', <Skeleton variant="rect" width="50%" />],
    ['circle skeleton, percentage', <Skeleton variant="circle" width="50%" />],
    ['bar', <ProgressBar {...name} />],
    ['bar with a label', <ProgressBar value={40} label="Copying" />],
    ['bar, percentage', <ProgressBar {...name} style={{ width: '50%' }} />],
    ['divider', <Divider />],
    ['decorative divider', <Divider decorative />],
  ])('%s: marked', (_, node) => {
    expect(render(node).container.querySelectorAll('[data-rop-fluid=""]')).toHaveLength(1);
  });

  it.each([
    ['text skeleton, prop', <Skeleton width={80} />],
    ['text skeleton, the prop wins over style', <Skeleton width={80} style={{ width: '40%' }} />],
    ['text skeleton, style', <Skeleton style={{ width: 80 }} />],
    ['rect skeleton with a percentage elsewhere in style', <Skeleton variant="rect" width={80} style={{ borderRadius: '50%' }} />],
    ['circle skeleton', <Skeleton variant="circle" />],
    ['bar, style', <ProgressBar {...name} style={{ width: 60 }} />],
    ['divider, style', <Divider style={{ width: 80 }} />],
    ['vertical divider', <Divider orientation="vertical" />],
    ['vertical decorative divider', <Divider orientation="vertical" decorative />],
  ])('%s: not marked', (_, node) => {
    expect(render(node).container.querySelector('[data-rop-fluid]')).toBeNull();
  });
});
