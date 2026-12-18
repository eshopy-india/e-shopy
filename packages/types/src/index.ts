// ============================================================
// ornate - Shared Type Definitions
// ============================================================

// ---- User & Auth ----
export type UserRole =
  | 'customer'
  | 'support'
  | 'catalog_manager'
  | 'inventory_manager'
  | 'order_manager'
  | 'finance_manager'
  | 'admin'
  | 'super_admin'
  | 'seller'
  | 'store'
  | 'delivery_partner'
  | 'taxi_partner';

export interface JwtPayload {
  userId: string;
  email: string;
  role: UserRole;
  sellerId?: string;
  storeId?: string;
  deliveryPartnerId?: string;
  taxiPartnerId?: string;
  sessionId?: string;
  categoryId?: string;
  categoryIds?: string[];
  subcategoryId?: string;
  subcategoryIds?: string[];
  assignAllSubcategories?: boolean;
  iat: number;
  exp: number;
}

export interface PublicUser {
  id: string;
  customerId?: string;
  customer_id?: string;
  email: string;
  name: string;
  fullName?: string;
  phone?: string;
  mobileNumber?: string;
  username?: string;
  role: UserRole;
  level?: number;
  token?: number;
  referralCode?: string;
  referralName?: string;
  referralType?: 'vendor' | 'customer';
  vendor_id?: string | null;
  vendor_name?: string | null;
  country?: string;
  state?: string;
  city?: string;
  pincode?: string;
  gender?: 'male' | 'female' | 'other' | 'prefer_not_to_say';
  avatar?: string;
  profilePicture?: string;
  emailVerified: boolean;
  isEmailVerified?: boolean;
  walletBalance?: number;
  createdAt: string;
}

// ---- Pricing ----
/**
 * All monetary values are stored as integers in the smallest
 * currency unit (paise for INR). Divide by 100 for display.
 */
export interface ProductPricing {
  mrp: number;
  sellingPrice: number;
  dealPrice: number | null;
  deal: DealConfig | null;
}

export interface DealConfig {
  isActive: boolean;
  startDate: string;
  endDate: string;
  maxQtyPerOrder: number | null;
}

export interface ApplicablePrice {
  applicablePrice: number;
  mrp: number;
  sellingPrice: number;
  dealPrice: number | null;
  dealActive: boolean;
  savingsAmount: number;
  savingsPercent: number;
}

// NOTE: inwardPrice and GST breakdown fields are intentionally OMITTED from all public types.
// Only use InternalProductPricing within trusted backend/admin contexts.
export interface InternalProductPricing extends ProductPricing {
  inwardPrice: number;
  baseSellingPrice?: number | null;
  gstRate?: number | null;
  gstAmount?: number | null;
  baseDealPrice?: number | null;
  dealGstAmount?: number | null;
  gstIncludedInInput?: boolean;
}

// ---- Category ----
export interface Category {
  id: string;
  _id?: string;
  name: string;
  slug: string;
  description?: string;
  image?: string;
  parent?: string | null;
  parentId?: string | null;
  ancestors: Array<{ id: string; name: string; slug: string }>;
  order: number;
  isActive: boolean;
  isSellerAssigned?: boolean;
  assignedSellers?: Array<{ sellerId: string; storeId?: string; name: string }>;
  children?: Category[];
  productCount?: number;
  seoTitle?: string;
  seoDescription?: string;
  createdAt: string;
  updatedAt: string;
}

// ---- Product ----
export type ProductStatus = 'draft' | 'active' | 'archived' | 'inactive';

export interface ProductImage {
  id: string;
  url: string;
  alt?: string;
  order: number;
}

export interface ProductAttribute {
  key: string;
  value: string;
}

export interface ProductVariant {
  id: string;
  sku: string;
  attributes: ProductAttribute[];
  specifications?: ProductAttribute[];
  stock: number;
  mrpOverride?: number | null;
  sellingPriceOverride?: number | null;
  images?: string[];
}

// Public product (what customers see)
export interface PublicProduct {
  id: string;
  name: string;
  slug: string;
  sku: string;
  brand?: string;
  shortDescription?: string;
  longDescription?: string;
  categoryId: string;
  categoryName: string;
  subcategoryId?: string;
  subcategoryName?: string;
  images: ProductImage[];
  pricing: ApplicablePrice;
  stock: number;
  assignedStock?: number;
  unassignedStock?: number;
  assignmentStatus?: 'assigned' | 'partially_assigned' | 'unassigned';
  attributes: ProductAttribute[];
  variants: ProductVariant[];
  status: ProductStatus;
  isPublished: boolean;
  isFeatured?: boolean;
  seoTitle?: string;
  seoDescription?: string;
  netQuantity?: string;
  weight?: number;
  dimensions?: { l: number; w: number; h: number };
  sellerId?: string;
  sellerName?: string;
  storeId?: string;
  storeName?: string;
  createdAt: string;
  updatedAt: string;
}

// Admin product (includes internal pricing, editable fields)
export interface AdminProduct extends Omit<PublicProduct, 'pricing'> {
  pricing: InternalProductPricing & ApplicablePrice;
  lowStockThreshold: number;
  taxClass?: string;
}

// ---- Cart ----
export interface CartItem {
  id: string;
  productId: string;
  variantId?: string | null;
  productName: string;
  productSlug: string;
  productImage?: string;
  sku: string;
  quantity: number;
  unitApplicablePrice: number;
  unitMrp: number;
  lineTotal: number;
}

export interface Cart {
  id: string;
  items: CartItem[];
  couponCode?: string | null;
  couponDiscount: number;
  subtotal: number;
  shippingCharge: number;
  tax: number;
  grandTotal: number;
}

// ---- Order ----
export type PaymentStatus =
  | 'pending'
  | 'paid'
  | 'failed'
  | 'refunded'
  | 'partially_refunded';

export type FulfilmentStatus =
  | 'pending'
  | 'confirmed'
  | 'processing'
  | 'packed'
  | 'shipped'
  | 'delivered'
  | 'cancelled'
  | 'return_requested'
  | 'returned';

export type SellerAcceptanceStatus = 'pending' | 'accepted' | 'rejected';

export interface ShadowfaxTrackingEvent {
  created?: string;
  location?: string;
  status_id?: string;
  status?: string;
  remarks?: string;
  awb_number?: string;
}

export interface ShadowfaxDetails {
  awbNumber: string;
  orderId?: number | string;
  clientOrderId?: string;
  status?: string;
  statusDisplay?: string;
  destinationHub?: string;
  sortCode?: string;
  labelUrl?: string;
  pickupPincode?: string;
  deliveryPincode?: string;
  bookedAt?: string;
  trackingDetails?: ShadowfaxTrackingEvent[];
  lastTrackingSync?: string;
  rawResponse?: any;
}

export interface OrderItem {
  productId: string;
  variantId?: string | null;
  name: string;
  sku: string;
  image?: string;
  categoryId?: string;
  categoryName?: string;
  subcategoryId?: string;
  subcategoryName?: string;
  sellerId?: string;
  sellerName?: string;
  storeId?: string;
  storeName?: string;
  itemStatus?: 'pending' | 'confirmed' | 'packed' | 'dispatched' | 'delivered' | 'cancelled';
  sellerAcceptanceStatus?: SellerAcceptanceStatus;
  sellerRejectionReason?: string;
  sellerAcceptedAt?: string;
  sellerRejectedAt?: string;
  courierName?: string;
  trackingNumber?: string;
  dispatchedAt?: string;
  deliveredAt?: string;
  quantity: number;
  unitMrp: number;
  unitSellingPrice: number;
  unitApplicablePrice: number;
  discount: number;
  taxRate: number;
  taxAmount: number;
  lineTotal: number;
}

export interface OrderAddress {
  name: string;
  phone: string;
  line1: string;
  line2?: string;
  city: string;
  state: string;
  pincode: string;
  country: string;
}

export interface OrderPricing {
  subtotal: number;
  couponDiscount: number;
  shippingCharge: number;
  tax: number;
  grandTotal: number;
  walletAmountPaid?: number;
  gatewayAmount?: number;
}

// ---- Customer Wallet ----
export type WalletTransactionType = 'credit' | 'debit';
export type WalletTransactionCategory =
  | 'topup'
  | 'order_payment'
  | 'commission'
  | 'refund'
  | 'admin_adjustment';
export type WalletTransactionStatus = 'pending' | 'success' | 'failed' | 'cancelled';

export interface WalletTransactionItem {
  id: string;
  transactionId: string;
  userId: string;
  customerId?: string;
  type: WalletTransactionType;
  category: WalletTransactionCategory;
  amount: number; // in paise
  amountRupees: number; // in INR
  balanceAfter?: number; // in paise
  balanceAfterRupees?: number; // in INR
  status: WalletTransactionStatus;
  referenceId?: string;
  description: string;
  metadata?: Record<string, any>;
  createdAt: string;
}

export interface StatusHistoryEntry {
  status: string;
  changedBy: string;
  changedAt: string;
  note?: string;
}

export interface Order {
  id: string;
  orderNumber: string;
  userId: string;
  customerName?: string;
  customerEmail?: string;
  customerPhone?: string;
  shippingAddress: OrderAddress;
  billingAddress: OrderAddress;
  items: OrderItem[];
  pricing: OrderPricing;
  couponCode?: string | null;
  paymentStatus: PaymentStatus;
  fulfilmentStatus: FulfilmentStatus;
  sellerAcceptanceStatus?: SellerAcceptanceStatus;
  sellerRejectionReason?: string;
  sellerAcceptedAt?: string;
  sellerRejectedAt?: string;
  shadowfaxDetails?: ShadowfaxDetails;
  deliveryDetails?: OrderDeliveryDetails;
  paymentMethod?: string;
  paymentReference?: string;
  invoiceId?: string | null;
  trackingNumber?: string;
  shippingProvider?: string;
  statusHistory: StatusHistoryEntry[];
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

// ---- Invoice ----
export interface InvoiceLineItem {
  name: string;
  sku: string;
  quantity: number;
  unitPrice: number;
  discount: number;
  taxRate: number;
  taxAmount: number;
  lineTotal: number;
}

export interface Invoice {
  id: string;
  invoiceNumber: string;
  orderId: string;
  orderNumber: string;
  invoiceDate: string;
  sellerDetails: SellerDetails;
  customerDetails: CustomerDetails;
  lineItems: InvoiceLineItem[];
  taxBreakdown: TaxBreakdown[];
  subtotal: number;
  couponDiscount: number;
  shippingCharge: number;
  totalTax: number;
  grandTotal: number;
  currency: string;
  paymentReference?: string;
  pdfUrl?: string;
  createdAt: string;
}

export interface SellerDetails {
  name: string;
  address: string;
  gstin: string;
  email: string;
  phone: string;
}

export interface CustomerDetails {
  name: string;
  email: string;
  phone?: string;
  billingAddress: OrderAddress;
}

export interface TaxBreakdown {
  description: string;
  rate: number;
  taxableAmount: number;
  taxAmount: number;
}

// ---- Address ----
export interface Address {
  id: string;
  userId: string;
  label?: string;
  name: string;
  phone: string;
  line1: string;
  line2?: string;
  city: string;
  state: string;
  pincode: string;
  country: string;
  isDefault: boolean;
}

// ---- Coupon ----
export type CouponType = 'percentage' | 'fixed';

export interface Coupon {
  id: string;
  code: string;
  type: CouponType;
  value: number;
  maxDiscountAmount?: number | null;
  minOrderValue: number;
  usageLimit?: number | null;
  usedCount: number;
  perUserLimit?: number | null;
  isActive: boolean;
  validFrom: string;
  validTo: string;
  applicableCategories: string[];
  applicableProducts: string[];
}

// ---- Inventory ----
export type InventoryMovementType =
  | 'sale'
  | 'restock'
  | 'adjustment'
  | 'reservation'
  | 'release'
  | 'return';

export interface InventoryMovement {
  id: string;
  productId: string;
  variantId?: string | null;
  type: InventoryMovementType;
  delta: number;
  balanceBefore: number;
  balanceAfter: number;
  reason?: string;
  reference?: string;
  performedBy: string;
  createdAt: string;
}

// ---- Search ----
export interface SearchFilters {
  q?: string;
  category?: string;
  brand?: string;
  minPrice?: number;
  maxPrice?: number;
  inStock?: boolean;
  attributes?: Record<string, string[]>;
  sort?: 'relevance' | 'price_asc' | 'price_desc' | 'newest';
  page?: number;
  limit?: number;
}

export interface SearchResult {
  products: PublicProduct[];
  total: number;
  page: number;
  totalPages: number;
  hasMore: boolean;
}

export interface SearchSuggestion {
  type: 'product' | 'category' | 'brand';
  label: string;
  slug?: string;
  image?: string;
}

// ---- API Response Envelope ----
export interface ApiSuccess<T = unknown> {
  success: true;
  data: T;
  message?: string;
  meta?: Record<string, unknown>;
}

export interface ApiError {
  success: false;
  error: {
    code: string;
    message: string;
    details?: unknown;
  };
}

export type ApiResponse<T = unknown> = ApiSuccess<T> | ApiError;

// ---- Pagination ----
export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
  hasNextPage: boolean;
  hasPrevPage: boolean;
}

export interface PaginatedResponse<T> {
  items: T[];
  pagination: PaginationMeta;
}

// ---- Audit ----
export interface AuditLog {
  id: string;
  action: string;
  actorId: string;
  actorRole: UserRole;
  targetModel: string;
  targetId: string;
  before?: unknown;
  after?: unknown;
  ip?: string;
  userAgent?: string;
  createdAt: string;
}

// ---- Dashboard ----
export interface DashboardMetrics {
  totalOrders: number;
  paidRevenue: number;
  pendingOrders: number;
  lowStockProducts: number;
  recentOrders: Order[];
}

// ---- Contact Inquiries ----
export type ContactMessageStatus = 'new' | 'in_progress' | 'resolved' | 'archived';

export interface ContactMessage {
  id: string;
  _id?: string;
  name: string;
  email: string;
  phone?: string;
  subject?: string;
  message: string;
  status: ContactMessageStatus;
  adminNotes?: string;
  createdAt: string;
  updatedAt: string;
}

// ---- Seller ----
export interface SellerLocation {
  lat: number;
  lng: number;
  formattedAddress?: string;
}

export interface SellerAddress {
  line1: string;
  line2?: string;
  city: string;
  state: string;
  pincode: string;
  country: string;
}

export type SellerStatus = 'active' | 'pending_approval' | 'suspended';

export type SellerType =
  | 'Basic'
  | 'Standard'
  | 'Advanced'
  | 'Flagship'
  | 'Wholesale';

export interface SellerProfile {
  id: string;
  sellerId: string;
  name: string;
  typeOfSeller?: string;
  ownerName: string;
  email: string;
  mobileNumber: string;
  categoryId: string;
  categoryName: string;
  categorySlug?: string;
  categoryIds?: string[];
  categoryNames?: string[];
  categorySlugs?: string[];
  subcategoryId?: string;
  subcategoryName?: string;
  subcategorySlug?: string;
  subcategoryIds?: string[];
  subcategoryNames?: string[];
  subcategorySlugs?: string[];
  assignAllSubcategories?: boolean;
  maxStockLimit?: number;
  currentStockTotal?: number;
  availableCapacity?: number;
  referralCode: string;
  referralName: string;
  referralType: 'vendor' | 'seller';
  address: SellerAddress;
  location: SellerLocation;
  status: SellerStatus;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
  // Aliases for transition
  storeId?: string;
  typeOfStore?: string;
}

// Backward compatibility aliases
export type StoreLocation = SellerLocation;
export type StoreAddress = SellerAddress;
export type StoreStatus = SellerStatus;
export type StoreType = SellerType;
export type StoreProfile = SellerProfile;

// ---- Delivery Partner & Last-Mile Logistics ----
export type DeliveryVehicleType =
  | 'bike'
  | 'scooter'
  | 'bicycle'
  | 'three_wheeler'
  | 'car'
  | 'van'
  | 'mini_truck';

export type DeliveryDistanceBasis = 'drop_only' | 'total_route' | 'pickup_only';

export interface DeliveryDistanceSlab {
  upToKm: number | null;
  ratePerKmPaise: number;
}

export interface DeliveryVehicleRateCard {
  vehicleType: DeliveryVehicleType;
  label?: string;
  enabled: boolean;
  basePayPaise: number;
  baseDistanceKm: number;
  perKmPaise: number;
  slabs?: DeliveryDistanceSlab[];
  minPayoutPaise?: number;
  maxPayoutPaise?: number | null;
}

export interface DeliverySurgeWindow {
  id: string;
  label: string;
  startTime: string;
  endTime: string;
  daysOfWeek: number[];
  bonusType: 'flat' | 'multiplier';
  flatBonusPaise: number;
  multiplier: number;
  enabled: boolean;
}

export interface DeliverySurgeConfig {
  manualActive: boolean;
  manualLabel?: string;
  manualBonusType: 'flat' | 'multiplier';
  manualFlatBonusPaise: number;
  manualMultiplier: number;
  scheduledWindows: DeliverySurgeWindow[];
}

export interface DeliveryFestivalOfferConfig {
  enabled: boolean;
  title: string;
  bonusType: 'flat' | 'percentage';
  flatBonusPaise: number;
  percentageBonus: number;
  minOrderAmountPaise: number;
  startAt?: string;
  endAt?: string;
}

export interface DeliveryPayoutRulesConfig {
  distanceBasis: DeliveryDistanceBasis;
  fallbackDistanceKm: number;
  defaultBasePayPaise: number;
  defaultBaseDistanceKm: number;
  defaultPerKmPaise: number;
  highValueThresholdPaise: number;
  highValueBonusPaise: number;
  codHandlingBonusPaise: number;
  minPayoutPaise: number;
  maxPayoutPaise?: number | null;
  vehicleRates: Partial<Record<DeliveryVehicleType, DeliveryVehicleRateCard>>;
  surge: DeliverySurgeConfig;
  festivalOffer: DeliveryFestivalOfferConfig;
}

export interface DeliveryPayoutBreakdown {
  vehicleType: DeliveryVehicleType;
  distanceBasis: DeliveryDistanceBasis;
  pickupDistanceKm?: number;
  dropDistanceKm?: number;
  billableDistanceKm: number;
  basePayPaise: number;
  distancePayPaise: number;
  surgeBonusPaise: number;
  surgeLabel?: string;
  festivalBonusPaise: number;
  festivalLabel?: string;
  highValueBonusPaise: number;
  codBonusPaise: number;
  totalPayoutPaise: number;
}
export type DeliveryPartnerStatus = 'pending_approval' | 'active' | 'suspended';
export type DeliveryKycStatus = 'unverified' | 'submitted' | 'verified' | 'rejected';
export type DeliveryAvailabilityStatus = 'offline' | 'online' | 'on_delivery';
export type DeliveryAssignmentStatus =
  | 'assigned'
  | 'accepted'
  | 'arrived_pickup'
  | 'picked_up'
  | 'in_transit'
  | 'arrived_customer'
  | 'delivered'
  | 'failed'
  | 'cancelled';

export interface DeliveryGeoPoint {
  lat: number;
  lng: number;
  formattedAddress?: string;
  updatedAt?: string;
}

export interface DeliveryKycDocuments {
  drivingLicenseNumber?: string;
  drivingLicenseUrl?: string;
  vehicleRcUrl?: string;
  idProofUrl?: string;
  profilePhotoUrl?: string;
}

export interface DeliveryBankDetails {
  accountHolderName?: string;
  accountNumber?: string;
  ifscCode?: string;
  upiId?: string;
}

export type PartnerProgramType = 'rider' | 'vaygo';

export interface DeliveryPartnerProfile {
  id: string;
  partnerId: string;
  partnerProgram?: PartnerProgramType;
  name: string;
  email: string;
  mobileNumber: string;
  role: 'delivery_partner';
  vehicleType: DeliveryVehicleType;
  vehicleModel?: string;
  vehicleNumber: string;
  commercialPermitNumber?: string;
  city: string;
  state: string;
  pincode: string;
  servicePincodes: string[];
  status: DeliveryPartnerStatus;
  isActive: boolean;
  kycStatus?: DeliveryKycStatus;
  kycRejectionReason?: string;
  kycVerifiedAt?: string;
  isKycComplete?: boolean;
  availabilityStatus: DeliveryAvailabilityStatus;
  currentLocation?: DeliveryGeoPoint;
  kycDocuments?: DeliveryKycDocuments;
  bankDetails?: DeliveryBankDetails;
  rating: number;
  totalDeliveries: number;
  totalEarningsPaise: number;
  cashInHandPaise: number;
  hasActiveSession?: boolean;
  activeDeviceLabel?: string;
  activeSessionPlatform?: 'native' | 'web';
  activeSessionAt?: string;
  lastActiveAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface DeliveryAppReleaseInfo {
  appId: string;
  appName: string;
  versionName: string;
  versionCode: number;
  minSupportedVersionCode: number;
  apkUrl: string;
  playStoreUrl?: string;
  downloadUrl: string;
  releaseNotes?: string;
  forceUpdate: boolean;
  isConfigured: boolean;
  updatedAt?: string;
  // Self-hosted OTA web bundle (React/Vite dist.zip pushed without APK reinstall)
  webVersion?: string;
  webBuild?: number;
  webBundleUrl?: string;
  minNativeVersionCode?: number;
}

export interface DeliveryAppReleaseHistoryItem {
  id: string;
  releaseKey: string;
  kind: 'apk' | 'ota' | 'rollback';
  versionName: string;
  versionCode: number;
  minSupportedVersionCode: number;
  apkUrl: string;
  playStoreUrl?: string;
  webVersion?: string;
  webBuild?: number;
  webBundleUrl?: string;
  minNativeVersionCode?: number;
  releaseNotes?: string;
  forceUpdate: boolean;
  githubTag?: string;
  publishedBy?: string;
  sourceReleaseKey?: string;
  isCurrentActive?: boolean;
  createdAt: string;
}

export interface DeliveryProofOfDelivery {
  otpVerified: boolean;
  photoUrl?: string;
  signatureDataUrl?: string;
  recipientName?: string;
  notes?: string;
  deliveredAt?: string;
}

export interface DeliveryCodSummary {
  isCod: boolean;
  expectedAmountPaise: number;
  collectedAmountPaise: number;
  collectedAt?: string;
  settled: boolean;
}

export interface DeliveryTrackingEvent {
  status: string;
  note?: string;
  lat?: number;
  lng?: number;
  changedBy?: string;
  timestamp: string;
}

export interface OrderDeliveryDetails {
  assignmentId?: string;
  assignmentCode?: string;
  partnerId?: string;
  partnerName?: string;
  partnerPhone?: string;
  vehicleType?: DeliveryVehicleType;
  vehicleNumber?: string;
  status?: DeliveryAssignmentStatus;
  deliveryOtp?: string;
  otpVerified?: boolean;
  pickupOtpVerified?: boolean;
  pickupOtpVerifiedAt?: string;
  pickupLocation?: DeliveryStopLocation;
  pickupDistanceMeters?: number;
  pickupDistanceKm?: number;
  assignedAt?: string;
  acceptedAt?: string;
  pickedUpAt?: string;
  deliveredAt?: string;
  failedReason?: string;
  payoutPaise?: number;
  pod?: DeliveryProofOfDelivery;
  cod?: DeliveryCodSummary;
  lastKnownLocation?: DeliveryGeoPoint;
  trackingHistory?: DeliveryTrackingEvent[];
}

export interface DeliveryStopLocation {
  name: string;
  phone: string;
  line1: string;
  line2?: string;
  city: string;
  state?: string;
  pincode: string;
  lat?: number;
  lng?: number;
}

export interface DeliveryCandidatePartner {
  id: string;
  partnerId: string;
  name: string;
  mobileNumber: string;
  vehicleType: DeliveryVehicleType;
  vehicleNumber: string;
  city: string;
  state: string;
  pincode: string;
  status: DeliveryPartnerStatus;
  isActive: boolean;
  kycStatus?: DeliveryKycStatus;
  availabilityStatus: DeliveryAvailabilityStatus;
  rating: number;
  totalDeliveries: number;
  currentLocation?: DeliveryGeoPoint;
  lastActiveAt?: string;
  distanceMeters?: number;
  distanceKm?: number;
  distanceLabel: string;
  hasLiveGps: boolean;
  isGpsFresh: boolean;
  hasActiveTrip: boolean;
  activeAssignmentOrderNumber?: string;
  hasDeclinedOrder: boolean;
  isEligibleToAssign: boolean;
}

export interface DeliverySettingsConfig {
  autoAssignEnabled: boolean;
  maxAutoAssignRadiusKm: number;
  payoutRules?: DeliveryPayoutRulesConfig;
  carrierRates?: Partial<Record<CarrierVehicleOptionKey, CarrierVehicleRateConfig>>;
  updatedBy?: string;
  updatedAt?: string;
}

export interface DeliveryAssignment {
  id: string;
  assignmentCode: string;
  taskType?: 'ecommerce' | 'carrier';
  orderId: string;
  orderNumber: string;
  partnerId: string;
  partnerMongoId?: string;
  partnerName: string;
  partnerPhone: string;
  vehicleType: DeliveryVehicleType;
  vehicleNumber?: string;
  assignmentMode: 'admin_assigned' | 'self_claimed';
  status: DeliveryAssignmentStatus;
  pickupLocation: DeliveryStopLocation;
  dropLocation: DeliveryStopLocation;
  isDropLocked?: boolean;
  dropAreaLabel?: string;
  itemsSummary: Array<{
    productId: string;
    name: string;
    sku: string;
    quantity: number;
    image?: string;
  }>;
  otpRequired: boolean;
  otpVerified: boolean;
  deliveryOtp?: string;
  pickupOtp?: string;
  pickupOtpVerified?: boolean;
  pickupOtpVerifiedAt?: string;
  pickupOtpVerifiedBy?: string;
  isCod: boolean;
  codAmountPaise: number;
  codCollectedPaise: number;
  codSettled: boolean;
  carrierPackageInfo?: CarrierPackageInfo;
  firebaseOtpRequired?: boolean;
  payoutPaise: number;
  payoutBreakdown?: DeliveryPayoutBreakdown;
  tipPaise: number;
  distanceKm?: number;
  pickupDistanceKm?: number;
  dropDistanceKm?: number;
  podPhotoUrl?: string;
  podSignatureUrl?: string;
  podRecipientName?: string;
  podNotes?: string;
  failureReason?: string;
  lastKnownLocation?: DeliveryGeoPoint;
  trackingHistory: DeliveryTrackingEvent[];
  assignedAt: string;
  acceptedAt?: string;
  arrivedPickupAt?: string;
  pickedUpAt?: string;
  arrivedCustomerAt?: string;
  deliveredAt?: string;
  failedAt?: string;
  cancelledAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface AvailableDeliveryOrder {
  id: string;
  orderNumber: string;
  createdAt: string;
  fulfilmentStatus: FulfilmentStatus;
  paymentStatus: PaymentStatus;
  paymentMethod?: string;
  isCod: boolean;
  codAmountPaise: number;
  grandTotalPaise: number;
  estimatedPayoutPaise: number;
  estimatedDistanceKm?: number;
  itemCount: number;
  itemsSummary: Array<{
    productId: string;
    name: string;
    sku: string;
    quantity: number;
    image?: string;
  }>;
  pickupLocation: DeliveryStopLocation;
  dropLocation: DeliveryStopLocation;
  isDropLocked?: boolean;
  dropAreaLabel?: string;
}

export type DeliveryWithdrawalStatus = 'pending' | 'approved' | 'paid' | 'rejected' | 'cancelled';

export type DeliveryWithdrawalMethod = 'bank_transfer' | 'upi';

export interface DeliveryWithdrawalRequest {
  id: string;
  requestCode: string;
  partnerId: string;
  partnerMongoId?: string;
  partnerName: string;
  partnerPhone?: string;
  partnerEmail?: string;
  amountPaise: number;
  payoutMethod: DeliveryWithdrawalMethod;
  bankDetailsSnapshot: DeliveryBankDetails;
  status: DeliveryWithdrawalStatus;
  riderNote?: string;
  adminNote?: string;
  transactionRef?: string;
  requestedAt: string;
  reviewedAt?: string;
  paidAt?: string;
  reviewedByName?: string;
  createdAt: string;
  updatedAt: string;
}

export interface DeliveryEarningsSummary {
  todayEarningsPaise: number;
  weekEarningsPaise: number;
  totalEarningsPaise: number;
  availableBalancePaise: number;
  pendingWithdrawalPaise: number;
  withdrawnPaise: number;
  minWithdrawalPaise: number;
  hasBankAccount: boolean;
  hasUpi: boolean;
  hasBankDetails: boolean;
  bankDetails?: DeliveryBankDetails;
  cashInHandPaise: number;
  completedTrips: number;
  activeTrips: number;
  rating: number;
  recentTrips: Array<{
    id: string;
    assignmentCode: string;
    orderNumber: string;
    status: DeliveryAssignmentStatus;
    payoutPaise: number;
    payoutBreakdown?: DeliveryPayoutBreakdown;
    tipPaise: number;
    distanceKm?: number;
    dropDistanceKm?: number;
    codCollectedPaise: number;
    codSettled: boolean;
    dropCity: string;
    deliveredAt?: string;
    createdAt: string;
  }>;
  recentWithdrawals?: DeliveryWithdrawalRequest[];
}

// ---- Rider Support / Query System ----
export type RiderSupportCategory =
  | 'order_delivery'
  | 'payout_cod'
  | 'profile_kyc_change'
  | 'app_technical'
  | 'safety_incident'
  | 'general';

export type RiderSupportPriority = 'low' | 'normal' | 'high' | 'urgent';

export type RiderSupportStatus =
  | 'open'
  | 'in_progress'
  | 'waiting_on_rider'
  | 'resolved'
  | 'closed';

export interface RiderSupportAttachment {
  url: string;
  fileId?: string;
  name?: string;
}

export interface RiderSupportMessage {
  id?: string;
  _id?: string;
  senderRole: 'rider' | 'admin' | 'system';
  senderId?: string;
  senderName: string;
  message: string;
  attachments?: RiderSupportAttachment[];
  createdAt: string;
}

export interface RiderSupportFieldChange {
  fieldGroup?: string;
  currentValue?: string;
  requestedValue?: string;
}

export interface RiderSupportTicket {
  id: string;
  ticketNumber: string;
  partnerId: string;
  partnerCode: string;
  partnerName: string;
  partnerMobile: string;
  category: RiderSupportCategory;
  priority: RiderSupportPriority;
  status: RiderSupportStatus;
  subject: string;
  relatedOrderNumber?: string;
  relatedAssignmentId?: string;
  requestedFieldChange?: RiderSupportFieldChange;
  messages: RiderSupportMessage[];
  lastMessagePreview?: string;
  lastMessageBy?: 'rider' | 'admin' | 'system';
  lastMessageAt: string;
  assignedAdminId?: string;
  assignedAdminName?: string;
  resolutionNote?: string;
  resolvedAt?: string;
  closedAt?: string;
  hasUnreadAdminReply: boolean;
  hasUnreadRiderMessage: boolean;
  createdAt: string;
  updatedAt: string;
  partnerSnapshot?: DeliveryPartnerProfile | null;
}

export interface RiderSupportCounts {
  total: number;
  open: number;
  in_progress: number;
  waiting_on_rider: number;
  resolved: number;
  closed: number;
  unread: number;
}

// ---- Members Overview (Level & Token + Commission Trees) ----
export interface MemberOverviewReferrer {
  id?: string;
  code: string;
  name: string;
  type: 'customer' | 'vendor';
  firmName?: string;
  mobileNumber?: string;
  email?: string;
  liveLevel: number | null;
  liveToken: number | null;
}

export interface MemberOverviewVendor {
  vendorId: string;
  vendorName: string;
  firmName?: string;
  mobileNumber?: string;
  email?: string;
  liveToken: number | null;
  introducerCount?: number;
  introducerHierarchy?: string[];
}

export interface MemberOverviewItem {
  id: string;
  userId: string;
  customerId: string;
  name: string;
  email: string;
  mobileNumber?: string | null;
  username?: string | null;
  role: UserRole;
  level: number;
  token: number;
  walletBalance: number;
  totalOrders: number;
  totalSpent: number;
  referralCode?: string | null;
  referralName?: string | null;
  referralType?: 'vendor' | 'customer' | string | null;
  vendorId?: string | null;
  vendorName?: string | null;
  referrer: MemberOverviewReferrer | null;
  vendor: MemberOverviewVendor | null;
  directReferralsCount: number;
  rewardEventSummary: {
    hasRecordedSnapshot: boolean;
    totalTokensDistributed: number;
    customerStepsCount: number;
    vendorStepsCount: number;
    cappedAtMax: boolean;
  } | null;
  isActive: boolean;
  emailVerified: boolean;
  createdAt: string;
}

export interface MemberRewardTreeNode {
  stepOrder: number;
  entityType: 'customer' | 'vendor';
  entityId: string;
  displayCode: string;
  name: string;
  firmName?: string;
  mobileNumber?: string;
  email?: string;
  relation: string;
  levelBefore: number | null;
  levelAfter: number | null;
  levelDelta: number;
  tokenBefore: number;
  tokenAfter: number;
  tokenDelta: number;
  liveLevel: number | null;
  liveToken: number;
  reconstructionNote?: string;
}

export interface MemberRewardTreeResponse {
  member: {
    id: string;
    userId: string;
    customerId: string;
    name: string;
    email: string;
    mobileNumber?: string | null;
    level: number;
    token: number;
    referralCode?: string | null;
    referralName?: string | null;
    referralType?: string | null;
    vendorId?: string | null;
    vendorName?: string | null;
    createdAt: string;
  };
  referrer: MemberOverviewReferrer | null;
  vendor: MemberOverviewVendor | null;
  snapshotMode: 'recorded' | 'reconstructed';
  maxCap: number;
  totalTokensDistributed: number;
  cappedAtMax: boolean;
  stoppedReason: string;
  customerSteps: MemberRewardTreeNode[];
  vendorSteps: MemberRewardTreeNode[];
  cappedNodes: Array<{
    entityType: 'customer' | 'vendor';
    code: string;
    name: string;
    reason: string;
  }>;
  downlineReferrals: Array<{
    id: string;
    customerId: string;
    name: string;
    email: string;
    mobileNumber?: string | null;
    level: number;
    token: number;
    createdAt: string;
  }>;
}

export interface CommissionProductWaterfall {
  productId: string;
  sku: string;
  name: string;
  image?: string;
  sellerName?: string;
  quantity: number;
  mrpPaise: number;
  mrpRupees: number;
  baseSellingPricePaise: number;
  baseSellingPriceRupees: number;
  gstRate: number;
  gstAmountPerUnitPaise: number;
  gstAmountPerUnitRupees: number;
  unitSellingPricePaise: number;
  unitSellingPriceRupees: number;
  unitApplicablePricePaise: number;
  unitApplicablePriceRupees: number;
  discountPerUnitPaise: number;
  discountPerUnitRupees: number;
  lineTotalPaise: number;
  lineTotalRupees: number;
  inwardPricePaise: number;
  inwardPriceRupees: number;
  totalInwardCostPaise: number;
  totalInwardCostRupees: number;
  marginPerUnitPaise: number;
  marginPerUnitRupees: number;
  totalItemMarginPaise: number;
  totalItemMarginRupees: number;
  marginPercent: number;
  hasInwardPrice: boolean;
}

export type CommissionOverviewNodeStatus =
  | 'CREDITED'
  | 'SKIPPED'
  | 'PROJECTED_CREDIT'
  | 'PROJECTED_SKIP'
  | 'ZERO_MARGIN';

export interface CommissionOverviewNode {
  slotKey: string;
  level: number;
  tierLabel: string;
  category: 'direct_vendor' | 'direct_referrer' | 'upline';
  beneficiaryId: string;
  beneficiaryName: string;
  beneficiaryType: 'customer' | 'vendor';
  mobileNumber?: string;
  email?: string;
  rate: number;
  amount: number;
  potentialAmount: number;
  status: CommissionOverviewNodeStatus;
  userLevel: number | null;
  requiredLevel: number | null;
  levelMatched: boolean;
  reason: string;
  commissionId?: string;
  creditedAt?: string | null;
  isSameAsDirectReferrer?: boolean;
}

export interface CommissionOverviewOrderItem {
  id: string;
  orderNumber: string;
  createdAt: string;
  paymentStatus: PaymentStatus;
  fulfilmentStatus: FulfilmentStatus;
  paymentMethod: string;
  commissionProcessed: boolean;
  customer: {
    id: string;
    customerId: string;
    name: string;
    email: string;
    mobileNumber?: string | null;
    level: number | null;
    token: number | null;
    referralCode?: string | null;
    referralName?: string | null;
    referralType?: string | null;
    vendorId?: string | null;
    vendorName?: string | null;
  };
  pricing: {
    subtotalRupees: number;
    couponDiscountRupees: number;
    shippingChargeRupees: number;
    taxRupees: number;
    grandTotalRupees: number;
    walletAmountPaidRupees: number;
    gatewayAmountRupees: number;
  };
  items: CommissionProductWaterfall[];
  marginRupees: number;
  totalDistributedRupees: number;
  creditedCount: number;
  skippedCount: number | null;
}

export interface CommissionOverviewTreeResponse {
  order: {
    id: string;
    orderNumber: string;
    createdAt: string;
    paymentStatus: PaymentStatus;
    fulfilmentStatus: FulfilmentStatus;
    paymentMethod: string;
    commissionProcessed: boolean;
    pricing: CommissionOverviewOrderItem['pricing'];
  };
  customer: CommissionOverviewOrderItem['customer'];
  products: CommissionProductWaterfall[];
  marginSummary: {
    marginRupees: number;
    totalCreditedRupees: number;
    totalSkippedRupees: number;
    platformRetainedRupees: number;
    creditedCount: number;
    skippedCount: number;
    distributionPercent: number;
  };
  nodes: CommissionOverviewNode[];
}

export type TaxiVehicleType =
  | 'auto'
  | 'bike_taxi'
  | 'hatchback'
  | 'sedan'
  | 'suv'
  | 'luxury';

export interface TaxiPartnerKycDocuments {
  drivingLicenseNumber?: string;
  drivingLicenseUrl?: string;
  vehicleRcUrl?: string;
  idProofUrl?: string;
  profilePhotoUrl?: string;
  permitUrl?: string;
}

export interface TaxiPartnerProfile {
  id: string;
  partnerId: string;
  name: string;
  email: string;
  mobileNumber: string;
  role: 'taxi_partner';
  vehicleType: TaxiVehicleType;
  vehicleModel?: string;
  vehicleNumber: string;
  commercialPermitNumber?: string;
  city: string;
  state: string;
  pincode: string;
  serviceAreas?: string[];
  status: DeliveryPartnerStatus;
  isActive: boolean;
  kycStatus: DeliveryKycStatus;
  kycRejectionReason?: string;
  kycVerifiedAt?: string;
  isKycComplete?: boolean;
  currentLocation?: DeliveryGeoPoint;
  kycDocuments?: TaxiPartnerKycDocuments;
  rating: number;
  totalTrips: number;
  createdAt: string;
  updatedAt: string;
}

// ---- E-Shopy VayGo (On-Demand Parcel & Goods Logistics) ----
export type CarrierVehicleOptionKey =
  | 'two_wheeler'
  | 'three_wheeler'
  | 'car'
  | 'van'
  | 'mini_truck';

export type CarrierOrderStatus =
  | 'payment_pending'
  | 'searching_rider'
  | 'rider_assigned'
  | 'rider_accepted'
  | 'arrived_pickup'
  | 'picked_up'
  | 'in_transit'
  | 'arrived_drop'
  | 'delivered'
  | 'failed'
  | 'cancelled';

export type CarrierPackageCategory =
  | 'gift'
  | 'documents'
  | 'electronics'
  | 'apparel'
  | 'groceries'
  | 'household'
  | 'other';

export interface CarrierPackageInfo {
  category: CarrierPackageCategory;
  description: string;
  weightLabel: string;
  isFragile: boolean;
  deliveryInstructions?: string;
  declaredValuePaise?: number;
}

export interface CarrierVehicleRateConfig {
  vehicleKey: CarrierVehicleOptionKey;
  label: string;
  subtitle: string;
  capacityKg: number;
  dimensionsLabel: string;
  matchedPartnerVehicles: DeliveryVehicleType[];
  enabled: boolean;
  baseFarePaise: number;
  baseDistanceKm: number;
  perKmPaise: number;
  minFarePaise: number;
  gstPercent: number;
  riderSharePercent: number;
}

export interface CarrierQuoteOption {
  vehicleKey: CarrierVehicleOptionKey;
  label: string;
  subtitle: string;
  capacityKg: number;
  dimensionsLabel: string;
  matchedPartnerVehicles: DeliveryVehicleType[];
  distanceKm: number;
  etaMinutes: number;
  nearbyRidersCount: number;
  nearestRiderKm?: number;
  baseFarePaise: number;
  distanceFarePaise: number;
  gstPaise: number;
  totalFarePaise: number;
}

export interface CarrierQuoteResponse {
  distanceKm: number;
  estimatedDurationMin: number;
  vehicles: CarrierQuoteOption[];
}

export interface CarrierPricingSummary {
  baseFarePaise: number;
  distanceFarePaise: number;
  gstPaise: number;
  grandTotalPaise: number;
  walletAmountPaidPaise: number;
  gatewayAmountPaise: number;
  riderPayoutPaise: number;
}

export interface CarrierStatusHistoryEntry {
  status: CarrierOrderStatus;
  changedBy: string;
  changedAt: string;
  note?: string;
}

export interface CarrierAssignedRiderSnapshot {
  assignmentId?: string;
  assignmentCode?: string;
  partnerId?: string;
  partnerName?: string;
  partnerPhone?: string;
  vehicleType?: DeliveryVehicleType;
  vehicleNumber?: string;
  assignmentStatus?: DeliveryAssignmentStatus;
  lastKnownLocation?: DeliveryGeoPoint;
  assignedAt?: string;
  acceptedAt?: string;
  arrivedPickupAt?: string;
  pickedUpAt?: string;
  arrivedCustomerAt?: string;
  deliveredAt?: string;
  podPhotoUrl?: string;
  podSignatureUrl?: string;
  podRecipientName?: string;
  podNotes?: string;
}

export interface CarrierOrder {
  id: string;
  bookingCode: string;
  userId: string;
  customerEmail: string;
  customerName: string;
  customerPhone: string;
  vehicleKey: CarrierVehicleOptionKey;
  vehicleLabel: string;
  matchedPartnerVehicles: DeliveryVehicleType[];
  pickupLocation: DeliveryStopLocation;
  dropLocation: DeliveryStopLocation;
  packageInfo: CarrierPackageInfo;
  distanceKm: number;
  estimatedDurationMin: number;
  pricing: CarrierPricingSummary;
  paymentStatus: PaymentStatus;
  paymentMethod: string;
  paymentReference?: string;
  gatewayOrderId?: string;
  status: CarrierOrderStatus;
  pickupOtp?: string;
  pickupOtpVerified: boolean;
  pickupOtpVerifiedAt?: string;
  deliveryOtpVerified: boolean;
  deliveryOtpVerifiedPhone?: string;
  deliveryDetails?: CarrierAssignedRiderSnapshot;
  trackingHistory: DeliveryTrackingEvent[];
  statusHistory: CarrierStatusHistoryEntry[];
  cancellationReason?: string;
  cancelledBy?: string;
  cancelledAt?: string;
  deliveredAt?: string;
  createdAt: string;
  updatedAt: string;
}
