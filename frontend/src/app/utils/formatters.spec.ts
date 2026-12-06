import {
  formatDurationSeconds,
  formatTokenUi,
  formatUsdPrice,
  formatUsdValue,
} from './formatters';

describe('formatters', () => {
  it('formats standard, sub-cent, and ultra-small token prices without returning "$0."', () => {
    expect(formatUsdPrice(null)).toBe('—');
    expect(formatUsdPrice(1.2345)).toBe('$1.2345');
    expect(formatUsdPrice(0.9999996)).toBe('$1.00');
    expect(formatUsdPrice(0.014072)).toBe('$0.014072');
    expect(formatUsdPrice(0.0018362097)).toBe('$0.0018362');
    expect(formatUsdPrice(0.00018413935)).toBe('$0.000184139');
    expect(formatUsdPrice(1.5e-13)).toBe('$0.00000000000015');
    expect(formatUsdPrice(1.25e-17)).toContain('e-17');
  });

  it('never fabricates $0 for null USD values', () => {
    expect(formatUsdValue(null)).toBe('—');
    expect(formatUsdValue(undefined)).toBe('—');
    expect(formatUsdValue(207.431)).toBe('$207.43');
  });

  it('formats durations across seconds, minutes, hours, and days', () => {
    expect(formatDurationSeconds(20)).toBe('20s');
    expect(formatDurationSeconds(213)).toBe('3m 33s');
    expect(formatDurationSeconds(3660)).toBe('1h 1m');
    expect(formatDurationSeconds(90_000)).toBe('1d 1h');
  });

  it('formats integer and decimal token strings safely', () => {
    expect(formatTokenUi('112966.829')).toBe('112,966.829');
    expect(formatTokenUi('10000000')).toBe('10,000,000');
    expect(formatTokenUi('not-a-number')).toBe('not-a-number');
  });
});
