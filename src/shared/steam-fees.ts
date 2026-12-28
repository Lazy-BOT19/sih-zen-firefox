export interface FeeBreakdown {
  sellerReceives: number;
  steamFee: number;
  publisherFee: number;
  totalFee: number;
  buyerPays: number;
}

/**
 * Matches Valve's economy_common.js CalculateFeeAmount logic.
 * Each fee component is floored in minor units with a minimum of 1 cent when feePercent > 0.
 */
export function calculateFeeAmount(receiveAmountCents: number, feePercent: number): number {
  if (receiveAmountCents <= 0 || feePercent <= 0) {
    return 0;
  }
  return Math.max(1, Math.floor(receiveAmountCents * feePercent));
}

/**
 * Given what the seller receives (in minor units / cents), compute the exact
 * Steam fee, publisher fee, and total buyer-pays price.
 */
export function calculateBuyerPaysFromSellerReceives(
  sellerReceivesCents: number,
  publisherFeePercent = 0.1,
  steamFeePercent = 0.05,
): FeeBreakdown {
  const net = Math.max(0, Math.floor(sellerReceivesCents));
  if (net === 0) {
    return {
      sellerReceives: 0,
      steamFee: 0,
      publisherFee: 0,
      totalFee: 0,
      buyerPays: 0,
    };
  }
  const steamFee = calculateFeeAmount(net, steamFeePercent);
  const publisherFee = calculateFeeAmount(net, publisherFeePercent);
  const totalFee = steamFee + publisherFee;
  return {
    sellerReceives: net,
    steamFee,
    publisherFee,
    totalFee,
    buyerPays: net + totalFee,
  };
}

/**
 * Given the buyer-pays price (in minor units / cents), compute the highest
 * seller-receives amount such that its buyerPays <= targetBuyerPaysCents,
 * matching Valve's CalculateAmountToSendForDesiredReceivedAmount inverse.
 */
export function calculateSellerReceivesFromBuyerPays(
  buyerPaysCents: number,
  publisherFeePercent = 0.1,
  steamFeePercent = 0.05,
): FeeBreakdown {
  const target = Math.max(0, Math.floor(buyerPaysCents));
  const minFee = (steamFeePercent > 0 ? 1 : 0) + (publisherFeePercent > 0 ? 1 : 0);
  if (target <= minFee) {
    return {
      sellerReceives: 0,
      steamFee: 0,
      publisherFee: 0,
      totalFee: 0,
      buyerPays: 0,
    };
  }

  let estimated = Math.max(1, Math.floor(target / (1 + steamFeePercent + publisherFeePercent)));

  // Step down if overestimate exceeded target.
  while (
    estimated > 1 &&
    calculateBuyerPaysFromSellerReceives(estimated, publisherFeePercent, steamFeePercent)
      .buyerPays > target
  ) {
    estimated -= 1;
  }

  // Step up if a higher seller net still fits within target buyer price.
  while (
    calculateBuyerPaysFromSellerReceives(estimated + 1, publisherFeePercent, steamFeePercent)
      .buyerPays <= target
  ) {
    estimated += 1;
  }

  return calculateBuyerPaysFromSellerReceives(estimated, publisherFeePercent, steamFeePercent);
}
