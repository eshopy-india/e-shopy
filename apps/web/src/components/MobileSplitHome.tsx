import { useState, useRef, useEffect, useCallback } from "react";
import { useSearchParams, useNavigate, useLocation } from "react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Box,
  Typography,
  Grid,
  Skeleton,
  useTheme,
  Snackbar,
  Alert,
  Chip,
  Button,
  InputBase,
  IconButton,
  Drawer,
  Badge,
  Divider,
  Switch,
  Slider,
} from "@mui/material";
import {
  Category as CategoryIcon,
  GridView as GridViewIcon,
  ArrowBack as ArrowBackIcon,
  Headphones as HeadphonesIcon,
  Checkroom as CheckroomIcon,
  Watch as WatchIcon,
  Coffee as CoffeeIcon,
  FitnessCenter as FitnessCenterIcon,
  MenuBook as MenuBookIcon,
  ShoppingBag as ShoppingBagIcon,
  LocalOffer as DealIcon,
  Search as SearchIcon,
  Close as CloseIcon,
  Tune as TuneIcon,
  RestartAlt as ResetIcon,
  Bed as BedIcon,
  TableRestaurant as TableRestaurantIcon,
  Weekend as WeekendIcon,
  Desk as DeskIcon,
  Deck as DeckIcon,
  Inventory2 as Inventory2Icon,
  Chair as ChairIcon,
  Videocam as VideocamIcon,
  Spa as SpaIcon,
} from "@mui/icons-material";
import {
  ShoppingServiceIcon,
  DeliveryServiceIcon,
  CarrierServiceIcon,
  FlightServiceIcon,
  HotelServiceIcon,
  TaxiServiceIcon,
  RechargeServiceIcon,
  BillsServiceIcon,
  GiftCardServiceIcon,
  MoreServiceIcon,
} from "./ServiceIcons";
import PageBreadcrumbs, { type BreadcrumbItem } from "./PageBreadcrumbs";
import { useActiveCarrierOrdersCount } from "../hooks/useActiveCarrierOrdersCount";
import { useDebounce } from "../hooks/useDebounce";
import { useUIStore } from "../store/ui.store";
import api from "../api/client";
import ProductCard from "./ProductCard";
import LaunchCountdownBanner from "./LaunchCountdownBanner";
import PullToRefreshContainer from "./PullToRefreshContainer";
import { DUMMY_PRODUCTS, DUMMY_CATEGORIES } from "../data/dummyData";
import type { PublicProduct } from "@ornate/types";

// ── Types ──────────────────────────────────────────────────────────────────────
interface Category {
  id: string;
  name: string;
  slug: string;
  description?: string;
  image?: string;
  productCount?: number;
  children?: Category[];
}

interface ServiceItem {
  id: string;
  name: string;
  IconComponent: React.ComponentType<any>;
  comingSoon?: boolean;
  hint?: string;
  tintColor?: string;
}

const SERVICES: ServiceItem[] = [
  {
    id: "shopping",
    name: "Shopping",
    IconComponent: ShoppingServiceIcon,
    tintColor: "rgba(249, 115, 22, 0.08)",
  },
  {
    id: "carrier",
    name: "E-Shopy Carrier",
    IconComponent: CarrierServiceIcon,
    tintColor: "rgba(255, 121, 0, 0.1)",
  },
  {
    id: "flight",
    name: "Flight",
    IconComponent: FlightServiceIcon,
    comingSoon: true,
    hint: "✈️ Flight bookings are launching soon! Explore our travel gear in the catalog.",
    tintColor: "rgba(14, 165, 233, 0.08)",
  },
  {
    id: "hotel",
    name: "Hotel",
    IconComponent: HotelServiceIcon,
    comingSoon: true,
    hint: "🏨 Hotel reservations are coming soon to Shopy!",
    tintColor: "rgba(168, 85, 247, 0.08)",
  },
  {
    id: "taxi",
    name: "Taxi",
    IconComponent: TaxiServiceIcon,
    comingSoon: true,
    hint: "🚕 Taxi & cab ride bookings coming soon!",
    tintColor: "rgba(245, 158, 11, 0.08)",
  },
  {
    id: "recharge",
    name: "Recharge",
    IconComponent: RechargeServiceIcon,
    comingSoon: true,
    hint: "📱 Mobile recharge and payments coming soon!",
    tintColor: "rgba(37, 99, 235, 0.08)",
  },
  {
    id: "bills",
    name: "Bills",
    IconComponent: BillsServiceIcon,
    comingSoon: true,
    hint: "📄 Utility bill payments coming soon!",
    tintColor: "rgba(100, 116, 139, 0.08)",
  },
  {
    id: "gift-card",
    name: "Gift Card",
    IconComponent: GiftCardServiceIcon,
    comingSoon: true,
    hint: "🎁 Gift Cards & vouchers are coming soon!",
    tintColor: "rgba(225, 29, 72, 0.08)",
  },
  {
    id: "delivery",
    name: "E-Shopy Rider",
    IconComponent: DeliveryServiceIcon,
    tintColor: "rgba(16, 185, 129, 0.08)",
  },
  {
    id: "more",
    name: "More",
    IconComponent: MoreServiceIcon,
    comingSoon: true,
    hint: "✨ More on-demand lifestyle services arriving soon!",
    tintColor: "rgba(71, 85, 105, 0.08)",
  },
];

// Map category/subcategory name or slug to icon fallback
function getCategoryIcon(name: string, slug?: string): React.ReactNode {
  const n = (name + " " + (slug || "")).toLowerCase();
  if (n.includes("bedroom") || n.includes("bed") || n.includes("mattress")) {
    return <BedIcon sx={{ fontSize: 20, color: "#8B5CF6" }} />;
  }
  if (n.includes("dining") || n.includes("table")) {
    return <TableRestaurantIcon sx={{ fontSize: 20, color: "#D97706" }} />;
  }
  if (n.includes("living") || n.includes("sofa") || n.includes("couch")) {
    return <WeekendIcon sx={{ fontSize: 20, color: "#7C3AED" }} />;
  }
  if (n.includes("office") || n.includes("desk") || n.includes("study")) {
    return <DeskIcon sx={{ fontSize: 20, color: "#2563EB" }} />;
  }
  if (n.includes("outdoor") || n.includes("patio") || n.includes("garden")) {
    return <DeckIcon sx={{ fontSize: 20, color: "#059669" }} />;
  }
  if (n.includes("storage") || n.includes("wardrobe") || n.includes("cabinet") || n.includes("shelf")) {
    return <Inventory2Icon sx={{ fontSize: 20, color: "#EA580C" }} />;
  }
  if (n.includes("furniture") || n.includes("chair")) {
    return <ChairIcon sx={{ fontSize: 22, color: "#FF7900" }} />;
  }
  if (n.includes("surveillance") || n.includes("cctv") || n.includes("camera") || n.includes("security")) {
    return <VideocamIcon sx={{ fontSize: 22, color: "#0284C7" }} />;
  }
  if (n.includes("herbal") || n.includes("ayurved") || n.includes("organic") || n.includes("wellness")) {
    return <SpaIcon sx={{ fontSize: 22, color: "#16A34A" }} />;
  }
  if (n.includes("phone") || n.includes("mobile") || n.includes("audio") || n.includes("electronic") || n.includes("headphone")) {
    return <HeadphonesIcon sx={{ fontSize: 22, color: "#FF7900" }} />;
  }
  if (n.includes("cloth") || n.includes("fashion") || n.includes("apparel") || n.includes("wear")) {
    return <CheckroomIcon sx={{ fontSize: 22, color: "#E11D48" }} />;
  }
  if (n.includes("watch") || n.includes("wrist") || n.includes("accessories")) {
    return <WatchIcon sx={{ fontSize: 22, color: "#0EA5E9" }} />;
  }
  if (n.includes("home") || n.includes("kitchen") || n.includes("decor") || n.includes("cup") || n.includes("coffee")) {
    return <CoffeeIcon sx={{ fontSize: 22, color: "#8B5CF6" }} />;
  }
  if (n.includes("sport") || n.includes("fitness") || n.includes("gym") || n.includes("shoe")) {
    return <FitnessCenterIcon sx={{ fontSize: 22, color: "#10B981" }} />;
  }
  if (n.includes("book") || n.includes("stationery")) {
    return <MenuBookIcon sx={{ fontSize: 22, color: "#F59E0B" }} />;
  }
  return <CategoryIcon sx={{ fontSize: 22, color: "#FF7900" }} />;
}

interface MobileSplitStorefrontProps {
  initialQuery?: string;
  initialCategory?: string;
  autoFocusSearch?: boolean;
}

export default function MobileSplitStorefront({
  initialQuery = "",
  initialCategory = "",
  autoFocusSearch = false,
}: MobileSplitStorefrontProps) {
  const theme = useTheme();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const isLight = theme.palette.mode === "light";

  // URL tab param support: ?tab=categories or default
  const tabParam = searchParams.get("tab");
  const initialMode = tabParam === "categories" || initialCategory ? "categories" : "services";

  // ── State ──────────────────────────────────────────────────────────────────
  const [leftMode, setLeftMode] = useState<"services" | "categories">(initialMode);
  const [activeService, setActiveService] = useState<string>("shopping");
  const [selectedCategory, setSelectedCategory] = useState<string | null>(initialCategory || null);
  const [selectedSubcategory, setSelectedSubcategory] = useState<string | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const activeCarrierCount = useActiveCarrierOrdersCount();

  // Search input state inside right section
  const [searchTerm, setSearchTerm] = useState(initialQuery);
  const debouncedSearch = useDebounce(searchTerm, 300);

  // Filter popup & query states
  const [filterDrawerOpen, setFilterDrawerOpen] = useState(false);
  const [sortBy, setSortBy] = useState<string>("relevance"); // 'relevance' | 'price_asc' | 'price_desc' | 'newest'
  const [inStockOnly, setInStockOnly] = useState(false);
  const [dealsOnly, setDealsOnly] = useState(false);
  const [priceMax, setPriceMax] = useState<number>(100000); // in Rupees

  const hasActiveFilters = sortBy !== "relevance" || inStockOnly || dealsOnly || priceMax < 100000;
  const activeFiltersCount =
    (sortBy !== "relevance" ? 1 : 0) +
    (inStockOnly ? 1 : 0) +
    (dealsOnly ? 1 : 0) +
    (priceMax < 100000 ? 1 : 0);

  const resetFilters = () => {
    setSortBy("relevance");
    setInStockOnly(false);
    setDealsOnly(false);
    setPriceMax(100000);
  };

  // Global UI search store
  const mobileSearchOpen = useUIStore((s) => s.mobileSearchOpen);
  const closeMobileSearch = useUIStore((s) => s.closeMobileSearch);

  const rightPanelRef = useRef<HTMLDivElement>(null);
  const leftPanelRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  // When mobileSearchOpen is triggered by clicking the top header search button:
  // 1. Automatically switch left section to categories mode
  // 2. Focus the search input field
  useEffect(() => {
    if (mobileSearchOpen) {
      setLeftMode("categories");
      setTimeout(() => {
        searchInputRef.current?.focus();
      }, 60);
    }
  }, [mobileSearchOpen]);

  // Sync tab query param
  useEffect(() => {
    if (tabParam === "categories") {
      setLeftMode("categories");
    } else if (!tabParam && !initialCategory) {
      setLeftMode("services");
      setSelectedCategory(null);
      setSelectedSubcategory(null);
    }
  }, [tabParam, initialCategory]);

  // Sync initial search query
  useEffect(() => {
    if (initialQuery && initialQuery !== searchTerm) {
      setSearchTerm(initialQuery);
    }
  }, [initialQuery]);

  // Auto focus if requested (e.g. on search tab)
  useEffect(() => {
    if (autoFocusSearch && searchInputRef.current) {
      searchInputRef.current.focus();
    }
  }, [autoFocusSearch]);

  // ── Fetch all active products once to derive active category IDs ─────────────
  const { data: allActiveProducts = [] } = useQuery<PublicProduct[]>({
    queryKey: ["mobile-split-all-products-for-categories"],
    queryFn: async () => {
      try {
        const { data } = await api.get("/search?limit=100");
        const list = (data.data?.products || data.data?.items || []) as PublicProduct[];
        if (list.length > 0) return list;
      } catch {
        // fallback
      }
      return DUMMY_PRODUCTS;
    },
    staleTime: 1000 * 60 * 5,
  });

  // ── Fetch categories tree (with hasProducts=true) ─────────────────────────────
  const { data: categories = [], isLoading: catsLoading } = useQuery<Category[]>({
    queryKey: ["categories-mobile-split"],
    queryFn: async () => {
      try {
        const { data } = await api.get("/categories?tree=true&hasProducts=true");
        const list = (data.data || []) as Category[];
        if (list.length > 0) return list;
      } catch {
        // fallback
      }
      return DUMMY_CATEGORIES as unknown as Category[];
    },
    staleTime: 1000 * 60 * 5,
  });

  // Filter out any category with 0 products (both via backend count & active products set)
  const activeCategoryIds = new Set(allActiveProducts.map((p) => p.categoryId).filter(Boolean));
  const activeCategoryNames = new Set(allActiveProducts.map((p) => p.categoryName?.toLowerCase()).filter(Boolean));
  const activeCategorySlugs = new Set(
    allActiveProducts.map((p) => (p as any).categorySlug || (p as any).category?.slug).filter(Boolean)
  );

  const visibleCategories = categories.filter((cat) => {
    if (Array.isArray(cat.children) && cat.children.length > 0) {
      return true;
    }
    // 1. If backend gave productCount, strictly respect it
    if (cat.productCount !== undefined) {
      return cat.productCount > 0;
    }
    // 2. If we have active products data, ensure category has at least one active product
    if (allActiveProducts.length > 0) {
      return (
        activeCategoryIds.has(cat.id) ||
        activeCategoryNames.has(cat.name?.toLowerCase()) ||
        activeCategorySlugs.has(cat.slug)
      );
    }
    return true;
  });

  const activeCategoryObj = selectedCategory
    ? visibleCategories.find((c) => c.slug === selectedCategory) || null
    : null;
  const activeSubcategories = activeCategoryObj?.children ?? [];
  const activeSubcategoryObj = selectedSubcategory
    ? activeSubcategories.find((s) => s.slug === selectedSubcategory) || null
    : null;
  const activeCategorySlug = selectedSubcategory || selectedCategory;

  // ── Fetch products for currently selected category or search query ──────────
  const isSearching = Boolean(debouncedSearch.trim());

  const location = useLocation();
  // Determine whether user is on the main Home page view (strictly NOT in search, NOT in filters, NOT in category views, and strictly on /)
  const isSearchingView = isSearching || Boolean(searchTerm.trim()) || mobileSearchOpen || hasActiveFilters || Boolean(initialQuery);
  const isCategoryView = tabParam === "categories" || leftMode === "categories" || Boolean(selectedCategory) || Boolean(initialCategory);
  const isHomeRoute = location.pathname === "/" && !tabParam && !initialQuery && !initialCategory;
  const isOnlyHomePage = isHomeRoute && !isSearchingView && !isCategoryView;
  const { data: productsData, isLoading: productsLoading } = useQuery({
    queryKey: [
      "mobile-split-products",
      selectedCategory,
      selectedSubcategory,
      debouncedSearch,
      sortBy,
      inStockOnly,
      dealsOnly,
      priceMax,
    ],
    queryFn: async () => {
      const params = new URLSearchParams();
      if (debouncedSearch.trim()) {
        params.set("q", debouncedSearch.trim());
      }
      if (activeCategorySlug) {
        params.set("category", activeCategorySlug);
      }
      if (sortBy && sortBy !== "relevance") {
        params.set("sort", sortBy);
      }
      if (inStockOnly) {
        params.set("inStock", "true");
      }
      if (priceMax < 100000) {
        params.set("maxPrice", String(priceMax * 100)); // convert rupees to paise
      }
      params.set("limit", "40");

      const endpoint =
        debouncedSearch.trim() || activeCategorySlug || hasActiveFilters
          ? `/search?${params.toString()}`
          : `/products?limit=24`;

      let items: PublicProduct[] = [];
      let total = 0;
      try {
        const { data } = await api.get(endpoint);
        if (data.data?.products) {
          items = data.data.products as PublicProduct[];
          total = data.data.total as number;
        } else if (data.data?.items) {
          items = data.data.items as PublicProduct[];
          total = data.data.total as number;
        }
      } catch (err) {
        console.warn("Mobile split products fetch failed, using fallback", err);
      }

      if (items.length === 0 && !debouncedSearch.trim() && !activeCategorySlug) {
        items = DUMMY_PRODUCTS;
        total = DUMMY_PRODUCTS.length;
      }

      // If dealsOnly is toggled, filter items that have active deals or discounts
      if (dealsOnly) {
        items = items.filter(
          (p) => p.pricing?.dealActive || (p.pricing?.savingsPercent ?? 0) > 10
        );
      }
      return { items, total };
    },
    staleTime: 1000 * 60 * 2,
  });

  // ── Fetch deals for promotional header ─────────────────────────────────────
  const { data: dealProductsData } = useQuery({
    queryKey: ["mobile-split-deals"],
    queryFn: async () => {
      try {
        const { data } = await api.get("/products?limit=8");
        const list = (data.data?.items || data.data?.products || []) as PublicProduct[];
        const filtered = list.filter((p) => p.pricing?.dealActive || (p.pricing?.savingsPercent ?? 0) > 15);
        if (filtered.length > 0) return filtered;
      } catch {
        // fallback
      }
      return DUMMY_PRODUCTS.filter((p) => p.pricing?.dealActive || (p.pricing?.savingsPercent ?? 0) > 15);
    },
    staleTime: 1000 * 60 * 5,
  });

  const products = productsData?.items ?? [];
  const dealProducts = dealProductsData ?? [];

  // ── Category & subcategory selection handlers ──────────────────────────────
  const handleSelectCategory = useCallback((slug: string | null) => {
    setSelectedCategory(slug);
    setSelectedSubcategory(null);
    if (rightPanelRef.current) {
      rightPanelRef.current.scrollTop = 0;
    }
  }, []);

  const handleSelectSubcategory = useCallback((subSlug: string | null) => {
    setSelectedSubcategory(subSlug);
    if (rightPanelRef.current) {
      rightPanelRef.current.scrollTop = 0;
    }
  }, []);

  // ── Service click handler ──────────────────────────────────────────────────
  const handleServiceClick = (service: ServiceItem) => {
    if (service.id === "delivery") {
      navigate("/delivery");
      return;
    }

    if (service.id === "carrier") {
      navigate("/carrier");
      return;
    }

    if (service.id === "shopping") {
      setActiveService("shopping");
      setLeftMode("categories");
      setSearchParams({ tab: "categories" });
      if (leftPanelRef.current) {
        leftPanelRef.current.scrollTop = 0;
      }
      return;
    }

    if (service.id === "more") {
      setLeftMode("categories");
      setSearchParams({ tab: "categories" });
      return;
    }

    if (service.comingSoon) {
      setActiveService(service.id);
      setToastMessage(service.hint || `${service.name} services are launching soon on Shopy!`);
      return;
    }
  };

  // ── Theme colors ───────────────────────────────────────────────────────────
  // Left sidebar background is lightened to distinct soft tone:
  // In light mode: '#F1F4F8' (differentiated soft cool gray vs '#FFFFFF' right product canvas)
  // In dark mode: '#1E293B' (differentiated lighter slate vs '#0F172A' dark product canvas)
  const bgLeft = isLight ? "#F1F4F8" : "#1E293B";
  const bgRight = isLight ? "#FFFFFF" : "#0F172A";
  const borderColor = isLight ? "#E2E8F0" : "rgba(255, 255, 255, 0.08)";
  const textPrimary = isLight ? "#0F172A" : "#F8FAFC";
  const textSecondary = isLight ? "#64748B" : "#94A3B8";
  const activeBg = isLight ? "rgba(255, 121, 0, 0.12)" : "rgba(255, 121, 0, 0.22)";
  const activeBorder = "#FF7900";

  return (
    <Box
      sx={{
        display: "flex",
        flex: 1,
        minHeight: 0,
        height: "100%",
        maxHeight: "100%",
        width: "100%",
        overflow: "hidden",
        bgcolor: bgRight,
      }}
    >
      {/* ════════════════════════ LEFT FIXED SIDEBAR ════════════════════════ */}
      <Box
        ref={leftPanelRef}
        sx={{
          // Perfectly balanced sidebar width: 78px on xs, 84px on sm
          width: { xs: 78, sm: 84 },
          minWidth: { xs: 78, sm: 84 },
          flexShrink: 0,
          height: "100%",
          minHeight: 0,
          overflowY: "auto",
          overflowX: "hidden",
          overscrollBehaviorY: "contain",
          bgcolor: bgLeft,
          borderRight: `1px solid ${borderColor}`,
          WebkitOverflowScrolling: "touch",
          touchAction: "pan-y",
          // HIDE SCROLLBAR IN LEFT SECTION COMPLETELY
          scrollbarWidth: "none", // Firefox
          msOverflowStyle: "none", // IE / Edge
          "&::-webkit-scrollbar": { display: "none" }, // Chrome / Safari / iOS
          display: "flex",
          flexDirection: "column",
          py: 0.5,
          pb: 3,
        }}
      >
        {/* If in CATEGORIES mode: show Back to Services button */}
        {leftMode === "categories" && (
          <Box
            onClick={() => {
              setLeftMode("services");
              setSelectedCategory(null);
              setSelectedSubcategory(null);
              setSearchParams({});
            }}
            role="button"
            tabIndex={0}
            sx={{
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              justifyContent: "center",
              flexShrink: 0,
              minHeight: 44,
              py: 0.5,
              px: 0.5,
              mx: 0.5,
              mb: 0.5,
              borderRadius: "8px",
              cursor: "pointer",
              bgcolor: isLight ? "rgba(255, 121, 0, 0.06)" : "rgba(255, 121, 0, 0.12)",
              border: `1px solid ${isLight ? "rgba(255, 121, 0, 0.25)" : "rgba(255, 121, 0, 0.4)"}`,
              transition: "all 0.18s",
              "&:hover": { bgcolor: activeBg },
            }}
          >
            <ArrowBackIcon sx={{ fontSize: 16, color: "#FF7900" }} />
            <Typography
              sx={{
                fontSize: "0.62rem",
                fontWeight: 800,
                color: "#FF7900",
                textAlign: "center",
                lineHeight: 1.1,
                mt: 0.2,
                whiteSpace: "nowrap",
              }}
            >
              Services
            </Typography>
          </Box>
        )}

        {/* ── Mode 1: SERVICES (The 8 Icons) ─────────────────────────────────── */}
        {leftMode === "services" &&
          SERVICES.map((item) => {
            const Icon = item.IconComponent;
            const isActive = activeService === item.id;
            const carrierOngoingCount = item.id === "carrier" ? activeCarrierCount : 0;
            return (
              <Box
                key={item.id}
                onClick={() => handleServiceClick(item)}
                role="button"
                tabIndex={0}
                sx={{
                  display: "flex",
                  flexDirection: "column",
                  alignItems: "center",
                  justifyContent: "center",
                  flexShrink: 0,
                  minHeight: 64,
                  py: 0.6,
                  px: 0.4,
                  mx: 0.35,
                  my: 0.25,
                  borderRadius: "8px",
                  cursor: "pointer",
                  userSelect: "none",
                  bgcolor: isActive
                    ? activeBg
                    : carrierOngoingCount > 0
                      ? isLight
                        ? "rgba(255, 121, 0, 0.07)"
                        : "rgba(255, 121, 0, 0.14)"
                      : "transparent",
                  borderLeft: isActive ? `3.5px solid ${activeBorder}` : "3.5px solid transparent",
                  transition: "all 0.18s ease",
                  "&:hover": {
                    bgcolor: isActive ? activeBg : (isLight ? "rgba(0,0,0,0.03)" : "rgba(255,255,255,0.04)"),
                  },
                }}
              >
                {/* 3D Service Icon */}
                <Badge
                  badgeContent={carrierOngoingCount}
                  max={99}
                  invisible={carrierOngoingCount <= 0}
                  overlap="circular"
                  sx={{
                    mb: 0.25,
                    "& .MuiBadge-badge": {
                      bgcolor: "#FF7900",
                      color: "#FFFFFF",
                      fontWeight: 900,
                      fontSize: "0.62rem",
                      minWidth: 18,
                      height: 18,
                      px: 0.5,
                      border: `2px solid ${isLight ? "#FFFFFF" : "#0F172A"}`,
                      boxShadow: "0 2px 6px rgba(255, 121, 0, 0.45)",
                    },
                  }}
                >
                  <Box
                    sx={{
                      width: 38,
                      height: 38,
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      flexShrink: 0,
                      transform: isActive ? "scale(1.05)" : "scale(1)",
                      transition: "transform 0.18s ease",
                    }}
                  >
                    <Icon />
                  </Box>
                </Badge>

                {/* Visible small text label under icon */}
                <Typography
                  sx={{
                    fontSize: "0.62rem",
                    fontWeight: isActive || carrierOngoingCount > 0 ? 800 : 700,
                    color: isActive || carrierOngoingCount > 0 ? "#FF7900" : textPrimary,
                    textAlign: "center",
                    lineHeight: 1.15,
                    whiteSpace: "normal",
                    wordBreak: "break-word",
                    px: 0.25,
                    width: "100%",
                    flexShrink: 0,
                    mt: 0.15,
                  }}
                >
                  {item.name}
                </Typography>
              </Box>
            );
          })}

        {/* ── Mode 2: CATEGORIES (only categories with products!) ─────────────── */}
        {leftMode === "categories" && (
          <>
            {/* "All" category button */}
            <Box
              onClick={() => handleSelectCategory(null)}
              role="button"
              tabIndex={0}
              sx={{
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                justifyContent: "center",
                flexShrink: 0,
                minHeight: 60,
                py: 0.65,
                px: 0.4,
                mx: 0.35,
                my: 0.25,
                borderRadius: "8px",
                cursor: "pointer",
                bgcolor: selectedCategory === null ? activeBg : "transparent",
                borderLeft: selectedCategory === null ? `3.5px solid ${activeBorder}` : "3.5px solid transparent",
                transition: "all 0.18s ease",
              }}
            >
              <Box
                sx={{
                  width: 34,
                  height: 34,
                  borderRadius: "8px",
                  bgcolor: selectedCategory === null ? "rgba(255,121,0,0.2)" : (isLight ? "#E2E8F0" : "#1E293B"),
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  mb: 0.3,
                }}
              >
                <GridViewIcon sx={{ fontSize: 18, color: selectedCategory === null ? "#FF7900" : textSecondary }} />
              </Box>
              <Typography
                sx={{
                  fontSize: "0.64rem",
                  fontWeight: selectedCategory === null ? 800 : 700,
                  color: selectedCategory === null ? "#FF7900" : textPrimary,
                  textAlign: "center",
                  lineHeight: 1.2,
                }}
              >
                All
              </Typography>
            </Box>

            {/* List of Categories or Selected Category + Subcategories */}
            {catsLoading
              ? Array.from({ length: 5 }).map((_, i) => (
                  <Box key={i} sx={{ px: 1, py: 0.75, textAlign: "center", flexShrink: 0 }}>
                    <Skeleton variant="rounded" width={34} height={34} sx={{ mx: "auto", mb: 0.5, borderRadius: "8px" }} />
                    <Skeleton variant="text" width="80%" sx={{ mx: "auto", fontSize: "0.6rem" }} />
                  </Box>
                ))
              : (() => {
                  const renderSidebarTile = (
                    cat: Category,
                    isSelected: boolean,
                    onClick: () => void,
                    isSubcategory = false
                  ) => (
                    <Box
                      key={cat.id}
                      onClick={onClick}
                      role="button"
                      tabIndex={0}
                      sx={{
                        display: "flex",
                        flexDirection: "column",
                        alignItems: "center",
                        justifyContent: "flex-start",
                        flexShrink: 0,
                        minHeight: isSubcategory ? 48 : 62,
                        py: isSubcategory ? 0.45 : 0.65,
                        px: 0.35,
                        mx: 0.35,
                        my: isSubcategory ? 0.2 : 0.25,
                        borderRadius: "8px",
                        cursor: "pointer",
                        bgcolor: isSelected
                          ? isSubcategory
                            ? isLight
                              ? "rgba(255,121,0,0.12)"
                              : "rgba(255,121,0,0.2)"
                            : activeBg
                          : "transparent",
                        borderLeft: isSelected ? `3.5px solid ${activeBorder}` : "3.5px solid transparent",
                        transition: "all 0.18s ease",
                        "&:hover": {
                          bgcolor: isSelected ? activeBg : (isLight ? "rgba(0,0,0,0.03)" : "rgba(255,255,255,0.04)"),
                        },
                      }}
                    >
                      {cat.image ? (
                        <Box
                          component="img"
                          src={cat.image}
                          alt={cat.name}
                          onError={(e) => {
                            (e.currentTarget as HTMLImageElement).style.display = "none";
                          }}
                          sx={{
                            width: isSubcategory ? 26 : 34,
                            height: isSubcategory ? 26 : 34,
                            borderRadius: isSubcategory ? "50%" : "8px",
                            objectFit: "cover",
                            mb: 0.28,
                            border: isSelected ? `2px solid #FF7900` : `1px solid ${borderColor}`,
                            flexShrink: 0,
                          }}
                        />
                      ) : (
                        <Box
                          sx={{
                            width: isSubcategory ? 26 : 34,
                            height: isSubcategory ? 26 : 34,
                            borderRadius: isSubcategory ? "50%" : "8px",
                            bgcolor: isSelected
                              ? "rgba(255,121,0,0.18)"
                              : isSubcategory
                                ? isLight
                                  ? "#F1F5F9"
                                  : "#1E293B"
                                : isLight
                                  ? "#E2E8F0"
                                  : "#1E293B",
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "center",
                            mb: 0.28,
                            border: isSelected ? `2px solid #FF7900` : "1px solid transparent",
                            flexShrink: 0,
                          }}
                        >
                          {getCategoryIcon(cat.name, cat.slug)}
                        </Box>
                      )}

                      <Typography
                        sx={{
                          fontSize: isSubcategory ? "0.58rem" : "0.64rem",
                          fontWeight: isSelected ? 800 : isSubcategory ? 500 : 700,
                          color: isSelected ? "#FF7900" : isSubcategory ? textSecondary : textPrimary,
                          textAlign: "center",
                          lineHeight: 1.18,
                          width: "100%",
                          px: 0.2,
                          display: "-webkit-box",
                          WebkitLineClamp: 2,
                          WebkitBoxOrient: "vertical",
                          overflow: "hidden",
                          wordBreak: "break-word",
                        }}
                      >
                        {cat.name}
                      </Typography>
                    </Box>
                  );

                  if (selectedCategory && activeCategoryObj) {
                    return (
                      <Box
                        sx={{
                          mx: 0.35,
                          my: 0.25,
                          borderRadius: "10px",
                          border: `1.5px solid ${isLight ? "rgba(255,121,0,0.4)" : "rgba(255,121,0,0.5)"}`,
                          bgcolor: isLight ? "#FFFFFF" : "#0F172A",
                          overflow: "hidden",
                          flexShrink: 0,
                        }}
                      >
                        {/* Distinct Parent Category Header */}
                        <Box
                          sx={{
                            bgcolor: isLight ? "#FFF0E0" : "rgba(255,121,0,0.18)",
                            borderBottom: `1px solid ${isLight ? "rgba(255,121,0,0.25)" : "rgba(255,121,0,0.35)"}`,
                            pt: 0.25,
                            pb: 0.45,
                          }}
                        >
                          {renderSidebarTile(
                            activeCategoryObj,
                            selectedSubcategory === null,
                            () => handleSelectSubcategory(null)
                          )}
                          {activeSubcategories.length > 0 && (
                            <Typography
                              sx={{
                                fontSize: "0.5rem",
                                fontWeight: 800,
                                letterSpacing: "0.05em",
                                textTransform: "uppercase",
                                color: "#EA580C",
                                textAlign: "center",
                                mt: -0.15,
                              }}
                            >
                              ▾ Sub-items
                            </Typography>
                          )}
                        </Box>

                        {/* Clean Subordinate Sub-Category Mini-Tiles */}
                        {activeSubcategories.length > 0 && (
                          <Box
                            sx={{
                              pt: 0.35,
                              pb: 0.45,
                              display: "flex",
                              flexDirection: "column",
                            }}
                          >
                            {activeSubcategories.map((sub) =>
                              renderSidebarTile(
                                sub,
                                selectedSubcategory === sub.slug,
                                () => handleSelectSubcategory(sub.slug),
                                true
                              )
                            )}
                          </Box>
                        )}
                      </Box>
                    );
                  }

                  return visibleCategories.map((cat) =>
                    renderSidebarTile(
                      cat,
                      selectedCategory === cat.slug,
                      () => handleSelectCategory(cat.slug)
                    )
                  );
                })()}
          </>
        )}
      </Box>

      {/* ════════════════════════ RIGHT PRODUCTS PANEL ════════════════════════ */}
      <Box
        ref={rightPanelRef}
        sx={{
          flex: 1,
          height: "100%",
          minHeight: 0,
          overflowY: "auto",
          overflowX: "hidden",
          overscrollBehaviorY: "contain",
          bgcolor: bgRight,
          WebkitOverflowScrolling: "touch",
          touchAction: "pan-y",
          "&::-webkit-scrollbar": { width: 3 },
          "&::-webkit-scrollbar-thumb": { bgcolor: "rgba(255, 121, 0, 0.5)", borderRadius: 4 },
        }}
      >
        <PullToRefreshContainer
          scrollContainerRef={rightPanelRef}
          onRefresh={async () => {
            await queryClient.invalidateQueries();
            await queryClient.refetchQueries({ type: "active" });
          }}
        >
        {/* ── SEARCH INPUT INSIDE RIGHT SECTION ON TOP (Hidden by default, shown on search button click or active search) ── */}
        {(mobileSearchOpen || Boolean(searchTerm.trim())) && (
          <Box
            sx={{
              p: 1,
              pb: 0.75,
              bgcolor: isLight ? "#FFFFFF" : "#0F172A",
              borderBottom: `1px solid ${borderColor}`,
              position: "sticky",
              top: 0,
              zIndex: 15,
            }}
          >
            <Box
              component="form"
              onSubmit={(e) => {
                e.preventDefault();
                if (searchInputRef.current) {
                  searchInputRef.current.blur();
                }
              }}
              sx={{
                display: "flex",
                alignItems: "center",
                gap: 0.75,
              }}
            >
              <Box
                sx={{
                  display: "flex",
                  flex: 1,
                  alignItems: "center",
                  bgcolor: isLight ? "#F1F5F9" : "rgba(255, 255, 255, 0.08)",
                  borderRadius: "10px",
                  px: 1.25,
                  py: 0.4,
                  border: `1px solid ${isLight ? "#E2E8F0" : "rgba(255, 255, 255, 0.12)"}`,
                  "&:focus-within": {
                    bgcolor: isLight ? "#FFFFFF" : "rgba(255, 255, 255, 0.12)",
                    borderColor: "#FF7900",
                    boxShadow: "0 0 0 2px rgba(255, 121, 0, 0.15)",
                  },
                  transition: "all 0.18s ease",
                }}
              >
                <SearchIcon sx={{ color: isLight ? "#94A3B8" : "rgba(255,255,255,0.6)", mr: 1, fontSize: 18 }} />
                <InputBase
                  inputRef={searchInputRef}
                  placeholder="Search products, brands…"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  fullWidth
                  sx={{
                    color: textPrimary,
                    fontSize: "0.82rem",
                    "& input::placeholder": { color: textSecondary, opacity: 1 },
                  }}
                />
                {searchTerm && (
                  <IconButton
                    size="small"
                    onClick={() => {
                      setSearchTerm("");
                      if (searchInputRef.current) searchInputRef.current.focus();
                    }}
                    sx={{ p: 0.25, color: textSecondary }}
                  >
                    <CloseIcon sx={{ fontSize: 16 }} />
                  </IconButton>
                )}
              </Box>

              {/* Filter icon button while searching */}
              <IconButton
                onClick={() => setFilterDrawerOpen(true)}
                size="small"
                sx={{
                  bgcolor: hasActiveFilters
                    ? (isLight ? "rgba(255,121,0,0.12)" : "rgba(255,121,0,0.25)")
                    : (isLight ? "#F1F5F9" : "rgba(255,255,255,0.08)"),
                  border: `1px solid ${
                    hasActiveFilters
                      ? "#FF7900"
                      : (isLight ? "#E2E8F0" : "rgba(255,255,255,0.12)")
                  }`,
                  borderRadius: "10px",
                  p: 0.65,
                  color: hasActiveFilters ? "#FF7900" : (isLight ? "#475569" : "#CBD5E1"),
                  "&:hover": {
                    bgcolor: isLight ? "rgba(255,121,0,0.18)" : "rgba(255,121,0,0.3)",
                    color: "#FF7900",
                  },
                  transition: "all 0.18s ease",
                }}
                aria-label="Filter products"
                title="Filter products"
              >
                <Badge
                  variant="dot"
                  invisible={!hasActiveFilters}
                  sx={{
                    "& .MuiBadge-badge": {
                      bgcolor: "#FF7900",
                    },
                  }}
                >
                  <TuneIcon sx={{ fontSize: 18 }} />
                </Badge>
              </IconButton>

              <Button
                size="small"
                onClick={() => {
                  setSearchTerm("");
                  closeMobileSearch();
                }}
                sx={{
                  minWidth: "auto",
                  px: 1,
                  py: 0.5,
                  fontSize: "0.75rem",
                  fontWeight: 700,
                  color: "#FF7900",
                  textTransform: "none",
                  whiteSpace: "nowrap",
                }}
              >
                Close
              </Button>
            </Box>
          </Box>
        )}

        {/* Compact Breadcrumbs when browsing categories or search */}
        {(isCategoryView || isSearching) && (
          <Box
            sx={{
              px: 1.5,
              py: 0.65,
              borderBottom: `1px solid ${borderColor}`,
              bgcolor: isLight ? "#FFFFFF" : "#0F172A",
            }}
          >
            <PageBreadcrumbs
              compact
              items={(() => {
                const trail: BreadcrumbItem[] = [
                  {
                    label: "Home",
                    onClick: () => {
                      setSearchTerm("");
                      setSelectedCategory(null);
                      setSelectedSubcategory(null);
                      setLeftMode("services");
                      setSearchParams({});
                      closeMobileSearch();
                    },
                  },
                ];

                if (isSearching) {
                  trail.push({ label: `Search: "${debouncedSearch}"` });
                } else if (selectedCategory) {
                  trail.push({
                    label: "Categories",
                    onClick: () => handleSelectCategory(null),
                  });
                  const catLabel = activeCategoryObj?.name || selectedCategory;
                  if (selectedSubcategory) {
                    trail.push({
                      label: catLabel,
                      onClick: () => handleSelectSubcategory(null),
                    });
                    trail.push({
                      label: activeSubcategoryObj?.name || selectedSubcategory,
                    });
                  } else {
                    trail.push({ label: catLabel });
                  }
                } else if (isCategoryView) {
                  trail.push({ label: "Categories" });
                }

                return trail;
              })()}
            />
          </Box>
        )}

        {/* Section title & count header */}
        <Box
          sx={{
            px: 1.5,
            py: 0.85,
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            borderBottom: `1px solid ${borderColor}`,
            bgcolor: isLight ? "#FAFBFC" : "#0F172A",
          }}
        >
          <Box sx={{ display: "flex", alignItems: "center", gap: 0.75, minWidth: 0 }}>
            {isSearching ? (
              <SearchIcon sx={{ fontSize: 17, color: "#FF7900", flexShrink: 0 }} />
            ) : selectedCategory ? (
              <CategoryIcon sx={{ fontSize: 17, color: "#FF7900", flexShrink: 0 }} />
            ) : (
              <ShoppingBagIcon sx={{ fontSize: 17, color: "#FF7900", flexShrink: 0 }} />
            )}
            <Typography
              sx={{
                fontSize: "0.82rem",
                fontWeight: 900,
                color: textPrimary,
                whiteSpace: "nowrap",
                overflow: "hidden",
                textOverflow: "ellipsis",
              }}
            >
              {isSearching
                ? `Results for "${debouncedSearch}"`
                : selectedSubcategory
                ? activeSubcategoryObj?.name || selectedSubcategory
                : selectedCategory
                ? activeCategoryObj?.name || selectedCategory
                : "Top Deals & Catalog"}
            </Typography>
          </Box>

          <Box sx={{ display: "flex", alignItems: "center", gap: 0.75, flexShrink: 0 }}>
            {hasActiveFilters && (
              <Chip
                label="Filtered"
                size="small"
                onClick={() => setFilterDrawerOpen(true)}
                onDelete={resetFilters}
                sx={{
                  height: 20,
                  fontSize: "0.6rem",
                  fontWeight: 800,
                  bgcolor: "rgba(255,121,0,0.12)",
                  color: "#FF7900",
                  border: "1px solid rgba(255,121,0,0.3)",
                  "& .MuiChip-deleteIcon": {
                    color: "#FF7900",
                    fontSize: 14,
                    "&:hover": { color: "#D92D20" },
                  },
                }}
              />
            )}
            {isSearching && (
              <Chip
                label="Clear"
                size="small"
                onClick={() => setSearchTerm("")}
                sx={{
                  height: 20,
                  fontSize: "0.6rem",
                  fontWeight: 700,
                  cursor: "pointer",
                }}
              />
            )}
            {!productsLoading && (
              <Chip
                label={`${products.length} items`}
                size="small"
                sx={{
                  height: 20,
                  fontSize: "0.62rem",
                  fontWeight: 800,
                  bgcolor: isLight ? "rgba(255,121,0,0.12)" : "rgba(255,121,0,0.22)",
                  color: "#FF7900",
                }}
              />
            )}
          </Box>
        </Box>

        {/* If user clicked a Coming Soon Service in Services view */}
        {leftMode === "services" && activeService !== "shopping" && !isSearching && (
          <Box
            sx={{
              p: 2,
              m: 1.5,
              borderRadius: "12px",
              bgcolor: isLight ? "#F8FAFC" : "#1E293B",
              border: `1px solid ${borderColor}`,
              textAlign: "center",
            }}
          >
            <Typography sx={{ fontSize: "1.8rem", mb: 1 }}>
              {activeService === "flight"
                ? "✈️"
                : activeService === "hotel"
                ? "🏨"
                : activeService === "taxi"
                ? "🚕"
                : activeService === "recharge"
                ? "📱"
                : activeService === "bills"
                ? "📄"
                : activeService === "gift-card"
                ? "🎁"
                : "✨"}
            </Typography>
            <Typography variant="subtitle2" sx={{ fontWeight: 800, color: textPrimary, mb: 0.5 }}>
              {SERVICES.find((s) => s.id === activeService)?.name} Launching Soon
            </Typography>
            <Typography variant="caption" sx={{ color: textSecondary, display: "block", mb: 1.5 }}>
              {SERVICES.find((s) => s.id === activeService)?.hint}
            </Typography>
            <Button
              size="small"
              variant="contained"
              onClick={() => {
                setActiveService("shopping");
                setLeftMode("categories");
              }}
              sx={{
                bgcolor: "#FF7900",
                color: "#fff",
                fontWeight: 800,
                fontSize: "0.72rem",
                textTransform: "none",
                borderRadius: "8px",
                "&:hover": { bgcolor: "#E06B00" },
              }}
            >
              Browse Shopping Products
            </Button>
          </Box>
        )}

        {/* Front Animated Theme-Based Launch Banner (Starting January 2027) */}
        {isOnlyHomePage && activeService === "shopping" && (
          <LaunchCountdownBanner
            compact
            onAction={() => {
              setActiveService("shopping");
              setLeftMode("categories");
            }}
          />
        )}

        {/* Hot Deals & Offers: ONLY displayed on Home page, NOT in search and NOT in category views */}
        {isOnlyHomePage && dealProducts.length > 0 && (
          <Box sx={{ pt: 1, pb: 0.5, borderBottom: `1px solid ${borderColor}` }}>
            <Box sx={{ px: 1.5, pb: 0.75, display: "flex", alignItems: "center", gap: 0.5 }}>
              <DealIcon sx={{ fontSize: 16, color: "#D92D20" }} />
              <Typography sx={{ fontSize: "0.75rem", fontWeight: 900, color: "#D92D20" }}>
                Hot Deals & Offers
              </Typography>
            </Box>
            <Box
              sx={{
                display: "flex",
                gap: 1,
                overflowX: "auto",
                px: 1.5,
                pb: 1,
                "&::-webkit-scrollbar": { display: "none" },
              }}
            >
              {dealProducts.slice(0, 5).map((deal) => (
                <Box
                  key={deal.id}
                  onClick={() => navigate(`/products/${deal.slug}`)}
                  sx={{
                    width: 120,
                    flexShrink: 0,
                    borderRadius: "8px",
                    bgcolor: isLight ? "#F8FAFC" : "#1E293B",
                    border: `1px solid ${borderColor}`,
                    p: 0.75,
                    cursor: "pointer",
                  }}
                >
                  <Box
                    component="img"
                    src={deal.images?.[0]?.url || "https://images.unsplash.com/photo-1505740420928-5e560c06d30e?w=300&q=80"}
                    alt={deal.name}
                    sx={{ width: "100%", height: 75, objectFit: "cover", borderRadius: "6px", mb: 0.5 }}
                  />
                  <Typography
                    sx={{
                      fontSize: "0.65rem",
                      fontWeight: 700,
                      color: textPrimary,
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      whiteSpace: "nowrap",
                    }}
                  >
                    {deal.name}
                  </Typography>
                  <Typography sx={{ fontSize: "0.7rem", fontWeight: 900, color: "#FF7900" }}>
                    ₹{((deal.pricing?.applicablePrice ?? deal.pricing?.sellingPrice ?? 0) / 100).toLocaleString("en-IN", { maximumFractionDigits: 2 })}{" "}
                    <Box component="span" sx={{ fontSize: "0.56rem", fontWeight: 700, color: "#16a34a" }}>
                      Incl. GST
                    </Box>
                  </Typography>
                </Box>
              ))}
            </Box>
          </Box>
        )}

        {/* 2-Column Product Grid */}
        <Box sx={{ p: { xs: 0.75, sm: 1.25 }, pb: { xs: 3, sm: 4 } }}>
          {productsLoading ? (
            <Grid container spacing={0.75}>
              {Array.from({ length: 6 }).map((_, i) => (
                <Grid item xs={6} key={i}>
                  <Skeleton variant="rounded" width="100%" sx={{ aspectRatio: "3/4", borderRadius: "8px" }} />
                </Grid>
              ))}
            </Grid>
          ) : products.length === 0 ? (
            <Box
              sx={{
                py: 6,
                px: 2,
                textAlign: "center",
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                gap: 1,
              }}
            >
              <Typography sx={{ fontSize: "2.2rem" }}>🛒</Typography>
              <Typography sx={{ fontWeight: 800, fontSize: "0.85rem", color: textPrimary }}>
                {isSearching ? `No products matching "${debouncedSearch}"` : "No products found"}
              </Typography>
              <Typography sx={{ fontSize: "0.72rem", color: textSecondary }}>
                {isSearching ? "Try searching with other keywords" : "Try selecting another category on the left sidebar"}
              </Typography>
              <Button
                size="small"
                variant="outlined"
                onClick={() => {
                  setSearchTerm("");
                  handleSelectCategory(null);
                }}
                sx={{
                  borderColor: "#FF7900",
                  color: "#FF7900",
                  fontWeight: 700,
                  fontSize: "0.72rem",
                  mt: 0.5,
                }}
              >
                View All Products
              </Button>
            </Box>
          ) : (
            <Grid container spacing={0.75}>
              {products.map((product) => (
                <Grid item xs={6} key={product.id}>
                  <ProductCard product={product} />
                </Grid>
              ))}
            </Grid>
          )}
        </Box>
        </PullToRefreshContainer>
      </Box>

      {/* ════════════════════════ FILTER POPUP / BOTTOM SHEET ════════════════════════ */}
      <Drawer
        anchor="bottom"
        open={filterDrawerOpen}
        onClose={() => setFilterDrawerOpen(false)}
        PaperProps={{
          sx: {
            borderTopLeftRadius: "20px",
            borderTopRightRadius: "20px",
            maxHeight: "85vh",
            bgcolor: isLight ? "#FFFFFF" : "#0F172A",
            color: textPrimary,
            display: "flex",
            flexDirection: "column",
            overflow: "hidden",
            boxShadow: "0 -8px 30px rgba(0,0,0,0.25)",
          },
        }}
      >
        {/* Swipe drag indicator bar */}
        <Box sx={{ pt: 1.5, pb: 0.5, display: "flex", justifyContent: "center" }}>
          <Box sx={{ width: 40, height: 4, borderRadius: 2, bgcolor: isLight ? "#CBD5E1" : "#334155" }} />
        </Box>

        {/* Header */}
        <Box
          sx={{
            px: 2.5,
            py: 1.5,
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            borderBottom: `1px solid ${borderColor}`,
          }}
        >
          <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
            <TuneIcon sx={{ color: "#FF7900", fontSize: 20 }} />
            <Typography sx={{ fontWeight: 900, fontSize: "1rem" }}>
              Filter & Sort
            </Typography>
            {hasActiveFilters && (
              <Chip
                label={`${activeFiltersCount} active`}
                size="small"
                sx={{
                  height: 20,
                  fontSize: "0.65rem",
                  fontWeight: 800,
                  bgcolor: "rgba(255,121,0,0.15)",
                  color: "#FF7900",
                }}
              />
            )}
          </Box>
          <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
            {hasActiveFilters && (
              <Button
                size="small"
                onClick={resetFilters}
                startIcon={<ResetIcon sx={{ fontSize: 15 }} />}
                sx={{
                  color: "#FF7900",
                  textTransform: "none",
                  fontWeight: 700,
                  fontSize: "0.75rem",
                  p: 0.5,
                }}
              >
                Reset
              </Button>
            )}
            <IconButton
              size="small"
              onClick={() => setFilterDrawerOpen(false)}
              sx={{ color: textSecondary, p: 0.5 }}
            >
              <CloseIcon sx={{ fontSize: 20 }} />
            </IconButton>
          </Box>
        </Box>

        {/* Scrollable Filters Body */}
        <Box sx={{ p: 2.5, overflowY: "auto", flex: 1, display: "flex", flexDirection: "column", gap: 2.5 }}>
          {/* 1. Sort Options */}
          <Box>
            <Typography sx={{ fontWeight: 800, fontSize: "0.82rem", color: textPrimary, mb: 1.25 }}>
              Sort Products By
            </Typography>
            <Box sx={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 1 }}>
              {[
                { label: "Featured", value: "relevance" },
                { label: "Price: Low to High", value: "price_asc" },
                { label: "Price: High to Low", value: "price_desc" },
                { label: "Newest Arrivals", value: "newest" },
              ].map((opt) => (
                <Button
                  key={opt.value}
                  variant={sortBy === opt.value ? "contained" : "outlined"}
                  onClick={() => setSortBy(opt.value)}
                  size="small"
                  sx={{
                    justifyContent: "flex-start",
                    textTransform: "none",
                    fontWeight: 700,
                    fontSize: "0.75rem",
                    py: 1,
                    px: 1.5,
                    borderRadius: "10px",
                    bgcolor: sortBy === opt.value ? "#FF7900 !important" : "transparent",
                    color: sortBy === opt.value ? "#FFFFFF" : textPrimary,
                    borderColor: sortBy === opt.value ? "#FF7900" : borderColor,
                    "&:hover": {
                      borderColor: "#FF7900",
                    },
                  }}
                >
                  {opt.label}
                </Button>
              ))}
            </Box>
          </Box>

          <Divider sx={{ borderColor }} />

          {/* 2. Price Budget Limit */}
          <Box>
            <Box sx={{ display: "flex", justifyContent: "space-between", alignItems: "center", mb: 1 }}>
              <Typography sx={{ fontWeight: 800, fontSize: "0.82rem", color: textPrimary }}>
                Max Price
              </Typography>
              <Typography sx={{ fontWeight: 900, fontSize: "0.85rem", color: "#FF7900" }}>
                {priceMax >= 100000 ? "Any Price" : `Under ₹${priceMax.toLocaleString("en-IN")}`}
              </Typography>
            </Box>
            <Slider
              value={priceMax}
              min={1000}
              max={100000}
              step={2000}
              onChange={(_, val) => setPriceMax(val as number)}
              sx={{
                color: "#FF7900",
                "& .MuiSlider-thumb": {
                  boxShadow: "0 2px 8px rgba(255, 121, 0, 0.4)",
                },
              }}
            />
            {/* Quick price chips */}
            <Box sx={{ display: "flex", gap: 1, flexWrap: "wrap", mt: 1 }}>
              {[
                { label: "Under ₹3k", val: 3000 },
                { label: "Under ₹10k", val: 10000 },
                { label: "Under ₹25k", val: 25000 },
                { label: "All Prices", val: 100000 },
              ].map((chip) => (
                <Chip
                  key={chip.label}
                  label={chip.label}
                  onClick={() => setPriceMax(chip.val)}
                  clickable
                  size="small"
                  sx={{
                    fontWeight: 700,
                    fontSize: "0.7rem",
                    bgcolor: priceMax === chip.val ? "rgba(255,121,0,0.18)" : (isLight ? "#F1F5F9" : "rgba(255,255,255,0.06)"),
                    color: priceMax === chip.val ? "#FF7900" : textSecondary,
                    border: priceMax === chip.val ? "1px solid #FF7900" : "1px solid transparent",
                  }}
                />
              ))}
            </Box>
          </Box>

          <Divider sx={{ borderColor }} />

          {/* 3. Availability & Deals Switches */}
          <Box sx={{ display: "flex", flexDirection: "column", gap: 1.5 }}>
            <Box sx={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <Box>
                <Typography sx={{ fontWeight: 800, fontSize: "0.82rem", color: textPrimary }}>
                  In Stock Only
                </Typography>
                <Typography sx={{ fontSize: "0.7rem", color: textSecondary }}>
                  Hide items currently out of stock
                </Typography>
              </Box>
              <Switch
                checked={inStockOnly}
                onChange={(e) => setInStockOnly(e.target.checked)}
                sx={{
                  "& .Mui-checked": { color: "#FF7900" },
                  "& .Mui-checked + .MuiSwitch-track": { bgcolor: "#FF7900 !important" },
                }}
              />
            </Box>

            <Box sx={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <Box>
                <Typography sx={{ fontWeight: 800, fontSize: "0.82rem", color: textPrimary }}>
                  Special Deals & Discounts
                </Typography>
                <Typography sx={{ fontSize: "0.7rem", color: textSecondary }}>
                  Show items with active sale prices
                </Typography>
              </Box>
              <Switch
                checked={dealsOnly}
                onChange={(e) => setDealsOnly(e.target.checked)}
                sx={{
                  "& .Mui-checked": { color: "#FF7900" },
                  "& .Mui-checked + .MuiSwitch-track": { bgcolor: "#FF7900 !important" },
                }}
              />
            </Box>
          </Box>
        </Box>

        {/* Sticky Apply Action Bar */}
        <Box
          sx={{
            p: 2,
            px: 2.5,
            borderTop: `1px solid ${borderColor}`,
            bgcolor: isLight ? "#FAFAFA" : "#0F172A",
            display: "flex",
            alignItems: "center",
            gap: 1.5,
          }}
        >
          <Button
            variant="outlined"
            onClick={resetFilters}
            sx={{
              flex: 1,
              py: 1,
              borderRadius: "10px",
              borderColor: borderColor,
              color: textSecondary,
              fontWeight: 800,
              fontSize: "0.8rem",
              textTransform: "none",
            }}
          >
            Clear All
          </Button>

          <Button
            variant="contained"
            onClick={() => setFilterDrawerOpen(false)}
            sx={{
              flex: 2,
              py: 1,
              borderRadius: "10px",
              bgcolor: "#FF7900",
              color: "#FFFFFF",
              fontWeight: 900,
              fontSize: "0.82rem",
              textTransform: "none",
              boxShadow: "0 4px 14px rgba(255, 121, 0, 0.35)",
              "&:hover": { bgcolor: "#E06B00" },
            }}
          >
            Apply Filters {products.length > 0 ? `(${products.length})` : ""}
          </Button>
        </Box>
      </Drawer>

      {/* Toast Alert for Coming Soon Services */}
      <Snackbar
        open={Boolean(toastMessage)}
        autoHideDuration={3000}
        onClose={() => setToastMessage(null)}
        anchorOrigin={{ vertical: "bottom", horizontal: "center" }}
      >
        <Alert
          onClose={() => setToastMessage(null)}
          severity="info"
          variant="filled"
          sx={{
            width: "100%",
            borderRadius: 2,
            fontWeight: 700,
            fontSize: "0.78rem",
            bgcolor: "#0F172A",
            color: "#FFFFFF",
            boxShadow: "0 8px 24px rgba(0,0,0,0.3)",
            "& .MuiAlert-icon": { color: "#FF7900" },
          }}
        >
          {toastMessage}
        </Alert>
      </Snackbar>
    </Box>
  );
}
