import { Platform } from 'react-native';
import Purchases, { LOG_LEVEL, type CustomerInfo, type PurchasesPackage } from 'react-native-purchases';

export const PRO_ENTITLEMENT_ID = 'pro';
const googleApiKey = process.env.EXPO_PUBLIC_REVENUECAT_GOOGLE_API_KEY?.trim() ?? '';
let configuredFor = '';

export type SubscriptionSnapshot = {
  configured: boolean;
  isPro: boolean;
  package: PurchasesPackage | null;
  priceText: string;
};

function hasPro(info: CustomerInfo): boolean {
  return Boolean(info.entitlements.active[PRO_ENTITLEMENT_ID]);
}

export async function loadSubscription(userId: string): Promise<SubscriptionSnapshot> {
  if (Platform.OS !== 'android' || !googleApiKey) return { configured: false, isPro: false, package: null, priceText: '' };
  if (!configuredFor) {
    if (__DEV__) await Purchases.setLogLevel(LOG_LEVEL.DEBUG);
    Purchases.configure({ apiKey: googleApiKey, appUserID: userId });
    configuredFor = userId;
  } else if (configuredFor !== userId) {
    await Purchases.logIn(userId);
    configuredFor = userId;
  }
  const [info, offerings] = await Promise.all([Purchases.getCustomerInfo(), Purchases.getOfferings()]);
  const currentPackage = offerings.current?.availablePackages[0] ?? null;
  return { configured: true, isPro: hasPro(info), package: currentPackage, priceText: currentPackage?.product.priceString ?? '' };
}

export async function purchasePro(aPackage: PurchasesPackage): Promise<boolean> {
  const result = await Purchases.purchasePackage(aPackage);
  return hasPro(result.customerInfo);
}

export async function restorePro(): Promise<boolean> {
  return hasPro(await Purchases.restorePurchases());
}
