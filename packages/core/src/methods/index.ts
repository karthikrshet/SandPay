// The catalogue of payment methods SandPay emulates, with the sub-options a customer can
// pick for each. Providers map these to their own wire names (PhonePe paymentMode,
// Cashfree payment_group, PayU mode, Paytm PAYMENTMODE).
import type { CardType, PaymentMethod, UpiFlow } from '../entities/index.ts';

export const PAYMENT_METHODS: readonly PaymentMethod[] = ['upi', 'card', 'netbanking', 'wallet', 'emi', 'cardless_emi', 'paylater', 'bank_transfer', 'app'];

export const isPaymentMethod = (value: unknown): value is PaymentMethod => typeof value === 'string' && (PAYMENT_METHODS as readonly string[]).includes(value);

export const METHOD_LABELS: Record<PaymentMethod, string> = {
  upi: 'UPI',
  card: 'Card',
  netbanking: 'Netbanking',
  wallet: 'Wallet',
  emi: 'Card EMI',
  cardless_emi: 'Cardless EMI',
  paylater: 'Pay Later',
  bank_transfer: 'Bank transfer',
  app: 'Apps',
};

export const UPI_FLOWS: readonly UpiFlow[] = ['intent', 'collect', 'qr'];
export const CARD_TYPES: readonly CardType[] = ['credit', 'debit', 'prepaid'];
export const CARD_NETWORKS = ['Visa', 'MasterCard', 'RuPay', 'American Express', 'Diners Club'] as const;

export const BANKS = [
  ['HDFC', 'HDFC Bank'],
  ['ICIC', 'ICICI Bank'],
  ['SBIN', 'State Bank of India'],
  ['UTIB', 'Axis Bank'],
  ['KKBK', 'Kotak Mahindra Bank'],
  ['YESB', 'Yes Bank'],
  ['PUNB_R', 'Punjab National Bank'],
  ['BARB_R', 'Bank of Baroda'],
  ['IDFB', 'IDFC FIRST Bank'],
  ['INDB', 'IndusInd Bank'],
] as const;

export const WALLETS = [
  ['paytm', 'Paytm'],
  ['phonepe', 'PhonePe'],
  ['amazonpay', 'Amazon Pay'],
  ['mobikwik', 'MobiKwik'],
  ['freecharge', 'Freecharge'],
  ['airtelmoney', 'Airtel Payments Bank'],
  ['jiomoney', 'JioMoney'],
] as const;

export const PAYLATER_PROVIDERS = [
  ['lazypay', 'LazyPay'],
  ['simpl', 'Simpl'],
  ['icic', 'ICICI PayLater'],
  ['hdfc', 'HDFC FlexiPay'],
  ['getsimpl', 'Simpl Pay-in-3'],
] as const;

export const CARDLESS_EMI_PROVIDERS = [
  ['zestmoney', 'ZestMoney'],
  ['earlysalary', 'Fibe (EarlySalary)'],
  ['hdfc', 'HDFC Cardless EMI'],
  ['icic', 'ICICI Cardless EMI'],
  ['kkbk', 'Kotak Cardless EMI'],
] as const;

export const APP_PROVIDERS = [
  ['cred', 'CRED Pay'],
  ['twid', 'Twid'],
] as const;

export const BANK_TRANSFER_MODES = ['NEFT', 'RTGS', 'IMPS'] as const;

export const EMI_TENURES = [3, 6, 9, 12, 18, 24] as const;
