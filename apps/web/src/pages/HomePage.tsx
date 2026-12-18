import { useQuery } from "@tanstack/react-query";
import { Link as RouterLink, useNavigate } from "react-router";
import {
  Box, Container, Typography, Button, Grid, Chip,
  CircularProgress, Stack, Paper, Avatar, useTheme, Skeleton, useMediaQuery,
} from "@mui/material";
import {
  LocalShipping as ShippingIcon,
  Security as SecurityIcon,
  Autorenew as ReturnIcon,
  Headphones as SupportIcon,
  ArrowForward as ArrowForwardIcon,
  ElectricBolt as BoltIcon,
  Verified as VerifiedIcon,
  Headphones as HeadphonesIcon,
  Checkroom as CheckroomIcon,
  Watch as WatchIcon,
  Coffee as CoffeeIcon,
  FitnessCenter as FitnessCenterIcon,
  MenuBook as MenuBookIcon,
  Weekend as WeekendIcon,
  Category as CategoryIcon,
} from "@mui/icons-material";
import api from "../api/client";
import ProductCard from "../components/ProductCard";
import MobilePromoFeed from "../components/MobilePromoFeed";
import QuickServicesGrid from "../components/QuickServicesGrid";
import MobileSplitStorefront from "../components/MobileSplitHome";
import LaunchCountdownBanner from "../components/LaunchCountdownBanner";
import { DUMMY_PRODUCTS, DUMMY_CATEGORIES } from "../data/dummyData";
import type { PublicProduct } from "@ornate/types";


interface CategoryDisplayMeta {
  image: string;
  tag: string;
  icon: React.ReactNode;
  subtitle: string;
}

const CATEGORY_META: Record<string, CategoryDisplayMeta> = {
  electronics: {
    image: "https://images.unsplash.com/photo-1505740420928-5e560c06d30e?auto=format&fit=crop&w=1200&q=85",
    tag: "AUDIO & GEAR",
    icon: <HeadphonesIcon sx={{ fontSize: 16 }} />,
    subtitle: "Headphones, mechanical keyboards, and personal audio",
  },
  clothing: {
    image: "https://images.unsplash.com/photo-1490481651871-ab68de25d43d?auto=format&fit=crop&w=1000&q=85",
    tag: "APPAREL",
    icon: <CheckroomIcon sx={{ fontSize: 16 }} />,
    subtitle: "Essentials, casual wear, and outerwear for everyday use",
  },
  accessories: {
    image: "https://images.unsplash.com/photo-1523275335684-37898b6baf30?auto=format&fit=crop&w=800&q=85",
    tag: "ACCESSORIES",
    icon: <WatchIcon sx={{ fontSize: 16 }} />,
    subtitle: "Watches, wallets, and everyday carry items",
  },
  "home-kitchen": {
    image: "https://images.unsplash.com/photo-1517668808822-9ebb02f2a0e6?auto=format&fit=crop&w=800&q=85",
    tag: "HOME & KITCHEN",
    icon: <CoffeeIcon sx={{ fontSize: 16 }} />,
    subtitle: "Coffee makers, cookware, and home organisation",
  },
  sports: {
    image: "https://images.unsplash.com/photo-1542291026-7eec264c27ff?auto=format&fit=crop&w=800&q=85",
    tag: "FITNESS",
    icon: <FitnessCenterIcon sx={{ fontSize: 16 }} />,
    subtitle: "Running shoes, training gear, and outdoor equipment",
  },
  books: {
    image: "https://images.unsplash.com/photo-1544716278-ca5e3f4abd8c?auto=format&fit=crop&w=800&q=85",
    tag: "BOOKS",
    icon: <MenuBookIcon sx={{ fontSize: 16 }} />,
    subtitle: "Design, architecture, and reference editions",
  },
  furnitures: {
    image: "https://images.unsplash.com/photo-1555041469-a586c61ea9bc?auto=format&fit=crop&w=1000&q=85",
    tag: "FURNITURE",
    icon: <WeekendIcon sx={{ fontSize: 16 }} />,
    subtitle: "Living room sofas, beds, dining sets, office & outdoor furniture",
  },
};

const DEFAULT_CATEGORY_META: CategoryDisplayMeta = {
  image: "https://images.unsplash.com/photo-1441986300917-64674bd600d8?auto=format&fit=crop&w=800&q=85",
  tag: "CATEGORY",
  icon: <CategoryIcon sx={{ fontSize: 16 }} />,
  subtitle: "Browse products in this category",
};

export default function HomePage() {
  const navigate = useNavigate();
  const theme = useTheme();
  const isLight = theme.palette.mode === "light";

  const { data: productsData, isLoading } = useQuery({
    queryKey: ["featured-products"],
    queryFn: async () => {
      try {
        const { data } = await api.get("/products?limit=12");
        const items = (data.data?.items || data.data?.products || (Array.isArray(data.data) ? data.data : [])) as PublicProduct[];
        const total = (data.data?.total as number) || items.length;
        if (items.length > 0) return { items, total };
      } catch (err) {
        console.warn("Featured products fetch failed, using fallback:", err);
      }
      return { items: DUMMY_PRODUCTS.slice(0, 12), total: DUMMY_PRODUCTS.length };
    },
    staleTime: 1000 * 60 * 5,
  });

  const { data: categories } = useQuery({
    queryKey: ["categories-list"],
    queryFn: async () => {
      try {
        const { data } = await api.get("/categories?parent=null");
        const list = Array.isArray(data.data) ? data.data : [];
        if (list.length > 0) return list as Array<{ id: string; name: string; slug: string; description?: string }>;
      } catch (err) {
        console.warn("Categories fetch failed, using fallback:", err);
      }
      return DUMMY_CATEGORIES;
    },
    staleTime: 1000 * 60 * 10,
  });

  const { data: featuredSponsorProduct, isLoading: isLoadingSponsor } = useQuery({
    queryKey: ["featured-sponsor-product"],
    queryFn: async () => {
      try {
        const { data } = await api.get("/products/featured");
        return (data?.data as PublicProduct) || null;
      } catch {
        return null;
      }
    },
  });

  const finalProducts = productsData?.items ?? [];
  const finalCategories = categories ?? [];

  const dealProducts = finalProducts.filter((p) => p.pricing?.dealActive || (p.pricing?.savingsPercent ?? 0) > 15);
  const standardProducts = finalProducts;

  const sponsorProduct =
    featuredSponsorProduct ||
    finalProducts.find((p) => p.isFeatured) ||
    dealProducts[0] ||
    null;

  const isHeroProductLoading = isLoadingSponsor || (isLoading && !featuredSponsorProduct);

  // De-duplicated product feed for the mobile promotional rails
  const promoProducts: PublicProduct[] = [];
  for (const product of [sponsorProduct, ...dealProducts, ...standardProducts]) {
    if (product && !promoProducts.some((p) => p.id === product.id)) {
      promoProducts.push(product);
    }
  }

  const isMobile = useMediaQuery(theme.breakpoints.down("md"));

  if (isMobile) {
    return <MobileSplitStorefront />;
  }

  return (
    <Box sx={{ pb: { xs: 6, md: 10 } }}>
      {/* Front Animated Theme-Based Launch Banner (Starting January 2027) */}
      <LaunchCountdownBanner />

      {/* Quick Services Navigation Icons (Replaced Category Circles) */}
      <QuickServicesGrid />

      {/* Mobile Promotional Feed (product banners + 2-column deals) */}
      <MobilePromoFeed products={promoProducts} isLoading={isLoading} />

      {/* Hero Section */}
      <Box
        sx={{
          bgcolor: isLight ? "#F5F6F7" : "#0B1120",
          color: isLight ? "#172B30" : "white",
          pt: { xs: 4, md: 8 },
          pb: { xs: 5, md: 10 },
          borderBottom: `1px solid ${isLight ? "#E5E7EB" : "rgba(255, 255, 255, 0.08)"}`,
        }}
      >
        <Container maxWidth="lg">
          <Grid container spacing={4} alignItems="center">
            <Grid item xs={12} md={7}>
              <Stack direction="row" spacing={1} sx={{ mb: 2 }}>
                <Chip
                  icon={<VerifiedIcon sx={{ fontSize: 15, color: "#FF7900 !important" }} />}
                  label="DIRECT-TO-CONSUMER"
                  size="small"
                  sx={{
                    bgcolor: isLight ? "rgba(255, 121, 0, 0.08)" : "rgba(255, 121, 0, 0.15)",
                    color: "#FF7900",
                    fontWeight: 700,
                    fontSize: "0.75rem",
                    borderRadius: 1,
                    border: "1px solid rgba(255, 121, 0, 0.3)",
                  }}
                />
                <Chip
                  label="PROMOTIONAL PRICING"
                  size="small"
                  sx={{
                    bgcolor: "#D92D20",
                    color: "white",
                    fontWeight: 700,
                    fontSize: "0.75rem",
                    borderRadius: 1,
                  }}
                />
              </Stack>

              <Typography
                variant="h1"
                sx={{
                  fontWeight: 900,
                  letterSpacing: "-0.035em",
                  fontSize: { xs: "1.95rem", sm: "3rem", md: "3.5rem" },
                  lineHeight: { xs: 1.15, md: 1.1 },
                  color: isLight ? "#172B30" : "#FFFFFF",
                  mb: 2.5,
                }}
              >
                Electronics, Apparel <br />
                and Home Essentials
              </Typography>

              <Typography
                variant="body1"
                sx={{
                  color: isLight ? "#374151" : "#94A3B8",
                  maxWidth: 540,
                  fontSize: { xs: "0.95rem", md: "1.05rem" },
                  lineHeight: 1.6,
                  mb: 3.5,
                }}
              >
                Genuine products across electronics, fashion, accessories, and home goods. GST-inclusive pricing, real inventory, and delivery across India.
              </Typography>

              <Stack direction={{ xs: "column", sm: "row" }} spacing={1.5}>
                <Button
                  variant="contained"
                  size="large"
                  onClick={() => navigate("/search")}
                  endIcon={<ArrowForwardIcon />}
                  sx={{
                    bgcolor: "#FF7900",
                    px: 3.5,
                    py: 1.5,
                    fontSize: "0.95rem",
                    fontWeight: 700,
                    borderRadius: 1,
                    color: "#FFFFFF",
                    "&:hover": { bgcolor: "#E85D04" },
                  }}
                >
                  Browse Products
                </Button>
                <Button
                  variant="outlined"
                  size="large"
                  onClick={() => navigate("/categories/electronics")}
                  sx={{
                    borderColor: isLight ? "#E5E7EB" : "rgba(255, 255, 255, 0.25)",
                    color: isLight ? "#172B30" : "#FFFFFF",
                    px: 3,
                    py: 1.5,
                    borderRadius: 1,
                    fontWeight: 700,
                    fontSize: "0.95rem",
                    "&:hover": {
                      borderColor: "#FF7900",
                      color: "#FF7900",
                      bgcolor: isLight ? "rgba(255, 121, 0, 0.04)" : "rgba(255, 121, 0, 0.1)",
                    },
                  }}
                >
                  Electronics & Audio
                </Button>
              </Stack>
            </Grid>

            {/* Desktop Hero Image / Front Sponsor Product */}
            <Grid item xs={12} md={5} sx={{ display: { xs: "none", md: "block" } }}>
              {isHeroProductLoading ? (
                <Box
                  sx={{
                    position: "relative",
                    width: "100%",
                    height: 420,
                    borderRadius: "8px",
                    overflow: "hidden",
                    border: `1px solid ${isLight ? "#E5E7EB" : "rgba(255, 255, 255, 0.1)"}`,
                    bgcolor: isLight ? "#F1F5F9" : "#1E293B",
                  }}
                >
                  <Skeleton
                    variant="rectangular"
                    width="100%"
                    height="100%"
                    animation="wave"
                    sx={{
                      bgcolor: isLight ? "rgba(0, 0, 0, 0.05)" : "rgba(255, 255, 255, 0.05)",
                    }}
                  />
                  <Box
                    sx={{
                      position: "absolute",
                      bottom: 0,
                      left: 0,
                      right: 0,
                      height: "65%",
                      background:
                        "linear-gradient(to top, rgba(15, 23, 42, 0.95) 0%, rgba(15, 23, 42, 0.7) 45%, rgba(15, 23, 42, 0.2) 72%, transparent 100%)",
                      pointerEvents: "none",
                    }}
                  />
                  <Box sx={{ position: "absolute", bottom: 0, left: 0, right: 0, p: 3 }}>
                    <Skeleton
                      variant="rounded"
                      width={140}
                      height={24}
                      animation="wave"
                      sx={{
                        bgcolor: "rgba(255, 255, 255, 0.2)",
                        mb: 1.5,
                        borderRadius: 1,
                      }}
                    />
                    <Skeleton
                      variant="text"
                      width="80%"
                      height={32}
                      animation="wave"
                      sx={{
                        bgcolor: "rgba(255, 255, 255, 0.2)",
                        mb: 0.5,
                      }}
                    />
                    <Skeleton
                      variant="text"
                      width="50%"
                      height={20}
                      animation="wave"
                      sx={{
                        bgcolor: "rgba(255, 255, 255, 0.15)",
                      }}
                    />
                  </Box>
                </Box>
              ) : (
                <Box
                  onClick={() => {
                    if (sponsorProduct?.slug) {
                      navigate(`/products/${sponsorProduct.slug}`);
                    }
                  }}
                  sx={{
                    position: "relative",
                    width: "100%",
                    height: 420,
                    borderRadius: "8px",
                    overflow: "hidden",
                    cursor: sponsorProduct?.slug ? "pointer" : "default",
                    boxShadow: isLight
                      ? "0 20px 40px -15px rgba(23, 43, 48, 0.15)"
                      : "0 25px 50px -12px rgba(0, 0, 0, 0.7)",
                    border: `1px solid ${isLight ? "#E5E7EB" : "rgba(255, 255, 255, 0.1)"}`,
                    transition: "transform 0.25s ease, box-shadow 0.25s ease",
                    "&:hover": sponsorProduct?.slug
                      ? {
                        transform: "translateY(-4px)",
                        boxShadow: isLight
                          ? "0 24px 48px -15px rgba(255, 121, 0, 0.25)"
                          : "0 30px 60px -12px rgba(255, 121, 0, 0.35)",
                        "& .hero-sponsor-img": {
                          transform: "scale(1.04)",
                        },
                      }
                      : {},
                  }}
                >
                  <Box
                    component="img"
                    className="hero-sponsor-img"
                    src={
                      sponsorProduct?.images?.[0]?.url ||
                      "https://images.unsplash.com/photo-1505740420928-5e560c06d30e?auto=format&fit=crop&w=1000&q=80"
                    }
                    alt={sponsorProduct?.images?.[0]?.alt || sponsorProduct?.name || "Featured Sponsor Product"}
                    sx={{
                      width: "100%",
                      height: "100%",
                      objectFit: "cover",
                      transition: "transform 0.4s ease",
                    }}
                  />
                  <Box
                    sx={{
                      position: "absolute",
                      bottom: 0,
                      left: 0,
                      right: 0,
                      height: "65%",
                      background:
                        "linear-gradient(to top, rgba(15, 23, 42, 0.95) 0%, rgba(15, 23, 42, 0.7) 45%, rgba(15, 23, 42, 0.2) 72%, transparent 100%)",
                      pointerEvents: "none",
                    }}
                  />
                  <Box sx={{ position: "absolute", bottom: 0, left: 0, right: 0, p: 3 }}>
                    <Chip
                      label={sponsorProduct?.isFeatured ? "FEATURED SPONSOR" : "FEATURED PRODUCT"}
                      size="small"
                      sx={{ bgcolor: "#FF7900", color: "white", fontWeight: 800, mb: 1, borderRadius: 1 }}
                    />
                    <Typography
                      variant="h6"
                      fontWeight={800}
                      color="white"
                      sx={{ textShadow: "0 1px 2px rgba(0,0,0,0.5)" }}
                    >
                      {sponsorProduct?.name || "Sony WH-1000XM5 Noise Cancelling"}
                    </Typography>
                    <Typography variant="body2" sx={{ color: "#CBD5E1", mt: 0.5 }}>
                      {sponsorProduct?.pricing
                        ? (() => {
                            const sellPrice = sponsorProduct.pricing.sellingPrice ?? sponsorProduct.pricing.applicablePrice ?? 0;
                            const mrpPrice = sponsorProduct.pricing.mrp ?? sellPrice;
                            const saveAmt = Math.max(0, mrpPrice - sellPrice);
                            return (
                              <>
                                Price: Rs. {(sellPrice / 100).toLocaleString("en-IN", { maximumFractionDigits: 2 })}{" "}
                                {mrpPrice > sellPrice && (
                                  <Box component="span" sx={{ textDecoration: "line-through", color: "#94A3B8", mr: 0.5 }}>
                                    Rs. {(mrpPrice / 100).toLocaleString("en-IN", { maximumFractionDigits: 2 })}
                                  </Box>
                                )}
                                (Incl. GST)
                                {saveAmt > 0
                                  ? ` · Save Rs. ${(saveAmt / 100).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`
                                  : ""}
                              </>
                            );
                          })()
                        : "Price: Rs. 28,990 (Incl. GST) · Save Rs. 6,000"}
                    </Typography>
                  </Box>
                </Box>
              )}
            </Grid>
          </Grid>
        </Container>
      </Box>

      {/* Value Propositions */}
      <Container maxWidth="lg" sx={{ mt: { xs: -3, md: -5 }, position: "relative", zIndex: 10 }}>
        <Paper
          elevation={4}
          sx={{
            p: { xs: 2.5, md: 3.5 },
            borderRadius: '8px',
            bgcolor: "background.paper",
            border: `1px solid ${isLight ? "#E5E7EB" : "rgba(255, 255, 255, 0.08)"}`,
            boxShadow: isLight ? "0 12px 30px -10px rgba(0, 0, 0, 0.06)" : "0 12px 30px -10px rgba(0, 0, 0, 0.5)",
          }}
        >
          <Grid container spacing={{ xs: 2, md: 4 }}>
            {[
              { icon: <ShippingIcon sx={{ fontSize: 28, color: "#FF7900" }} />, title: "Free Express Shipping", desc: "On orders above Rs. 500" },
              { icon: <SecurityIcon sx={{ fontSize: 28, color: "#16A34A" }} />, title: "100% Genuine Products", desc: "Direct from authorized suppliers" },
              { icon: <ReturnIcon sx={{ fontSize: 28, color: "#F59E0B" }} />, title: "7-Day Return Policy", desc: "Doorstep pickup and replacement" },
              { icon: <SupportIcon sx={{ fontSize: 28, color: "#FF7900" }} />, title: "Customer Support", desc: "Available 9am to 9pm daily" },
            ].map((prop, idx) => (
              <Grid item xs={12} sm={6} md={3} key={idx}>
                <Box sx={{ display: "flex", alignItems: "center", gap: 2 }}>
                  <Box sx={{ p: 1.5, borderRadius: '6px', bgcolor: isLight ? "#F5F6F7" : "rgba(255, 255, 255, 0.05)", flexShrink: 0 }}>
                    {prop.icon}
                  </Box>
                  <Box>
                    <Typography variant="subtitle2" fontWeight={800} sx={{ fontSize: "0.9rem", color: isLight ? "#172B30" : "#F8FAFC" }}>
                      {prop.title}
                    </Typography>
                    <Typography variant="caption" sx={{ fontSize: "0.78rem", color: isLight ? "#374151" : "#94A3B8" }}>
                      {prop.desc}
                    </Typography>
                  </Box>
                </Box>
              </Grid>
            ))}
          </Grid>
        </Paper>
      </Container>

      {/* Browse by Category */}
      <Container maxWidth="lg" sx={{ mt: { xs: 6, md: 10 } }}>
        <Box
          sx={{
            display: "flex",
            flexDirection: { xs: "column", sm: "row" },
            justifyContent: "space-between",
            alignItems: { xs: "flex-start", sm: "flex-end" },
            gap: 2,
            mb: { xs: 3, md: 4 },
          }}
        >
          <Box>
            <Typography variant="overline" sx={{ color: "#FF7900", fontWeight: 800, letterSpacing: "0.08em", display: "block" }}>
              DEPARTMENTS
            </Typography>
            <Typography
              variant="h4"
              fontWeight={900}
              letterSpacing="-0.03em"
              sx={{ color: isLight ? "#172B30" : "#F8FAFC", fontSize: { xs: "1.75rem", md: "2.1rem" }, lineHeight: 1.15 }}
            >
              Browse by Category
            </Typography>
          </Box>
          <Button
            component={RouterLink}
            to="/search"
            endIcon={<ArrowForwardIcon />}
            sx={{
              fontWeight: 700,
              color: "#FF7900",
              px: 2.5,
              py: 1,
              borderRadius: 1,
              border: "1px solid rgba(255, 121, 0, 0.35)",
              bgcolor: isLight ? "rgba(255, 121, 0, 0.05)" : "rgba(255, 121, 0, 0.1)",
              "&:hover": { bgcolor: "#FF7900", color: "#FFFFFF", borderColor: "#FF7900" },
            }}
          >
            View All
          </Button>
        </Box>

        <Grid container spacing={{ xs: 2, md: 2.5 }}>
          {finalCategories?.map((cat, idx) => {
            const meta = CATEGORY_META[cat.slug] || DEFAULT_CATEGORY_META;
            const isHero = idx === 0;
            const isSideHero = idx === 1;
            const gridSpan = isHero ? { xs: 12, md: 7 } : isSideHero ? { xs: 12, md: 5 } : { xs: 12, sm: 6, md: 3 };
            const cardHeight = isHero || isSideHero ? { xs: 260, sm: 300, md: 360 } : { xs: 220, sm: 240, md: 280 };

            return (
              <Grid item key={cat.id} {...gridSpan}>
                <Paper
                  component={RouterLink}
                  to={`/categories/${cat.slug}`}
                  elevation={0}
                  sx={{
                    position: "relative",
                    display: "flex",
                    flexDirection: "column",
                    justifyContent: "space-between",
                    height: cardHeight,
                    p: { xs: 2.5, md: 3 },
                    borderRadius: '8px',
                    overflow: "hidden",
                    textDecoration: "none",
                    color: "#FFFFFF",
                    border: `1px solid ${isLight ? "rgba(0,0,0,0.08)" : "rgba(255,255,255,0.1)"}`,
                    transition: "all 0.3s ease",
                    cursor: "pointer",
                    "&:hover": {
                      transform: "translateY(-4px)",
                      borderColor: "#FF7900",
                      boxShadow: "0 20px 40px -12px rgba(255, 121, 0, 0.3)",
                      "& .cat-bg-image": { transform: "scale(1.06)" },
                      "& .cat-arrow-btn": { bgcolor: "#FF7900", color: "#FFFFFF" },
                    },
                  }}
                >
                  <Box
                    className="cat-bg-image"
                    sx={{
                      position: "absolute",
                      inset: 0,
                      backgroundImage: `url(${meta.image})`,
                      backgroundSize: "cover",
                      backgroundPosition: "center",
                      transition: "transform 0.5s ease",
                      zIndex: 0,
                    }}
                  />
                  <Box
                    sx={{
                      position: "absolute",
                      inset: 0,
                      background: "linear-gradient(180deg, rgba(15, 23, 42, 0.2) 0%, rgba(15, 23, 42, 0.55) 50%, rgba(15, 23, 42, 0.95) 100%)",
                      zIndex: 1,
                      pointerEvents: "none",
                    }}
                  />

                  {/* Top Badge */}
                  <Box sx={{ position: "relative", zIndex: 2 }}>
                    <Box
                      sx={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 0.75,
                        px: 1.25,
                        py: 0.5,
                        borderRadius: 1,
                        bgcolor: "rgba(15, 23, 42, 0.7)",
                        backdropFilter: "blur(8px)",
                        border: "1px solid rgba(255, 255, 255, 0.15)",
                        color: "#FFFFFF",
                        fontSize: "0.7rem",
                        fontWeight: 800,
                        letterSpacing: "0.06em",
                        textTransform: "uppercase",
                      }}
                    >
                      <Box sx={{ display: "flex", color: "#FF7900" }}>{meta.icon}</Box>
                      <span>{meta.tag}</span>
                    </Box>
                  </Box>

                  {/* Bottom Content */}
                  <Box sx={{ position: "relative", zIndex: 2 }}>
                    <Typography
                      variant={isHero ? "h4" : "h6"}
                      fontWeight={800}
                      letterSpacing="-0.02em"
                      sx={{
                        color: "#FFFFFF",
                        mb: 0.5,
                        lineHeight: 1.2,
                        fontSize: isHero ? { xs: "1.4rem", md: "1.75rem" } : { xs: "1.05rem", md: "1.2rem" },
                      }}
                    >
                      {cat.name}
                    </Typography>
                    <Typography
                      variant="body2"
                      sx={{
                        color: "rgba(255, 255, 255, 0.78)",
                        fontSize: isHero ? "0.875rem" : "0.78rem",
                        lineHeight: 1.35,
                        mb: 2,
                        display: "-webkit-box",
                        WebkitLineClamp: 1,
                        WebkitBoxOrient: "vertical",
                        overflow: "hidden",
                      }}
                    >
                      {meta.subtitle}
                    </Typography>
                    <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                      <Typography
                        variant="caption"
                        fontWeight={700}
                        sx={{ color: "rgba(255, 255, 255, 0.85)", letterSpacing: "0.04em", textTransform: "uppercase", fontSize: "0.72rem" }}
                      >
                        Shop Now
                      </Typography>
                      <Box
                        className="cat-arrow-btn"
                        sx={{
                          width: 30,
                          height: 30,
                          borderRadius: 1,
                          bgcolor: "rgba(255, 255, 255, 0.18)",
                          backdropFilter: "blur(8px)",
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "center",
                          color: "#FFFFFF",
                          transition: "all 0.2s ease",
                        }}
                      >
                        <ArrowForwardIcon sx={{ fontSize: 15 }} />
                      </Box>
                    </Box>
                  </Box>
                </Paper>
              </Grid>
            );
          })}
        </Grid>
      </Container>

      {/* All Products */}
      <Container maxWidth="lg" sx={{ mt: { xs: 6, md: 10 } }}>
        <Box sx={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end", mb: 3 }}>
          <Box>
            <Typography variant="overline" sx={{ color: "#FF7900", fontWeight: 800, letterSpacing: "0.08em" }}>
              CATALOG
            </Typography>
            <Typography variant="h4" fontWeight={900} letterSpacing="-0.03em" sx={{ color: isLight ? "#172B30" : "#F8FAFC" }}>
              All Products
            </Typography>
          </Box>
          <Button component={RouterLink} to="/search" endIcon={<ArrowForwardIcon />} sx={{ fontWeight: 700, color: "#FF7900" }}>
            View All
          </Button>
        </Box>
        {isLoading ? (
          <Box sx={{ display: "flex", justifyContent: "center", py: 12 }}>
            <CircularProgress sx={{ color: "#FF7900" }} />
          </Box>
        ) : (
          <Grid container spacing={{ xs: 2, sm: 3 }}>
            {standardProducts.map((product) => (
              <Grid item xs={6} md={3} key={product.id}>
                <ProductCard product={product} />
              </Grid>
            ))}
          </Grid>
        )}
      </Container>
    </Box>
  );
}
