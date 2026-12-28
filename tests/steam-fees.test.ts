import { describe, expect, it } from 'vitest';
import {
  calculateBuyerPaysFromSellerReceives,
  calculateFeeAmount,
  calculateSellerReceivesFromBuyerPays,
} from '../src/shared/steam-fees';

describe('steam-fees', () => {
  it('calculates minimum 1-cent fees when percent > 0', () => {
    expect(calculateFeeAmount(1, 0.05)).toBe(1);
    expect(calculateFeeAmount(1, 0.1)).toBe(1);
    expect(calculateFeeAmount(0, 0.1)).toBe(0);
    expect(calculateFeeAmount(100, 0)).toBe(0);
  });

  it('computes buyer pays from seller receives (15% CS2 fee split)', () => {
    const minItem = calculateBuyerPaysFromSellerReceives(1, 0.1, 0.05);
    expect(minItem).toEqual({
      sellerReceives: 1,
      steamFee: 1,
      publisherFee: 1,
      totalFee: 2,
      buyerPays: 3,
    });

    const oneDollar = calculateBuyerPaysFromSellerReceives(100, 0.1, 0.05);
    expect(oneDollar.steamFee).toBe(5);
    expect(oneDollar.publisherFee).toBe(10);
    expect(oneDollar.buyerPays).toBe(115);

    const fifteen = calculateBuyerPaysFromSellerReceives(1500, 0.1, 0.05);
    expect(fifteen.steamFee).toBe(75);
    expect(fifteen.publisherFee).toBe(150);
    expect(fifteen.buyerPays).toBe(1725);
  });

  it('handles zero publisher fee properly', () => {
    const bd = calculateBuyerPaysFromSellerReceives(1000, 0, 0.05);
    expect(bd.publisherFee).toBe(0);
    expect(bd.steamFee).toBe(50);
    expect(bd.buyerPays).toBe(1050);
  });

  it('inverts buyer pays accurately across edge cases', () => {
    expect(calculateSellerReceivesFromBuyerPays(0).sellerReceives).toBe(0);
    expect(calculateSellerReceivesFromBuyerPays(2).sellerReceives).toBe(0);
    expect(calculateSellerReceivesFromBuyerPays(3).sellerReceives).toBe(1);

    const targets = [3, 4, 10, 15, 50, 99, 100, 115, 250, 1000, 1500, 9999, 100000];
    for (const target of targets) {
      const inv = calculateSellerReceivesFromBuyerPays(target, 0.1, 0.05);
      const check = calculateBuyerPaysFromSellerReceives(inv.sellerReceives, 0.1, 0.05);
      const next = calculateBuyerPaysFromSellerReceives(inv.sellerReceives + 1, 0.1, 0.05);
      expect(check.buyerPays).toBeLessThanOrEqual(target);
      expect(next.buyerPays).toBeGreaterThan(target);
    }
  });
});
